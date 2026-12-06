/**
 * Deterministic 100k rescan fixture.
 *
 * Layout under benchmarks/v2/fixtures/rescan-100k/:
 *   library/d000/sfx_000001.wav ... d099/sfx_100000.wav   100,000 zero-byte files
 *   seed.sqlite                                           pristine database, seeded once
 *   fixture.json                                          fixture metadata
 *
 * Every file gets a deterministic whole-millisecond mtime:
 *   original = BASE_MTIME_MS + index
 *   on disk  = original + 60_000ms for every 100th file
 * The seed database stores the original mtime. An unchanged rescan therefore
 * detects exactly 1,000 changed files, and Node's stat, Go's UnixMilli and the
 * SQLite integers all agree (whole milliseconds avoid float ns->ms rounding).
 *
 * Each measured run gets a fresh copy of seed.sqlite, so the disk state stays
 * fixed for the whole benchmark; the copy happens outside the measured window.
 */
import { copyFile, readFile, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import { mapConcurrent } from "@yard-core";

import { directoryStats, ensureDir, pathExists } from "../lib/fixtures";
import { fixtureRoot, openProductionDb } from "../lib/production";

export const FILE_COUNT = 100_000;
export const DIR_COUNT = 100;
export const CHANGE_COUNT = 1_000;
export const CHANGE_EVERY = FILE_COUNT / CHANGE_COUNT;
export const MTIME_BUMP_MS = 60_000;

const FIXTURE_VERSION = 2;
const FILES_PER_DIR = FILE_COUNT / DIR_COUNT;
const BASE_MTIME_MS = 1_700_000_000_000;
const SEED_LAST_SCANNED_AT = "2026-01-01T00:00:00.000Z";
const WRITE_CONCURRENCY = 128;
const MTIME_CONCURRENCY = 64;

export interface RescanFixture {
  root: string;
  libraryRoot: string;
  seedDb: string;
  files: number;
  bytes: number;
  changed: number;
  generated: boolean;
}

interface FixtureMeta {
  version: number;
  libraryRoot: string;
  files: number;
  bytes: number;
  changed: number;
}

function dirName(index: number): string {
  return `d${String(index).padStart(3, "0")}`;
}

function fileName(index: number): string {
  return `sfx_${String(index + 1).padStart(6, "0")}.wav`;
}

function originalMtimeMs(index: number): number {
  return BASE_MTIME_MS + index;
}

function diskMtimeMs(index: number): number {
  return originalMtimeMs(index) + (index % CHANGE_EVERY === 0 ? MTIME_BUMP_MS : 0);
}

function filePath(libraryRoot: string, index: number): string {
  return path.join(
    libraryRoot,
    dirName(Math.floor(index / FILES_PER_DIR)),
    fileName(index),
  );
}

async function removeDb(dbPath: string): Promise<void> {
  await rm(dbPath, { force: true });
  await rm(`${dbPath}-wal`, { force: true });
  await rm(`${dbPath}-shm`, { force: true });
}

async function createLibrary(libraryRoot: string): Promise<void> {
  for (let directory = 0; directory < DIR_COUNT; directory += 1) {
    await ensureDir(path.join(libraryRoot, dirName(directory)));
  }
  let written = 0;
  await mapConcurrent(Array.from({ length: FILE_COUNT }, (_, index) => index), WRITE_CONCURRENCY, async (index) => {
    await writeFile(filePath(libraryRoot, index), "");
    written += 1;
    if (written % 20_000 === 0) console.log(`fixture: created ${written}/${FILE_COUNT} files`);
  });
}

/** Re-assert every mtime once, when the tree is generated. */
async function applyMtimes(libraryRoot: string): Promise<void> {
  await mapConcurrent(Array.from({ length: FILE_COUNT }, (_, index) => index), MTIME_CONCURRENCY, async (index) => {
    const date = new Date(diskMtimeMs(index));
    await utimes(filePath(libraryRoot, index), date, date);
  });
}

/**
 * Seed 100k rows that match every path. duration/sample_rate/... are non-null
 * because the production changed-test treats `duration === null` as changed;
 * a row without metadata would turn an "unchanged" scan into a full re-index.
 */
async function seedDatabase(seedDb: string, libraryRoot: string): Promise<void> {
  await removeDb(seedDb);
  const { sqlite } = openProductionDb(seedDb);
  try {
    const insert = sqlite.prepare(
      `INSERT INTO files (
         id, path, filename, library_root, directory, format, codec, duration,
         sample_rate, bit_depth, channels, file_size, mtime_ms, is_favorite,
         removed_at, last_scanned_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const transaction = sqlite.transaction(() => {
      for (let index = 0; index < FILE_COUNT; index += 1) {
        insert.run(
          `f${String(index + 1).padStart(6, "0")}`,
          filePath(libraryRoot, index),
          fileName(index),
          libraryRoot,
          dirName(Math.floor(index / FILES_PER_DIR)),
          "wav",
          "PCM",
          1,
          48_000,
          16,
          2,
          0,
          originalMtimeMs(index),
          0,
          null,
          SEED_LAST_SCANNED_AT,
          SEED_LAST_SCANNED_AT,
          SEED_LAST_SCANNED_AT,
        );
      }
    });
    transaction();
    const count = (sqlite.prepare("SELECT COUNT(*) AS n FROM files").get() as { n: number }).n;
    if (count !== FILE_COUNT) {
      throw new Error(`seed database holds ${count} rows, expected ${FILE_COUNT}`);
    }
    sqlite.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    sqlite.close();
  }
}

async function seedRowCount(dbPath: string): Promise<number | null> {
  if (!(await pathExists(dbPath))) return null;
  const { sqlite } = openProductionDb(dbPath);
  try {
    return (sqlite.prepare("SELECT COUNT(*) AS n FROM files").get() as { n: number }).n;
  } finally {
    sqlite.close();
  }
}

async function readMeta(metaPath: string): Promise<FixtureMeta | null> {
  try {
    const parsed = JSON.parse(await readFile(metaPath, "utf8")) as FixtureMeta;
    return parsed && parsed.version === FIXTURE_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

export async function ensureRescanFixture(): Promise<RescanFixture> {
  const root = fixtureRoot("rescan-100k");
  const libraryRoot = path.resolve(path.join(root, "library"));
  const seedDb = path.join(root, "seed.sqlite");
  const metaPath = path.join(root, "fixture.json");
  await ensureDir(root);

  const meta = await readMeta(metaPath);
  if (meta && meta.libraryRoot === libraryRoot && meta.files === FILE_COUNT) {
    const actual = await directoryStats(libraryRoot).catch(() => null);
    if (actual && actual.files === FILE_COUNT && actual.bytes === 0) {
      // The tree is left untouched between invocations: no mtime rewrites, so
      // the OS metadata cache and real-time AV stay quiet. A changed mtime
      // would break the changed-file count, which every arm asserts.
      const rows = await seedRowCount(seedDb);
      if (rows !== FILE_COUNT) {
        console.log("fixture: reseeding database from the existing 100k tree");
        await seedDatabase(seedDb, libraryRoot);
      }
      return {
        root,
        libraryRoot,
        seedDb,
        files: FILE_COUNT,
        bytes: 0,
        changed: CHANGE_COUNT,
        generated: false,
      };
    }
  }

  console.log("fixture: generating 100,000 zero-byte wav files (once)");
  await rm(libraryRoot, { recursive: true, force: true });
  await removeDb(seedDb);
  await rm(metaPath, { force: true });

  await createLibrary(libraryRoot);
  await applyMtimes(libraryRoot);
  console.log("fixture: seeding database (production schema, indexes and FTS triggers)");
  await seedDatabase(seedDb, libraryRoot);
  await writeFile(
    metaPath,
    `${JSON.stringify({
      version: FIXTURE_VERSION,
      libraryRoot,
      files: FILE_COUNT,
      bytes: 0,
      changed: CHANGE_COUNT,
    } satisfies FixtureMeta)}\n`,
    "utf8",
  );

  return {
    root,
    libraryRoot,
    seedDb,
    files: FILE_COUNT,
    bytes: 0,
    changed: CHANGE_COUNT,
    generated: true,
  };
}

/** Copy the pristine seed to a working database (copy time is not measured). */
export async function copySeedDatabase(seedDb: string, targetDb: string): Promise<void> {
  await removeDb(targetDb);
  await copyFile(seedDb, targetDb);
}
