import { watch, type FSWatcher } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

import { isSupportedAudioFile, type ScanFileRecord } from "@yard-core";

import { batchMarkRemoved, batchUpsertFiles } from "@/lib/db";
import { extractMetadata } from "@/lib/metadata";

/**
 * Incremental index maintenance while the app is idle.
 *
 * `fs.watch(root, { recursive: true })` events are coalesced for a short
 * debounce, then each changed path is stat'ed once and either upserted with
 * production metadata or marked removed through the production repository.
 * The tree is never rescanned.
 *
 * Renames are deliberately not relinked: an in-tree rename arrives as a
 * remove of the old path plus an add of the new path, so tags and collections
 * on the old row are not carried over automatically. A full scan is the
 * recovery path that runs the production `reconcileMovedFiles` relink.
 */
export const WATCH_DEBOUNCE_MS = 50;

export interface WatcherMetadata {
  codec: string | null;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
}

export type ExtractWatcherMetadata = (
  filePath: string,
  options: { fullParse: true },
) => Promise<WatcherMetadata>;

/** Repository writes the watcher needs; production defaults live below. */
export interface WatchIndex {
  upsertFiles(records: ScanFileRecord[], now: string): void;
  markRemoved(filePaths: string[], removedAt: string, now: string): void;
}

export interface LibraryWatcherOptions {
  debounceMs?: number;
  index?: WatchIndex;
  extract?: ExtractWatcherMetadata;
  /** Clock for writes; override in tests/benchmarks that need fixed rows. */
  now?: () => string;
  /** Override for tests; defaults to `console.warn` / `console.error`. */
  onError?: (message: string, error?: unknown) => void;
  onUnavailable?: (message: string) => void;
}

const productionIndex: WatchIndex = {
  upsertFiles: batchUpsertFiles,
  markRemoved: batchMarkRemoved,
};

const productionExtract: ExtractWatcherMetadata = (filePath, options) =>
  extractMetadata(filePath, options);

function normalizeDirectory(rootPath: string, filePath: string): string | null {
  const relative = path.relative(rootPath, path.dirname(filePath));
  return relative === "." ? null : relative || null;
}

export class LibraryWatcher {
  private watcher: FSWatcher | null = null;
  private pending = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  private closed = false;

  private readonly root: string;
  private readonly debounceMs: number;
  private readonly index: WatchIndex;
  private readonly extract: ExtractWatcherMetadata;
  private readonly now: () => string;
  private readonly onError: (message: string, error?: unknown) => void;
  private readonly onUnavailable: (message: string) => void;

  readonly stats = {
    events: 0,
    flushes: 0,
    upserted: 0,
    removed: 0,
    ignored: 0,
    errors: 0,
  };

  constructor(root: string, options: LibraryWatcherOptions = {}) {
    this.root = root;
    this.debounceMs = options.debounceMs ?? WATCH_DEBOUNCE_MS;
    this.index = options.index ?? productionIndex;
    this.extract = options.extract ?? productionExtract;
    this.now = options.now ?? (() => new Date().toISOString());
    this.onError =
      options.onError ?? ((message, error) => console.error(`[library-watcher] ${message}`, error));
    this.onUnavailable =
      options.onUnavailable ?? ((message) => console.warn(`[library-watcher] ${message}`));
  }

  /**
   * Starts recursive watching. Returns false (without throwing) when the
   * platform cannot watch recursively, so callers never crash the app over an
   * optional acceleration.
   */
  start(): boolean {
    if (this.closed) return false;
    if (this.watcher) return true;

    try {
      const watcher = watch(this.root, { recursive: true }, (eventType, filename) => {
        this.onEvent(eventType, filename);
      });
      watcher.on("error", (error) => {
        this.onError(`fs.watch failed for ${this.root}`, error);
        this.stopWatching();
      });
      // A watcher must never be the reason a test process or CLI stays alive.
      watcher.unref?.();
      this.watcher = watcher;
      return true;
    } catch (error) {
      this.onUnavailable(
        `recursive fs.watch is unavailable for ${this.root}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }

  /** Flushes the currently pending paths once. */
  flush(): Promise<void> {
    if (this.closed) return Promise.resolve();
    return this.flushPending();
  }

  /**
   * Flushes everything pending, including paths that arrive while an earlier
   * batch is being written. Deterministic teardown point for tests.
   */
  async drain(): Promise<void> {
    if (this.closed) return;

    for (let guard = 0; guard < 100; guard += 1) {
      this.clearTimer();
      if (this.flushing) {
        await this.flushing;
        continue;
      }
      if (this.pending.size === 0) return;
      await this.flushPending();
    }

    this.onError("library watcher did not drain; pending paths were dropped");
    this.pending.clear();
  }

  /** Stops watching and drops queued work. Safe to call more than once. */
  async close(): Promise<void> {
    this.closed = true;
    this.clearTimer();
    this.stopWatching();
    this.pending.clear();

    if (this.flushing) {
      try {
        await this.flushing;
      } catch {
        // Persistence errors are logged by the flush itself.
      }
    }
  }

  private stopWatching(): void {
    this.watcher?.close();
    this.watcher = null;
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private onEvent(_eventType: string, filename: string | Buffer | null): void {
    if (this.closed) return;

    this.stats.events += 1;
    if (filename === null || filename === "") {
      this.stats.ignored += 1;
      return;
    }

    const name = Buffer.isBuffer(filename) ? filename.toString() : filename;
    const resolved = path.isAbsolute(name) ? name : path.resolve(this.root, name);
    const relative = path.relative(this.root, resolved);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      this.stats.ignored += 1;
      return;
    }
    if (!isSupportedAudioFile(path.basename(resolved))) {
      this.stats.ignored += 1;
      return;
    }

    const key = path.resolve(resolved);
    this.pending.set(key, key);
    this.schedule();
  }

  private schedule(): void {
    this.clearTimer();
    const timer = setTimeout(() => {
      this.timer = null;
      void this.flushPending();
    }, this.debounceMs);
    timer.unref?.();
    this.timer = timer;
  }

  private flushPending(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (this.pending.size === 0) return Promise.resolve();

    const batch = [...this.pending.values()];
    this.pending.clear();

    const run = this.apply(batch).finally(() => {
      this.flushing = null;
      if (!this.closed && this.pending.size > 0) {
        this.schedule();
      }
    });
    this.flushing = run;
    return run;
  }

  private async apply(batch: readonly string[]): Promise<void> {
    const now = this.now();
    const upserts: ScanFileRecord[] = [];
    const removed: string[] = [];

    for (const filePath of batch) {
      let fileStats;
      try {
        fileStats = await stat(filePath);
      } catch {
        removed.push(filePath);
        continue;
      }

      if (!fileStats.isFile()) {
        removed.push(filePath);
        continue;
      }

      const filename = path.basename(filePath);
      const format = path.extname(filePath).toLowerCase().slice(1) || null;
      let metadata: WatcherMetadata | null = null;
      try {
        metadata = await this.extract(filePath, { fullParse: true });
      } catch (error) {
        // A file that is still being written, or is malformed, must not stop
        // the watcher. The row is still indexed with unknown metadata so a
        // later change event can fill it in.
        this.stats.errors += 1;
        this.onError(`could not extract metadata for ${filePath}`, error);
      }

      upserts.push({
        path: filePath,
        filename,
        libraryRoot: this.root,
        directory: normalizeDirectory(this.root, filePath),
        format,
        codec: metadata?.codec ?? null,
        duration: metadata?.duration ?? null,
        sampleRate: metadata?.sampleRate ?? null,
        bitDepth: metadata?.bitDepth ?? null,
        channels: metadata?.channels ?? null,
        fileSize: fileStats.size,
        mtimeMs: Math.trunc(fileStats.mtimeMs),
        removedAt: null,
        lastScannedAt: now,
      });
    }

    // `close()` may have run while metadata extraction was awaiting. Do not
    // write a batch that belongs to a paused watcher; the scan that paused it
    // owns the index now.
    if (this.closed) {
      this.pending.clear();
      return;
    }

    try {
      if (upserts.length > 0) this.index.upsertFiles(upserts, now);
      if (removed.length > 0) this.index.markRemoved(removed, now, now);
    } catch (error) {
      this.stats.errors += 1;
      this.onError("could not persist watched file changes", error);
      return;
    }

    this.stats.upserted += upserts.length;
    this.stats.removed += removed.length;
    this.stats.flushes += 1;
  }
}

/**
 * Owns one watcher per library root and keeps the set in sync with settings.
 * `sync` is idempotent per root set, so status polling can call it freely.
 */
export class LibraryWatcherManager {
  private watchers = new Map<string, LibraryWatcher>();
  private roots: string[] = [];
  private paused = false;

  sync(roots: readonly string[]): void {
    const unique = [...new Set(roots.filter((root) => root.length > 0))].sort();
    const unchanged =
      !this.paused &&
      unique.length === this.roots.length &&
      unique.every((root, index) => root === this.roots[index]);
    if (unchanged) return;

    for (const [root, watcher] of this.watchers) {
      if (!unique.includes(root)) {
        void watcher.close();
        this.watchers.delete(root);
      }
    }

    this.paused = false;
    this.roots = unique;

    for (const root of unique) {
      let watcher = this.watchers.get(root);
      if (!watcher) {
        watcher = new LibraryWatcher(root);
        this.watchers.set(root, watcher);
      }
      watcher.start();
    }
  }

  /** Stops every watcher so a full scan can own the index without races. */
  suspend(): void {
    this.paused = true;
    this.roots = [];
    for (const watcher of this.watchers.values()) {
      void watcher.close();
    }
    this.watchers.clear();
  }

  /** Stops every watcher without expecting to resume. */
  close(): void {
    this.suspend();
  }
}
