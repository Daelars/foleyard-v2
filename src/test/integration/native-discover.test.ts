// @vitest-environment node
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";
import type { AudioFileRepository, ScanFileRecord } from "@yard-core";

import {
  NativeDiscoverError,
} from "@/lib/scanner/native-discover";
import {
  isUncRoot,
  type NativeDiscoverBatch,
  type NativeDiscoverController,
  type NativeDiscoverRecord,
  type NativeDiscoverStreamOptions,
  type NativeDiscoverSummary,
} from "@/lib/scanner/native-discover-contract";
import { ScanRunner } from "@/lib/scanner/scan-runner";
import type { FileSystemSeam, MetadataSeam } from "@/lib/scanner/types";

// End-to-end ScanRunner tests for the native discovery seam. No database and
// no real filesystem: a tiny in-memory repository, a fake FileSystemSeam and a
// fake controller prove the controller/fallback contract that the real adapter
// test cannot: startup fallback, mid-scan abort, S vs dir/entry errors and the
// removal-suppression decision.

type MemoryRow = {
  id: string;
  path: string;
  filename: string;
  libraryRoot: string | null;
  directory: string | null;
  format: string | null;
  codec: string | null;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  fileSize: number | null;
  mtimeMs: number | null;
  removedAt: string | null;
  lastScannedAt: string | null;
};

class MemoryRepository {
  readonly rows = new Map<string, MemoryRow>();
  readonly removed: string[] = [];
  private nextId = 1;

  seed(relPath: string, root: string, overrides: Partial<MemoryRow> = {}): MemoryRow {
    const filePath = path.join(root, ...relPath.split("/"));
    const filename = path.basename(filePath);
    const row: MemoryRow = {
      id: `seed-${this.nextId++}`,
      path: filePath,
      filename,
      libraryRoot: root,
      directory: path.dirname(filePath) === root ? null : path.dirname(filePath),
      format: path.extname(filePath).slice(1) || null,
      codec: "pcm",
      duration: 1,
      sampleRate: 44100,
      bitDepth: 16,
      channels: 2,
      fileSize: 10,
      mtimeMs: 1000,
      removedAt: null,
      lastScannedAt: null,
      ...overrides,
    };
    this.rows.set(row.path, row);
    return row;
  }

  getScanCleanupRows() {
    return [...this.rows.values()].map((row) => ({
      path: row.path,
      libraryRoot: row.libraryRoot,
      removedAt: row.removedAt,
    }));
  }

  getScanExistingRows(paths: string[]) {
    return paths.flatMap((filePath) => {
      const row = this.rows.get(filePath);
      if (!row) return [];
      return [
        {
          id: row.id,
          path: row.path,
          libraryRoot: row.libraryRoot,
          directory: row.directory,
          duration: row.duration,
          fileSize: row.fileSize,
          mtimeMs: row.mtimeMs,
          removedAt: row.removedAt,
          metadataOutcomeSize: null,
          metadataOutcomeMtimeMs: null,
          metadataOutcomeVersion: null,
        },
      ];
    });
  }

  getFilesByPaths(paths: string[]) {
    return paths.flatMap((filePath) => {
      const row = this.rows.get(filePath);
      return row ? [{ ...row, isFavorite: false }] : [];
    });
  }

  batchTouchActiveFiles(paths: string[], now: string) {
    for (const filePath of paths) {
      const row = this.rows.get(filePath);
      if (row) row.lastScannedAt = now;
    }
  }

  batchUpsertFiles(records: ScanFileRecord[], now: string) {
    for (const record of records) {
      const existing = this.rows.get(record.path);
      this.rows.set(record.path, {
        id: existing?.id ?? `row-${this.nextId++}`,
        path: record.path,
        filename: record.filename,
        libraryRoot: record.libraryRoot ?? null,
        directory: record.directory,
        format: record.format,
        codec: record.codec,
        duration: record.duration,
        sampleRate: record.sampleRate,
        bitDepth: record.bitDepth,
        channels: record.channels,
        fileSize: record.fileSize,
        mtimeMs: record.mtimeMs,
        removedAt: record.removedAt,
        lastScannedAt: now,
      });
    }
  }

  batchUpdateFileMetadata(records: Array<Pick<ScanFileRecord, "path" | "codec" | "duration" | "sampleRate" | "bitDepth" | "channels" | "fileSize">>) {
    for (const record of records) {
      const row = this.rows.get(record.path);
      if (!row) continue;
      Object.assign(row, {
        codec: record.codec,
        duration: record.duration,
        sampleRate: record.sampleRate,
        bitDepth: record.bitDepth,
        channels: record.channels,
        fileSize: record.fileSize,
      });
    }
  }

  batchMarkRemoved(paths: string[], removedAt: string) {
    for (const filePath of paths) {
      const row = this.rows.get(filePath);
      if (row) row.removedAt = removedAt;
      this.removed.push(filePath);
    }
  }

  reconcileMovedFiles() {
    return 0;
  }

  analyzeStatistics() {}
}

type FakeSeamState = {
  nodeCalls: number;
  nodeBatches: string[][];
  nodeErrors: string[];
  stats: Map<string, { size: number; mtimeMs: number }>;
};

class FakeFileSystemSeam implements FileSystemSeam {
  readonly state: FakeSeamState = {
    nodeCalls: 0,
    nodeBatches: [],
    nodeErrors: [],
    stats: new Map(),
  };

  async stat(filePath: string) {
    const stats = this.state.stats.get(filePath);
    if (!stats) throw new Error(`ENOENT: ${filePath}`);
    return stats;
  }

  async existsReadableDirectory() {}

  async findFirstAudioFile() {
    return null;
  }

  async *streamAudioFileBatches(
    _rootPath: string,
    options?: {
      batchSize?: number;
      onDiscover?: (filePath: string) => void;
      onError?: (directory: string, error: unknown) => void;
      maxDepth?: number;
    },
  ): AsyncGenerator<string[], void, void> {
    this.state.nodeCalls += 1;
    for (const filePath of this.state.nodeErrors) {
      options?.onError?.(filePath, new Error("unreadable"));
    }
    for (const batch of this.state.nodeBatches) {
      for (const filePath of batch) options?.onDiscover?.(filePath);
      yield batch;
    }
  }
}

type Script = (
  options: NativeDiscoverStreamOptions,
) => AsyncGenerator<NativeDiscoverBatch, NativeDiscoverSummary, void>;

type FakeController = NativeDiscoverController & {
  disableReasons: string[];
  streamCalls: number;
};

function fakeController(
  script: Script,
  overrides: Partial<Pick<NativeDiscoverController, "mode">> & { enabled?: (root: string) => boolean } = {},
): FakeController {
  const disableReasons: string[] = [];
  let streamCalls = 0;
  return {
    mode: overrides.mode ?? "on",
    get streamCalls() {
      return streamCalls;
    },
    disableReasons,
    enabledFor(root: string) {
      return overrides.enabled ? overrides.enabled(root) : true;
    },
    disable(reason: string) {
      disableReasons.push(reason);
    },
    stream(_root: string, options: NativeDiscoverStreamOptions) {
      streamCalls += 1;
      return script(options);
    },
  };
}

function metaFor(filePath: string, fileSize = 10) {
  return {
    filename: path.basename(filePath),
    format: path.extname(filePath).slice(1) || null,
    codec: "pcm",
    duration: 1,
    sampleRate: 44100,
    bitDepth: 16,
    channels: 2,
    fileSize,
  };
}

function fileRecord(relPath: string, size = 10, mtimeMs = 1000): NativeDiscoverRecord {
  return { kind: "file", relPath, size, mtimeMs };
}

function summary(partial: Partial<NativeDiscoverSummary> = {}): NativeDiscoverSummary {
  return {
    status: "ok",
    records: 0,
    statErrors: 0,
    walkErrors: 0,
    dirErrors: 0,
    truncated: false,
    ...partial,
  };
}

/** Yields the given batches, then either throws or returns the summary. */
function scriptOf(
  batches: NativeDiscoverRecord[][],
  options: { errorAfter?: unknown; summary?: NativeDiscoverSummary; walkErrors?: Array<{ scope: "dir" | "entry" | "root"; relPath: string }> } = {},
): Script {
  return async function* (streamOptions) {
    for (const error of options.walkErrors ?? []) {
      streamOptions.onWalkError?.({ ...error, code: "EACCES", message: "denied" });
    }
    for (const batch of batches) {
      yield { records: batch };
    }
    if (options.errorAfter) throw options.errorAfter;
    return options.summary ?? summary();
  };
}

function emptyScript(error?: unknown): Script {
  return async function* () {
    if (error) throw error;
    return summary();
  };
}

async function runScanToIdle(runner: ScanRunner, timeoutMs = 10_000) {
  expect(runner.startScan().started).toBe(true);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (!runner.getStatus().running) return runner.getStatus();
    if (Date.now() > deadline) throw new Error("scan did not finish in time");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

// Absolute, because validateLibraryRoot resolves the root before discovery.
const ROOT = path.resolve(path.join("fixtures", "native-discover"));

let repository: MemoryRepository;
let seam: FakeFileSystemSeam;
let metadata: MetadataSeam;

beforeEach(() => {
  repository = new MemoryRepository();
  seam = new FakeFileSystemSeam();
  metadata = { extract: async (filePath, options) => metaFor(filePath, options?.fileSize) };
});

function runnerWith(controller: NativeDiscoverController, root = ROOT) {
  return new ScanRunner({
    fileRepo: repository as unknown as AudioFileRepository,
    settingsRepo: {} as never,
    getLibraryRoots: () => [root],
    fs: seam,
    metadataExtractor: metadata,
    nativeDiscover: controller,
  });
}

function statsFor(relPaths: string[], root = ROOT) {
  for (const relPath of relPaths) {
    seam.state.stats.set(path.join(root, ...relPath.split("/")), { size: 10, mtimeMs: 1000 });
  }
}

describe("native discovery through ScanRunner", () => {
  it("uses the Node walker when the flag is off", async () => {
    const controller = fakeController(emptyScript(), { mode: "off" });
    const nodePath = path.join(ROOT, "node.wav");
    seam.state.nodeBatches = [[nodePath]];
    seam.state.stats.set(nodePath, { size: 10, mtimeMs: 1000 });

    const status = await runScanToIdle(runnerWith(controller));

    expect(status.phase).toBe("complete");
    expect(controller.streamCalls).toBe(0);
    expect(seam.state.nodeCalls).toBe(1);
    expect(status.added).toBe(1);
    expect(repository.rows.get(nodePath)?.removedAt).toBeNull();
  });

  it("falls back to an inline Node walk on a startup failure and disables native for the process", async () => {
    const controller = fakeController(
      emptyScript(new NativeDiscoverError("startup", "spawn_failed", "no binary")),
    );
    const nodePath = path.join(ROOT, "fallback.wav");
    seam.state.nodeBatches = [[nodePath]];
    seam.state.stats.set(nodePath, { size: 10, mtimeMs: 1000 });

    const status = await runScanToIdle(runnerWith(controller));

    expect(status.phase).toBe("complete");
    expect(status.errors, "a startup fallback is not a scan error").toBe(0);
    expect(controller.streamCalls).toBe(1);
    expect(controller.disableReasons, "native is disabled for the rest of the process").toHaveLength(1);
    expect(seam.state.nodeCalls).toBe(1);
    expect(status.added).toBe(1);
  });

  it("keeps applied batches, suppresses removals and never re-walks after a mid-scan crash", async () => {
    repository.seed("gone.wav", ROOT);
    statsFor(["kept.wav"]);
    const controller = fakeController(
      scriptOf([[fileRecord("kept.wav")]], {
        errorAfter: new NativeDiscoverError("crash", "stream_error", "sidecar died"),
      }),
    );

    const status = await runScanToIdle(runnerWith(controller));

    expect(status.phase).toBe("complete");
    expect(status.errors, "the crash counts exactly one error").toBe(1);
    expect(status.added).toBe(1);
    expect(repository.rows.has(path.join(ROOT, "kept.wav")), "the applied batch is kept").toBe(true);
    expect(
      repository.rows.get(path.join(ROOT, "gone.wav"))?.removedAt,
      "an unhealthy partial root suppresses removals",
    ).toBeNull();
    expect(seam.state.nodeCalls, "no inline re-walk after a batch was applied").toBe(0);
    expect(controller.disableReasons).toHaveLength(1);
  });

  it("treats an S record as seen + one error while keeping the root healthy", async () => {
    repository.seed("old.wav", ROOT);
    const broken = repository.seed("broken.wav", ROOT);
    statsFor(["ok.wav"]);
    const controller = fakeController(
      scriptOf([[fileRecord("ok.wav"), { kind: "seen", relPath: "broken.wav" }]], {
        summary: summary({ status: "partial", records: 1, statErrors: 1 }),
      }),
    );

    const status = await runScanToIdle(runnerWith(controller));

    expect(status.errors).toBe(1);
    expect(status.added).toBe(1);
    expect(repository.rows.get(broken.path), "an S record is never upserted").toBe(broken);
    expect(
      repository.rows.get(broken.path)?.removedAt,
      "the S path is in seenPaths, so it is never marked removed",
    ).toBeNull();
    expect(
      repository.rows.get(broken.path)?.lastScannedAt,
      "an S record does not touch the row",
    ).toBeNull();
    expect(
      repository.rows.get(path.join(ROOT, "old.wav"))?.removedAt,
      "the root stays healthy, so a vanished file is still removed",
    ).not.toBeNull();
    expect(controller.disableReasons).toHaveLength(0);
  });

  it("marks the root unhealthy on a dir error but healthy on an entry error", async () => {
    repository.seed("old-dir.wav", ROOT);
    repository.seed("old-entry.wav", ROOT);
    statsFor(["dir.wav"]);

    const dirController = fakeController(
      scriptOf([[fileRecord("dir.wav")]], {
        walkErrors: [{ scope: "dir", relPath: "edge/unreadable" }],
        summary: summary({ status: "partial", records: 1, walkErrors: 1, dirErrors: 1 }),
      }),
    );
    const dirStatus = await runScanToIdle(runnerWith(dirController));

    expect(dirStatus.errors).toBe(1);
    expect(
      repository.rows.get(path.join(ROOT, "old-dir.wav"))?.removedAt,
      "a dir error suppresses removals for that root",
    ).toBeNull();

    repository.seed("old-entry.wav", ROOT);
    statsFor(["entry.wav"]);
    const entryController = fakeController(
      scriptOf([[fileRecord("entry.wav")]], {
        walkErrors: [{ scope: "entry", relPath: "locked.wav" }],
        summary: summary({ status: "partial", records: 1, walkErrors: 1 }),
      }),
    );
    const entryStatus = await runScanToIdle(runnerWith(entryController));

    expect(entryStatus.errors).toBe(1);
    expect(
      repository.rows.get(path.join(ROOT, "old-entry.wav"))?.removedAt,
      "an entry error is an error count only; the root stays healthy",
    ).not.toBeNull();
  });

  it("counts walk errors hidden by the E-line cap and still suppresses removals", async () => {
    repository.seed("old-capped.wav", ROOT);
    // The sidecar emits only the first 100 E lines but Z counts all 150.
    // Node production would have seen 150 onError calls, so errors must be 150.
    const controller = fakeController(
      scriptOf([], {
        walkErrors: [{ scope: "dir", relPath: "edge/one" }],
        summary: summary({
          status: "partial",
          walkErrors: 150,
          dirErrors: 150,
          truncated: true,
        }),
      }),
    );

    const status = await runScanToIdle(runnerWith(controller));

    expect(status.errors, "hidden tail is counted exactly once").toBe(150);
    expect(
      repository.rows.get(path.join(ROOT, "old-capped.wav"))?.removedAt,
      "capped dir errors still make the root unhealthy",
    ).toBeNull();
  });

  it("uses the Node walker for a UNC root even when the flag is on", async () => {
    const uncRoot = "\\\\server\\share\\music";
    expect(isUncRoot(uncRoot)).toBe(true);
    const controller = fakeController(emptyScript(), {
      enabled: (root) => !isUncRoot(root),
    });
    const nodePath = path.join(uncRoot, "unc.wav");
    seam.state.nodeBatches = [[nodePath]];
    seam.state.stats.set(nodePath, { size: 10, mtimeMs: 1000 });

    const status = await runScanToIdle(runnerWith(controller, uncRoot));

    expect(status.phase).toBe("complete");
    expect(controller.streamCalls).toBe(0);
    expect(seam.state.nodeCalls).toBe(1);
    expect(status.added).toBe(1);
  });

  it("keeps the Node path byte-for-byte when the flag is unset", async () => {
    const previous = process.env.FOLEYARD_NATIVE_DISCOVER;
    delete process.env.FOLEYARD_NATIVE_DISCOVER;
    try {
      const runner = new ScanRunner({
        fileRepo: repository as unknown as AudioFileRepository,
        settingsRepo: {} as never,
        getLibraryRoots: () => [ROOT],
        fs: seam,
        metadataExtractor: metadata,
      });
      const nodePath = path.join(ROOT, "default.wav");
      seam.state.nodeBatches = [[nodePath]];
      seam.state.stats.set(nodePath, { size: 10, mtimeMs: 1000 });

      const status = await runScanToIdle(runner);

      // The default controller reads FOLEYARD_NATIVE_DISCOVER; unset means off,
      // so the production default is the Node walker.
      expect(status.phase).toBe("complete");
      expect(seam.state.nodeCalls).toBe(1);
      expect(status.added).toBe(1);
    } finally {
      if (previous === undefined) delete process.env.FOLEYARD_NATIVE_DISCOVER;
      else process.env.FOLEYARD_NATIVE_DISCOVER = previous;
    }
  });
});
