/**
 * Deterministic 100k-file search fixture (database only).
 *
 * Layout under benchmarks/v2/fixtures/search-typeahead/:
 *   search.sqlite   100,000 rows in the production schema, indexes and FTS
 *                   trigram triggers
 *
 * Composition (per block of 50 indices, `index % 50`):
 *   slots 0..46   sfx_000001_kick.wav style: 94,000 rows (94%)
 *   slots 47..49  drum_/vocal_/tone_ distractor names without any "s": 6,000
 * Every 25th sfx row has removed_at set: 3,760 rows (4% of sfx).
 *
 * Because every sfx name is `sfx_` + a zero-padded six-digit index below
 * 100000, every required query (`s`, `sf`, `sfx`, `sfx_0`, `sfx_0001`) is
 * both a substring and an anchored prefix of exactly the same rows. The
 * distractor families contain no "s", so they never match a query, which
 * makes prefix-range and LIKE/FTS results identical by construction.
 */
import { rm, stat } from "node:fs/promises";
import path from "node:path";

import { ensureDir, pathExists } from "../lib/fixtures";
import { fixtureRoot, openProductionDb } from "../lib/production";

export const FILE_COUNT = 100_000;
export const SFX_COUNT = 94_000;
export const DISTRACTOR_COUNT = 6_000;
export const REMOVED_COUNT = 3_760;

const BLOCK = 50;
const SFX_PER_BLOCK = 47;
const REMOVE_EVERY = 25;
const BASE_MTIME_MS = 1_700_000_000_000;
const SEEDED_AT = "2026-01-01T00:00:00.000Z";
const REMOVED_AT = "2026-02-01T00:00:00.000Z";

/** No word contains "s", so distractor names stay clear of every query. */
const WORDS = [
  "kick",
  "hat",
  "clap",
  "tom",
  "rim",
  "bell",
  "wood",
  "block",
  "thud",
  "thump",
  "boom",
  "tick",
  "click",
  "knock",
  "clave",
  "cowbell",
] as const;

const DISTRACTOR_FAMILIES = ["drum", "vocal", "tone"] as const;

export interface SearchFixture {
  root: string;
  dbPath: string;
  libraryRoot: string;
  files: number;
  bytes: number;
  removed: number;
  generated: boolean;
}

interface SeededRow {
  id: string;
  path: string;
  filename: string;
  directory: string;
  removedAt: string | null;
}

function paddedIndex(index: number): string {
  return String(index + 1).padStart(6, "0");
}

function wordFor(index: number): string {
  return WORDS[(index * 7 + 3) % WORDS.length]!;
}

/** Count of sfx rows at or before `index`; also the sfx row's ordinal. */
function sfxOrdinal(index: number): number {
  return Math.floor(index / BLOCK) * SFX_PER_BLOCK + (index % BLOCK);
}

export function rowAt(index: number, libraryRoot: string): SeededRow {
  const slot = index % BLOCK;
  const digits = paddedIndex(index);
  const word = wordFor(index);
  if (slot >= SFX_PER_BLOCK) {
    const family = DISTRACTOR_FAMILIES[slot - SFX_PER_BLOCK]!;
    return {
      id: `f${digits}`,
      path: path.join(libraryRoot, directoryFor(index), `${family}_${digits}_${word}.wav`),
      filename: `${family}_${digits}_${word}.wav`,
      directory: directoryFor(index),
      removedAt: null,
    };
  }
  const ordinal = sfxOrdinal(index);
  return {
    id: `f${digits}`,
    path: path.join(libraryRoot, directoryFor(index), `sfx_${digits}_${word}.wav`),
    filename: `sfx_${digits}_${word}.wav`,
    directory: directoryFor(index),
    removedAt: ordinal % REMOVE_EVERY === 0 ? REMOVED_AT : null,
  };
}

export function directoryFor(index: number): string {
  return `d${String(index % 100).padStart(3, "0")}`;
}

async function removeDb(dbPath: string): Promise<void> {
  await rm(dbPath, { force: true });
  await rm(`${dbPath}-wal`, { force: true });
  await rm(`${dbPath}-shm`, { force: true });
}

async function seedDatabase(dbPath: string, libraryRoot: string): Promise<void> {
  const { sqlite } = openProductionDb(dbPath);
  try {
    const insert = sqlite.prepare(
      `INSERT INTO files (
         id, path, filename, library_root, directory, format, file_size,
         mtime_ms, is_favorite, removed_at, last_scanned_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const transaction = sqlite.transaction(() => {
      for (let index = 0; index < FILE_COUNT; index += 1) {
        const row = rowAt(index, libraryRoot);
        insert.run(
          row.id,
          row.path,
          row.filename,
          libraryRoot,
          row.directory,
          "wav",
          1024 + ((index * 37) % 4096),
          BASE_MTIME_MS + index,
          index % 17 === 0 ? 1 : 0,
          row.removedAt,
          SEEDED_AT,
          SEEDED_AT,
          SEEDED_AT,
        );
        if ((index + 1) % 25_000 === 0) console.log(`fixture: seeded ${index + 1}/${FILE_COUNT} rows`);
      }
    });
    const started = performance.now();
    transaction();
    console.log(`fixture: insert transaction took ${Math.round(performance.now() - started)} ms`);

    const files = (sqlite.prepare("SELECT COUNT(*) AS n FROM files").get() as { n: number }).n;
    if (files !== FILE_COUNT) throw new Error(`seed holds ${files} rows, expected ${FILE_COUNT}`);

    const removed = (
      sqlite.prepare("SELECT COUNT(*) AS n FROM files WHERE removed_at IS NOT NULL").get() as { n: number }
    ).n;
    if (removed !== REMOVED_COUNT) throw new Error(`seed holds ${removed} removed rows, expected ${REMOVED_COUNT}`);

    const sfx = (
      sqlite.prepare("SELECT COUNT(*) AS n FROM files WHERE substr(filename, 1, 4) = 'sfx_'").get() as {
        n: number;
      }
    ).n;
    if (sfx !== SFX_COUNT) throw new Error(`seed holds ${sfx} sfx rows, expected ${SFX_COUNT}`);

    const stray = (
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM files WHERE substr(filename, 1, 5) = 'sfx_1'")
        .get() as { n: number }
    ).n;
    if (stray !== 0) {
      throw new Error(`${stray} sfx names do not start with a zero-padded six-digit index`);
    }

    const ftsRows = (
      sqlite.prepare("SELECT COUNT(*) AS n FROM files_fts_docsize").get() as { n: number }
    ).n;
    if (ftsRows !== FILE_COUNT) {
      throw new Error(`files_fts holds ${ftsRows} rows, expected ${FILE_COUNT} (triggers did not fire)`);
    }

    sqlite.exec("ANALYZE");
    sqlite.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    sqlite.close();
  }
}

async function rowCount(dbPath: string): Promise<number | null> {
  if (!(await pathExists(dbPath))) return null;
  const { sqlite } = openProductionDb(dbPath);
  try {
    return (sqlite.prepare("SELECT COUNT(*) AS n FROM files").get() as { n: number }).n;
  } catch {
    return null;
  } finally {
    sqlite.close();
  }
}

export async function ensureSearchFixture(): Promise<SearchFixture> {
  const root = fixtureRoot("search-typeahead");
  const dbPath = path.join(root, "search.sqlite");
  const libraryRoot = path.join(root, "library");
  await ensureDir(root);

  const existing = await rowCount(dbPath);
  if (existing === FILE_COUNT) {
    return {
      root,
      dbPath,
      libraryRoot,
      files: FILE_COUNT,
      bytes: (await stat(dbPath)).size,
      removed: REMOVED_COUNT,
      generated: false,
    };
  }

  console.log("fixture: seeding 100,000 rows through the production schema and FTS triggers (once)");
  await removeDb(dbPath);
  await seedDatabase(dbPath, libraryRoot);

  return {
    root,
    dbPath,
    libraryRoot,
    files: FILE_COUNT,
    bytes: (await stat(dbPath)).size,
    removed: REMOVED_COUNT,
    generated: true,
  };
}
