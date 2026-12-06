/**
 * Deterministic 20k-vector fixture for findSimilar.
 *
 * Layout under benchmarks/v2/fixtures/find-similar/:
 *   find-similar.sqlite   20,000 files + 20,000 embeddings (model X, dim 512)
 *
 * Vectors are seeded normalized pseudo-random Float32 blobs: the same
 * command produces the same bytes on every machine. Every 25th file is
 * marked removed (4%) so the liveness step is not a no-op. The database is
 * built through `openProductionDb` so it carries the production schema and
 * indexes; `ANALYZE` runs once after seeding.
 */
import { rm, stat } from "node:fs/promises";
import path from "node:path";

import { ensureDir, pathExists, rngFor } from "../lib/fixtures";
import { fixtureRoot, openProductionDb } from "../lib/production";

export const MODEL = "Xenova/clap-htsat-unfused";
export const VECTOR_COUNT = 20_000;
export const DIM = 512;
export const REMOVED_EVERY = 25;
export const REMOVED_COUNT = VECTOR_COUNT / REMOVED_EVERY;
export const TARGET_FILE_ID = "file-000001";

const FIXTURE_DB = "find-similar.sqlite";
const LIBRARY_ROOT = "/foleyard-benchmark/find-similar";
const CREATED_AT = "2026-01-01T00:00:00.000Z";
const REMOVED_AT = "2026-01-02T00:00:00.000Z";
const BASE_MTIME_MS = 1_700_000_000_000;

export interface FindSimilarFixture {
  root: string;
  dbPath: string;
  files: number;
  vectors: number;
  bytes: number;
  removed: number;
  targetFileId: string;
  generated: boolean;
}

function fileId(index: number): string {
  return `file-${String(index).padStart(6, "0")}`;
}

/** Seeded uniform vector, normalized after rounding to Float32. */
function vectorFor(index: number): Float32Array {
  const rng = rngFor(`find-similar:vector:${index}`);
  const vector = new Float32Array(DIM);
  for (let element = 0; element < DIM; element += 1) {
    vector[element] = rng() * 2 - 1;
  }
  let norm = 0;
  for (let element = 0; element < DIM; element += 1) {
    const value = vector[element]!;
    norm += value * value;
  }
  if (norm > 0) {
    const inverse = 1 / Math.sqrt(norm);
    for (let element = 0; element < DIM; element += 1) {
      vector[element] = vector[element]! * inverse;
    }
  }
  return vector;
}

async function removeDb(dbPath: string): Promise<void> {
  await rm(dbPath, { force: true });
  await rm(`${dbPath}-wal`, { force: true });
  await rm(`${dbPath}-shm`, { force: true });
}

async function readCounts(dbPath: string): Promise<{ files: number; vectors: number }> {
  if (!(await pathExists(dbPath))) return { files: 0, vectors: 0 };
  const { sqlite } = openProductionDb(dbPath);
  try {
    const files = (sqlite.prepare("SELECT COUNT(*) AS n FROM files").get() as { n: number }).n;
    const vectors = (
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM file_embeddings WHERE model = ?")
        .get(MODEL) as { n: number }
    ).n;
    return { files, vectors };
  } finally {
    sqlite.close();
  }
}

async function seedDatabase(dbPath: string): Promise<void> {
  const { sqlite } = openProductionDb(dbPath);
  try {
    const insertFile = sqlite.prepare(
      `INSERT INTO files (
         id, path, filename, library_root, directory, format, codec, duration,
         sample_rate, bit_depth, channels, file_size, mtime_ms, is_favorite,
         removed_at, last_scanned_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertVector = sqlite.prepare(
      `INSERT INTO file_embeddings (file_id, model, dim, vec, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    );

    const seed = sqlite.transaction(() => {
      for (let index = 0; index < VECTOR_COUNT; index += 1) {
        const id = fileId(index);
        insertFile.run(
          id,
          `${LIBRARY_ROOT}/${id}.wav`,
          `${id}.wav`,
          LIBRARY_ROOT,
          LIBRARY_ROOT,
          "wav",
          "PCM",
          1.5,
          48_000,
          16,
          2,
          1024 + (index % 1000),
          BASE_MTIME_MS + index,
          0,
          index % REMOVED_EVERY === 0 ? REMOVED_AT : null,
          CREATED_AT,
          CREATED_AT,
          CREATED_AT,
        );
        const vector = vectorFor(index);
        insertVector.run(
          id,
          MODEL,
          DIM,
          Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength),
          CREATED_AT,
        );
      }
    });
    seed();
    sqlite.exec("ANALYZE");
    sqlite.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    sqlite.close();
  }
}

export async function ensureFindSimilarFixture(): Promise<FindSimilarFixture> {
  const root = fixtureRoot("find-similar");
  const dbPath = path.join(root, FIXTURE_DB);
  await ensureDir(root);

  let generated = false;
  let counts = await readCounts(dbPath);
  if (counts.files !== VECTOR_COUNT || counts.vectors !== VECTOR_COUNT) {
    console.log("fixture: seeding 20,000 files and 20,000 x 512-d vectors (once)");
    await removeDb(dbPath);
    await seedDatabase(dbPath);
    counts = { files: VECTOR_COUNT, vectors: VECTOR_COUNT };
    generated = true;
  }

  const bytes = (await stat(dbPath)).size;
  return {
    root,
    dbPath,
    files: counts.files,
    vectors: counts.vectors,
    bytes,
    removed: REMOVED_COUNT,
    targetFileId: TARGET_FILE_ID,
    generated,
  };
}
