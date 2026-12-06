/**
 * Deterministic collection-sidebar fixture.
 *
 * Layout under benchmarks/v2/fixtures/collection-counts/:
 *   seed.sqlite    production schema + 100k files + 25 collections + 50k memberships
 *   fixture.json   metadata used to decide whether a reseed is needed
 *
 * Sizes are fixed: 100,000 files, 25 regular collections, 50,000
 * file_collections rows. Every 25th file (4,000) has removed_at set, and
 * membership pairs are unique by construction: the file id is a bijection of
 * the membership index (i * 7919 mod 100_000, gcd(7919, 100_000) = 1), so the
 * collection choice can vary freely without creating a duplicate pair.
 */
import { copyFile, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { ensureDir, pathExists, rngFor } from "../lib/fixtures";
import { fixtureRoot, openProductionDb } from "../lib/production";

export const FILE_COUNT = 100_000;
export const COLLECTION_COUNT = 25;
export const MEMBERSHIP_COUNT = 50_000;
export const REMOVED_EVERY = 25;
export const REMOVED_COUNT = FILE_COUNT / REMOVED_EVERY;
export const REMOVED_PERCENT = 4;

const FIXTURE_VERSION = 1;
const BASE_MTIME_MS = 1_700_000_000_000;
const NOW = "2025-01-01T00:00:00.000Z";
const REMOVED_AT = "2026-01-01T00:00:00.000Z";

export interface CollectionCountsFixture {
  root: string;
  seedDb: string;
  files: number;
  collections: number;
  memberships: number;
  removed: number;
  bytes: number;
  generated: boolean;
}

interface FixtureMeta {
  version: number;
  seedDb: string;
  files: number;
  collections: number;
  memberships: number;
  removed: number;
}

interface FixtureCounts {
  files: number;
  collections: number;
  memberships: number;
  removed: number;
}

export function fileId(index: number): string {
  return `file-${String(index).padStart(6, "0")}`;
}

export function collectionId(index: number): string {
  return `collection-${String(index).padStart(2, "0")}`;
}

export function collectionName(index: number): string {
  return `Collection ${String(index).padStart(2, "0")}`;
}

function isRemoved(index: number): boolean {
  return index % REMOVED_EVERY === 0;
}

async function removeDb(dbPath: string): Promise<void> {
  await rm(dbPath, { force: true });
  await rm(`${dbPath}-wal`, { force: true });
  await rm(`${dbPath}-shm`, { force: true });
}

async function readCounts(dbPath: string): Promise<FixtureCounts | null> {
  if (!(await pathExists(dbPath))) return null;
  const { sqlite } = openProductionDb(dbPath);
  try {
    return sqlite
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM files) AS files,
           (SELECT COUNT(*) FROM collections) AS collections,
           (SELECT COUNT(*) FROM file_collections) AS memberships,
           (SELECT COUNT(*) FROM files WHERE removed_at IS NOT NULL) AS removed`,
      )
      .get() as FixtureCounts;
  } finally {
    sqlite.close();
  }
}

function countsMatch(counts: FixtureCounts | null): counts is FixtureCounts {
  return (
    counts !== null &&
    counts.files === FILE_COUNT &&
    counts.collections === COLLECTION_COUNT &&
    counts.memberships === MEMBERSHIP_COUNT &&
    counts.removed === REMOVED_COUNT
  );
}

async function readMeta(metaPath: string): Promise<FixtureMeta | null> {
  try {
    const parsed = JSON.parse(await readFile(metaPath, "utf8")) as FixtureMeta;
    return parsed && parsed.version === FIXTURE_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

async function seedDatabase(seedDb: string): Promise<void> {
  await removeDb(seedDb);
  const { sqlite } = openProductionDb(seedDb);
  try {
    const insertCollection = sqlite.prepare(
      `INSERT INTO collections (id, name, color, created_at, is_smart, filter)
       VALUES (?, ?, ?, ?, 0, NULL)`,
    );
    const insertFile = sqlite.prepare(
      `INSERT INTO files (
         id, path, filename, library_root, directory, format, codec, duration,
         sample_rate, bit_depth, channels, file_size, mtime_ms, is_favorite,
         removed_at, last_scanned_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    );
    const insertMembership = sqlite.prepare(
      `INSERT INTO file_collections (file_id, collection_id) VALUES (?, ?)`,
    );

    const nextCollection = rngFor("collection-counts-memberships");

    const seed = sqlite.transaction(() => {
      for (let index = 0; index < COLLECTION_COUNT; index += 1) {
        insertCollection.run(
          collectionId(index),
          collectionName(index),
          index % 2 === 0 ? "#3b82f6" : null,
          NOW,
        );
      }

      for (let index = 0; index < FILE_COUNT; index += 1) {
        const id = fileId(index);
        insertFile.run(
          id,
          `library/${id}.flac`,
          `${id}.flac`,
          "library",
          "library",
          "flac",
          "FLAC",
          180,
          44_100,
          16,
          2,
          1_000,
          BASE_MTIME_MS + index,
          isRemoved(index) ? REMOVED_AT : null,
          NOW,
          NOW,
          NOW,
        );
      }

      // Unique pairs: fileIndex is injective on 0..49999, so the pair is
      // unique no matter which collection is drawn.
      for (let index = 0; index < MEMBERSHIP_COUNT; index += 1) {
        const index2 = (index * 7919) % FILE_COUNT;
        const collection = Math.floor(nextCollection() * COLLECTION_COUNT);
        insertMembership.run(fileId(index2), collectionId(collection));
      }
    });
    seed();

    // Plan stability: one ANALYZE from the finished seed, reused by every arm.
    sqlite.exec("ANALYZE");
    sqlite.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    sqlite.close();
  }
}

export async function ensureCollectionCountsFixture(): Promise<CollectionCountsFixture> {
  const root = fixtureRoot("collection-counts");
  const seedDb = path.join(root, "seed.sqlite");
  const metaPath = path.join(root, "fixture.json");
  await ensureDir(root);

  const meta = await readMeta(metaPath);
  const counts = await readCounts(seedDb);
  if (meta && meta.seedDb === seedDb && countsMatch(counts)) {
    return {
      root,
      seedDb,
      files: counts.files,
      collections: counts.collections,
      memberships: counts.memberships,
      removed: counts.removed,
      bytes: (await stat(seedDb)).size,
      generated: false,
    };
  }

  console.log("fixture: seeding 100,000 files / 25 collections / 50,000 memberships (once)");
  await seedDatabase(seedDb);
  const seeded = await readCounts(seedDb);
  if (!countsMatch(seeded)) {
    throw new Error(
      `seed database holds ${JSON.stringify(seeded)}, expected files=${FILE_COUNT} collections=${COLLECTION_COUNT} memberships=${MEMBERSHIP_COUNT} removed=${REMOVED_COUNT}`,
    );
  }
  const bytes = (await stat(seedDb)).size;
  await writeFile(
    metaPath,
    `${JSON.stringify({
      version: FIXTURE_VERSION,
      seedDb,
      files: seeded.files,
      collections: seeded.collections,
      memberships: seeded.memberships,
      removed: seeded.removed,
    } satisfies FixtureMeta)}\n`,
    "utf8",
  );

  return {
    root,
    seedDb,
    files: seeded.files,
    collections: seeded.collections,
    memberships: seeded.memberships,
    removed: seeded.removed,
    bytes,
    generated: true,
  };
}

/** Copy the pristine seed to a working database (copy time is not measured). */
export async function copySeedDatabase(seedDb: string, targetDb: string): Promise<void> {
  await removeDb(targetDb);
  await copyFile(seedDb, targetDb);
}

export { REMOVED_AT };
