import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import {
  createScratchLibrary,
  createTestDatabase,
  type ScratchLibrary,
  type TestDatabase,
} from "@/test/fixtures";

import { LibraryWatcher, type WatchIndex } from "./watcher";

// Recursive `fs.watch` is not available on every platform (Linux kernels
// without inotify-recursive support throw synchronously). The feature is an
// accelerator, so these tests skip rather than fail there.
function canWatchRecursively(): boolean {
  const probe = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-watch-probe-"));
  try {
    const watcher = fs.watch(probe, { recursive: true }, () => {});
    watcher.close();
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(probe, { recursive: true, force: true });
  }
}

const RECURSIVE_WATCH_AVAILABLE = canWatchRecursively();

type IndexedRow = NonNullable<ReturnType<SqliteAudioFileRepository["getFileByPath"]>>;

const ADDED_MTIME = Date.UTC(2024, 0, 2, 3, 4, 5);
const MODIFIED_MTIME = Date.UTC(2024, 0, 2, 3, 4, 6);

/** A tiny valid PCM WAV so production metadata extraction has something real. */
function writeWav(filePath: string, samples: number, mtimeMs: number): number {
  const data = Buffer.alloc(samples * 2);
  const buffer = Buffer.alloc(44 + data.length);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + data.length, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24);
  buffer.writeUInt32LE(16000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(data.length, 40);

  fs.writeFileSync(filePath, buffer);
  const time = new Date(mtimeMs);
  fs.utimesSync(filePath, time, time);
  return buffer.length;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRow(
  repo: SqliteAudioFileRepository,
  filePath: string,
  predicate: (row: IndexedRow) => boolean,
  description: string,
  timeoutMs = 15_000,
): Promise<IndexedRow> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const row = repo.getFileByPath(filePath);
    if (row && predicate(row)) return row;
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${description}; last row was ${JSON.stringify(row)}`);
    }
    await delay(20);
  }
}

let scratch: ScratchLibrary;
let sqlite: TestDatabase;
let repo: SqliteAudioFileRepository;
let watcher: LibraryWatcher | null;

function watchIndex(): WatchIndex {
  return {
    upsertFiles: (records, now) => repo.batchUpsertFiles(records, now),
    markRemoved: (filePaths, removedAt, now) =>
      repo.batchMarkRemoved(filePaths, removedAt, now),
  };
}

function startWatcher(now?: () => string): LibraryWatcher {
  const started = new LibraryWatcher(scratch.root, {
    index: watchIndex(),
    ...(now ? { now } : {}),
  });
  expect(started.start()).toBe(true);
  watcher = started;
  return started;
}

beforeEach(() => {
  scratch = createScratchLibrary("foleyard-watch-");
  sqlite = createTestDatabase();
  repo = new SqliteAudioFileRepository(sqlite);
  watcher = null;
});

afterEach(async () => {
  await watcher?.close();
  watcher = null;
  sqlite.close();
  scratch.dispose();
  vi.restoreAllMocks();
});

describe.skipIf(!RECURSIVE_WATCH_AVAILABLE)("LibraryWatcher", () => {
  it(
    "indexes a new audio file with production metadata",
    async () => {
      const watcher = startWatcher();
      const filePath = path.join(scratch.root, "a.wav");
      const size = writeWav(filePath, 1, ADDED_MTIME);

      const row = await waitForRow(
        repo,
        filePath,
        (candidate) =>
          candidate.removedAt === null &&
          candidate.fileSize === size &&
          candidate.mtimeMs === ADDED_MTIME,
        "the added row",
      );

      expect(row.filename).toBe("a.wav");
      expect(row.directory).toBeNull();
      expect(row.format).toBe("wav");
      expect(row.libraryRoot).toBe(scratch.root);
      // `codec` is stored by production metadata but is not part of the
      // library-facing AudioFile projection, so assert it at the row.
      const stored = sqlite
        .prepare("SELECT codec FROM files WHERE path = ?")
        .get(filePath) as { codec: string | null } | undefined;
      expect(stored?.codec).toBe("PCM");
      expect(row.sampleRate).toBe(8000);
      expect(row.bitDepth).toBe(16);
      expect(row.channels).toBe(1);
      expect(row.lastScannedAt).not.toBeNull();
      expect(watcher.stats.upserted).toBeGreaterThan(0);
    },
    20_000,
  );

  it(
    "updates size and mtime when a file changes",
    async () => {
      startWatcher();
      const filePath = path.join(scratch.root, "a.wav");
      const firstSize = writeWav(filePath, 1, ADDED_MTIME);
      await waitForRow(
        repo,
        filePath,
        (row) => row.removedAt === null && row.fileSize === firstSize && row.mtimeMs === ADDED_MTIME,
        "the initial row",
      );

      const secondSize = writeWav(filePath, 4, MODIFIED_MTIME);
      expect(secondSize).not.toBe(firstSize);

      const row = await waitForRow(
        repo,
        filePath,
        (candidate) =>
          candidate.fileSize === secondSize && candidate.mtimeMs === MODIFIED_MTIME,
        "the modified row",
      );
      expect(row.removedAt).toBeNull();
    },
    20_000,
  );

  it(
    "marks a deleted file removed without deleting its row",
    async () => {
      const removedAt = "2026-01-01T00:00:00.000Z";
      startWatcher(() => removedAt);
      const filePath = path.join(scratch.root, "a.wav");
      const size = writeWav(filePath, 1, ADDED_MTIME);
      await waitForRow(
        repo,
        filePath,
        (row) => row.removedAt === null && row.fileSize === size && row.mtimeMs === ADDED_MTIME,
        "the initial row",
      );

      fs.rmSync(filePath);

      const row = await waitForRow(
        repo,
        filePath,
        (candidate) => candidate.removedAt !== null,
        "the removed row",
      );
      expect(row.path).toBe(filePath);
      expect(row.removedAt).toBe(removedAt);
    },
    20_000,
  );

  it(
    "drains pending events deterministically without waiting for the debounce",
    async () => {
      const watcher = startWatcher();
      const filePath = path.join(scratch.root, "a.wav");
      const size = writeWav(filePath, 1, ADDED_MTIME);

      const deadline = Date.now() + 10_000;
      while (watcher.stats.events === 0 && Date.now() < deadline) {
        await delay(10);
      }
      expect(watcher.stats.events).toBeGreaterThan(0);

      await watcher.drain();

      const row = repo.getFileByPath(filePath);
      expect(row?.fileSize).toBe(size);
      expect(row?.mtimeMs).toBe(ADDED_MTIME);
      expect(row?.removedAt).toBeNull();
    },
    20_000,
  );
});

describe("LibraryWatcher startup resilience", () => {
  it("logs instead of throwing when the root cannot be watched", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    const missingRoot = path.join(scratch.root, "does-not-exist");
    const unavailable = new LibraryWatcher(missingRoot, { index: watchIndex() });

    expect(() => unavailable.start()).not.toThrow();
    await unavailable.close();
  });
});
