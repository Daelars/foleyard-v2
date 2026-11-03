import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { wavBuffer } from "@/test/audio-fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { SqliteSettingsRepository } from "@/lib/database/settings-repository";
import { METADATA_EXTRACTION_VERSION, extractMetadata } from "@/lib/metadata";
import { RealFileSystemSeam } from "@/lib/scanner/filesystem";
import { ScanRunner } from "@/lib/scanner/scan-runner";

// Area: scanner metadata repair. An extractor fix cannot reach rows that were
// already indexed: reconcile only re-reads a file when its size, mtime or row
// changed, so a value written by the old rules stays wrong forever. The
// extractor version marker makes the first scan after an upgrade re-read every
// file once — without rewriting rows or re-triggering auto-tag — and keeps
// later scans as cheap as before.

const dirs: string[] = [];
let sqlite: TestDatabase | null = null;

function scratchLibrary(contents: Buffer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-refresh-"));
  dirs.push(dir);
  const target = path.join(dir, "kick.wav");
  fs.writeFileSync(target, contents);
  return { dir, target };
}

afterEach(() => {
  sqlite?.close();
  sqlite = null;
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function runToIdle(runner: ScanRunner) {
  const started = runner.startScan();
  expect(started.started).toBe(true);
  const deadline = Date.now() + 30000;
  for (;;) {
    if (!runner.getStatus().running) return runner.getStatus();
    if (Date.now() > deadline) throw new Error("scan did not finish in time");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function createRunner(options: {
  libraryRoot: string;
  marker: { version: number };
  arrivals?: string[][];
}) {
  const files = new SqliteAudioFileRepository(sqlite!);
  const settings = new SqliteSettingsRepository(sqlite!);
  settings.setLibraryRoots([options.libraryRoot]);

  const runner = new ScanRunner({
    fileRepo: files as never,
    settingsRepo: settings as never,
    getLibraryRoots: () => settings.getLibraryRoots(),
    fs: new RealFileSystemSeam(),
    metadataExtractor: { extract: extractMetadata },
    shouldRefreshAllMetadata: () => options.marker.version < METADATA_EXTRACTION_VERSION,
    onMetadataRefreshed: () => {
      options.marker.version = METADATA_EXTRACTION_VERSION;
    },
    onComplete: ({ fileIds }) => options.arrivals?.push(fileIds),
  });

  return { files, settings, runner };
}

describe("metadata refresh after an extractor upgrade", () => {
  it("repairs a stale duration on the next scan, once", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sqlite = createTestDatabase();
    const { target } = scratchLibrary(
      wavBuffer({ sampleRate: 96000, bitDepth: 24, channels: 2, seconds: 8 }),
    );
    const arrivals: string[][] = [];
    const marker = { version: 0 };
    const { files, runner } = createRunner({
      libraryRoot: path.dirname(target),
      marker,
      arrivals,
    });

    // First scan indexes the file and records the extractor version.
    const fresh = await runToIdle(runner);
    expect(fresh.metadataProcessed).toBe(1);
    expect(files.getFileByPath(target)?.duration).toBeCloseTo(8, 3);
    expect(marker.version).toBe(METADATA_EXTRACTION_VERSION);

    // Rewrite the row as the old extractor left it: 32 KiB of 96 kHz /
    // 24-bit stereo is 0.0568 s.
    sqlite.prepare("UPDATE files SET duration = 0.0568125 WHERE path = ?").run(target);

    // A normal rescan trusts the unchanged row: nothing re-reads the file.
    const unchanged = await runToIdle(runner);
    expect(unchanged.metadataProcessed).toBe(0);
    expect(files.getFileByPath(target)?.duration).toBeCloseTo(0.0568125, 6);

    // An extractor upgrade (marker behind the code) repairs it.
    marker.version = 0;
    arrivals.length = 0;
    const repair = await runToIdle(runner);

    expect(repair.metadataProcessed).toBe(1);
    expect(files.getFileByPath(target)?.duration).toBeCloseTo(8, 3);
    // The row itself was already correct, so it is not an "updated" file and
    // the arrival list stays empty: auto-tagging must not re-run library-wide.
    expect(repair.updated).toBe(0);
    expect(repair.skippedUnchanged).toBe(1);
    expect(arrivals).toEqual([[]]);
    expect(marker.version).toBe(METADATA_EXTRACTION_VERSION);

    // And the sweep does not repeat on the scan after that.
    const settled = await runToIdle(runner);
    expect(settled.metadataProcessed).toBe(0);
  });
});
