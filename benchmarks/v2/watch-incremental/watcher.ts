/**
 * Prototype watcher-driven incremental indexer.
 *
 * `fs.watch(root, { recursive: true })` events are coalesced for 50 ms, then
 * each changed path is stat'ed once and either upserted or marked removed
 * through the production repository. No tree is rescanned.
 */
import { watch, type FSWatcher } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

import type Database from "better-sqlite3";
import { isSupportedAudioFile } from "@yard-core";
import type { ScanFileRecord } from "@yard-core";

import { NOW, REMOVED_AT, assertRowState, type ExpectedRowState } from "./fixture";
import type { SqliteAudioFileRepository } from "@/lib/database/file-repository";

export const DEBOUNCE_MS = 50;
export const DEFAULT_EVENT_TIMEOUT_MS = 5_000;

/** Raised when the watcher itself cannot deliver events on this machine. */
export class WatcherUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WatcherUnavailableError";
  }
}

interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function normalizePath(filePath: string): string {
  return path.resolve(filePath).toLowerCase();
}

function normalizeDirectory(rootPath: string, filePath: string): string | null {
  const relative = path.relative(rootPath, path.dirname(filePath));
  return relative === "." ? null : relative || null;
}

export class IncrementalWatcher {
  private watcher: FSWatcher | null = null;
  private pending = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waiters = new Map<string, Waiter[]>();
  private flushing: Promise<void> | null = null;
  private closed = false;
  private failure: Error | null = null;

  readonly stats = { events: 0, flushes: 0, unknownFilenames: 0, upserted: 0, removed: 0 };

  constructor(
    private readonly root: string,
    private readonly repo: SqliteAudioFileRepository,
    private readonly sqlite: Database.Database,
  ) {}

  /** Throws when recursive watching is unavailable on this platform. */
  start(): void {
    try {
      const watcher = watch(this.root, { recursive: true }, (eventType, filename) => {
        this.onEvent(eventType, filename);
      });
      watcher.on("error", (error) => {
        this.fail(
          new WatcherUnavailableError(
            `fs.watch error: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
      });
      this.watcher = watcher;
    } catch (error) {
      throw new WatcherUnavailableError(
        `fs.watch(root, { recursive: true }) failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  waitFor(filePath: string, expected: ExpectedRowState, timeoutMs = DEFAULT_EVENT_TIMEOUT_MS): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    if (this.closed) return Promise.reject(new WatcherUnavailableError("watcher is closed"));
    // If the debounced flush already ran between the mutation and this call,
    // the row is queryable and no further event is needed.
    try {
      assertRowState(this.sqlite, filePath, expected);
      return Promise.resolve();
    } catch {
      // Not there yet; wait for the flush that includes this path.
    }
    const key = normalizePath(filePath);
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const error = new WatcherUnavailableError(
          `fs.watch delivered no usable event for ${filePath} within ${timeoutMs}ms`,
        );
        this.fail(error);
      }, timeoutMs);
      timer.unref?.();
      const list = this.waiters.get(key) ?? [];
      list.push({ resolve, reject, timer });
      this.waiters.set(key, list);
    });
  }

  /** Flush everything pending, then stop watching. */
  async drain(): Promise<void> {
    if (this.failure) throw this.failure;
    for (let guard = 0; guard < 100; guard += 1) {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      if (this.flushing) {
        await this.flushing;
        continue;
      }
      if (this.pending.size === 0) return;
      await this.flush();
    }
    throw new Error("watcher did not drain");
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.watcher?.close();
    this.watcher = null;
    if (this.flushing) {
      try {
        await this.flushing;
      } catch {
        // The failure is already exposed through waitFor/drain.
      }
    }
    this.rejectAll(new Error("watcher closed"));
  }

  /** Verify one row's queryable state (included in the measured latency). */
  assertRow(filePath: string, expected: ExpectedRowState): void {
    assertRowState(this.sqlite, filePath, expected);
  }

  private onEvent(_eventType: string, filename: string | Buffer | null): void {
    if (this.closed) return;
    this.stats.events += 1;
    if (filename === null || filename === "") {
      this.stats.unknownFilenames += 1;
      return;
    }
    const name = Buffer.isBuffer(filename) ? filename.toString() : filename;
    const resolved = path.isAbsolute(name) ? name : path.resolve(this.root, name);
    if (!isSupportedAudioFile(path.basename(resolved))) return;
    this.pending.set(normalizePath(resolved), resolved);
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch((error) => this.fail(error));
    }, DEBOUNCE_MS);
  }

  private flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (this.pending.size === 0) return Promise.resolve();
    const batch = [...this.pending.values()];
    this.pending.clear();
    const run = this.apply(batch).finally(() => {
      this.flushing = null;
      if (this.pending.size > 0) this.schedule();
    });
    this.flushing = run;
    return run;
  }

  private async apply(batch: readonly string[]): Promise<void> {
    const upserts: ScanFileRecord[] = [];
    const removed: string[] = [];

    for (const filePath of batch) {
      try {
        const stats = await stat(filePath);
        if (!stats.isFile()) {
          removed.push(filePath);
          continue;
        }
        upserts.push({
          path: filePath,
          filename: path.basename(filePath),
          libraryRoot: this.root,
          directory: normalizeDirectory(this.root, filePath),
          format: path.extname(filePath).toLowerCase().slice(1) || null,
          codec: null,
          duration: null,
          sampleRate: null,
          bitDepth: null,
          channels: null,
          fileSize: stats.size,
          mtimeMs: Math.trunc(stats.mtimeMs),
          removedAt: null,
          lastScannedAt: NOW,
        });
      } catch {
        removed.push(filePath);
      }
    }

    if (upserts.length > 0) this.repo.batchUpsertFiles(upserts, NOW);
    if (removed.length > 0) this.repo.batchMarkRemoved(removed, REMOVED_AT, NOW);
    this.stats.upserted += upserts.length;
    this.stats.removed += removed.length;
    this.stats.flushes += 1;

    for (const record of upserts) {
      this.assertRow(record.path, { removed: false, fileSize: record.fileSize ?? undefined, mtimeMs: record.mtimeMs });
    }
    for (const filePath of removed) this.assertRow(filePath, { removed: true });

    for (const filePath of batch) this.resolveWaiters(filePath);
  }

  private resolveWaiters(filePath: string): void {
    const key = normalizePath(filePath);
    const list = this.waiters.get(key);
    if (!list) return;
    this.waiters.delete(key);
    for (const waiter of list) {
      clearTimeout(waiter.timer);
      waiter.resolve();
    }
  }

  private fail(error: Error): void {
    this.failure ??= error;
    this.rejectAll(this.failure);
  }

  private rejectAll(error: Error): void {
    for (const list of this.waiters.values()) {
      for (const waiter of list) {
        clearTimeout(waiter.timer);
        waiter.reject(error);
      }
    }
    this.waiters.clear();
  }
}
