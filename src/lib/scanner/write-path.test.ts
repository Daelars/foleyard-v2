// Area: the scan write path. A new or changed file is written once, after
// extraction, instead of an upsert with null metadata followed by a second
// update. The index therefore never holds a blanked row mid-scan, a file is
// not touched twice, and the arrival list carries the ids that were written
// rather than ids looked up afterwards.

import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { ScanRunner } from "@/lib/scanner/scan-runner";
import type { FileSystemSeam, MetadataSeam } from "@/lib/scanner/types";

const ROOT = path.resolve("/fake-library");

type FakeFile = { size: number; mtimeMs: number };

function fakeFileSystem(files: Map<string, FakeFile>): FileSystemSeam {
  return {
    async stat(filePath) {
      const file = files.get(filePath);
      if (!file) throw new Error(`ENOENT: ${filePath}`);
      return file;
    },
    async existsReadableDirectory() {},
    async findFirstAudioFile() {
      return files.keys().next().value ?? null;
    },
    async *streamAudioFileBatches(_root, options) {
      const batch = [...files.keys()];
      for (const filePath of batch) options?.onDiscover?.(filePath);
      yield batch;
    },
  };
}

function metadataResult(
  filePath: string,
  overrides: Partial<Awaited<ReturnType<MetadataSeam["extract"]>>> = {},
) {
  return {
    filename: path.basename(filePath),
    format: "wav",
    codec: "pcm",
    duration: 120,
    sampleRate: 48000,
    bitDepth: 24,
    channels: 2,
    fileSize: 4096,
    ...overrides,
  };
}

function createRunner(
  files: Map<string, FakeFile>,
  extract: MetadataSeam["extract"],
  arrivals?: string[][],
) {
  const sqlite: TestDatabase = createTestDatabase();
  const fileRepo = new SqliteAudioFileRepository(sqlite);
  const runner = new ScanRunner({
    fileRepo: fileRepo as never,
    settingsRepo: { getLibraryRoot: () => ROOT, setLibraryRoot: () => {} } as never,
    getLibraryRoots: () => [ROOT],
    fs: fakeFileSystem(files),
    metadataExtractor: { extract },
    onComplete: arrivals ? ({ fileIds }) => arrivals.push(fileIds) : undefined,
  });
  return { sqlite, fileRepo, runner };
}

async function runToIdle(runner: ScanRunner) {
  expect(runner.startScan().started).toBe(true);
  const deadline = Date.now() + 10000;
  for (;;) {
    if (!runner.getStatus().running) return runner.getStatus();
    if (Date.now() > deadline) throw new Error("scan did not finish in time");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("scan write path", () => {
  it("writes a new file once, with its metadata already in the row", async () => {
    const filePath = path.join(ROOT, "hit.wav");
    const files = new Map([[filePath, { size: 4096, mtimeMs: 1_700_000_000_000 }]]);
    const arrivals: string[][] = [];
    const { sqlite, fileRepo, runner } = createRunner(
      files,
      async (p) => metadataResult(p),
      arrivals,
    );

    try {
      const upserts = vi.spyOn(fileRepo, "batchUpsertFiles");
      const updates = vi.spyOn(fileRepo, "batchUpdateFileMetadata");
      const status = await runToIdle(runner);
      expect(status.added).toBe(1);

      // One write per file: no null-metadata insert followed by an update.
      expect(upserts).toHaveBeenCalledTimes(1);
      expect(upserts.mock.calls[0]![0]).toHaveLength(1);
      expect(upserts.mock.calls[0]![0][0]).toMatchObject({ duration: 120, codec: "pcm" });
      expect(updates).toHaveBeenCalledTimes(0);

      const row = fileRepo.getFileByPath(filePath)!;
      expect(row.duration).toBe(120);
      expect(row.sampleRate).toBe(48000);
      expect(row.channels).toBe(2);
      // The arrival id is the id that was written, not a later lookup.
      expect(arrivals).toEqual([[row.id]]);
    } finally {
      sqlite.close();
    }
  });

  it("rewrites a changed file once and never metadata-updates it", async () => {
    const filePath = path.join(ROOT, "hit.wav");
    const files = new Map([[filePath, { size: 4096, mtimeMs: 1_700_000_000_000 }]]);
    const { sqlite, fileRepo, runner } = createRunner(files, async (p) => metadataResult(p));

    try {
      await runToIdle(runner);
      const before = fileRepo.getFileByPath(filePath)!;

      files.set(filePath, { size: 4096, mtimeMs: 1_700_000_999_000 });
      const upserts = vi.spyOn(fileRepo, "batchUpsertFiles");
      const updates = vi.spyOn(fileRepo, "batchUpdateFileMetadata");
      const status = await runToIdle(runner);

      expect(status.updated).toBe(1);
      expect(status.skippedUnchanged).toBe(0);
      expect(upserts).toHaveBeenCalledTimes(1);
      expect(upserts.mock.calls[0]![0]).toHaveLength(1);
      expect(upserts.mock.calls[0]![0][0]).toMatchObject({
        id: before.id,
        duration: 120,
        mtimeMs: 1_700_000_999_000,
      });
      // No second pass over the row for metadata.
      expect(updates).toHaveBeenCalledTimes(0);
      expect(fileRepo.getFileByPath(filePath)?.mtimeMs).toBe(1_700_000_999_000);
    } finally {
      sqlite.close();
    }
  });

  it("still indexes a file whose extraction fails", async () => {
    const filePath = path.join(ROOT, "broken.wav");
    const files = new Map([[filePath, { size: 512, mtimeMs: 1_700_000_000_000 }]]);
    const arrivals: string[][] = [];
    const { sqlite, fileRepo, runner } = createRunner(
      files,
      async () => {
        throw new Error("corrupt");
      },
      arrivals,
    );

    try {
      const status = await runToIdle(runner);
      expect(status.phase).toBe("complete");
      expect(status.added).toBe(1);
      expect(status.failed).toBe(1);

      const row = fileRepo.getFileByPath(filePath)!;
      expect(row.duration).toBeNull();
      expect(row.removedAt).toBeNull();
      expect(arrivals).toEqual([[row.id]]);
    } finally {
      sqlite.close();
    }
  });
});
