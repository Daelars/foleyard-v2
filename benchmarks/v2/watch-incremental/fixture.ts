/**
 * Deterministic 100k-file fixture and SQLite seed for the watch-incremental
 * benchmark.
 *
 * The tree is 100,000 zero-byte `*.wav` files spread across 100 directories.
 * The database is built through `openProductionDb`, so it carries the shipped
 * schema, indexes and FTS triggers. The pristine seed copy is never touched by
 * a measured run: every iteration copies it to a work database first.
 */
import { existsSync } from "node:fs";
import { copyFile, mkdir, open, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

import type Database from "better-sqlite3";

import { fixtureRoot, openProductionDb, statAll } from "../lib/production";

/** Fixed timestamps keep every run's final DB byte-for-byte comparable. */
export const NOW = "2026-12-05T02:00:00.000Z";
export const REMOVED_AT = "2026-12-05T02:00:01.000Z";
export const ADDED_MTIME_MS = Date.parse("2026-12-05T02:00:02.000Z");
export const MODIFIED_MTIME_MS = Date.parse("2026-12-05T02:00:03.000Z");

const MARKER_VERSION = 1;
const DIRECTORIES = 100;

export interface FixturePaths {
  files: number;
  directories: number;
  root: string;
  seedDb: string;
  workDb: string;
  markerPath: string;
  added: { path: string };
  modified: { path: string; seedMtimeMs: number };
  deleted: { path: string; seedMtimeMs: number };
}

interface FixtureMarker {
  version: number;
  files: number;
  directories: number;
  bytes: number;
  modifiedMtimeMs: number;
  deletedMtimeMs: number;
}

function fixtureDir(): string {
  return fixtureRoot("watch-incremental");
}

function directoryName(index: number): string {
  return `dir${String(index % DIRECTORIES).padStart(3, "0")}`;
}

function fileName(index: number): string {
  return `clip-${String(index).padStart(6, "0")}.wav`;
}

function filePathFor(root: string, index: number): string {
  return path.join(root, directoryName(index), fileName(index));
}

/** A name that sorts after every `clip-*` file and never collides with one. */
const ADDED_FILE = "zz-added.wav";

function modifiedIndex(files: number): number {
  return files > 7 ? 7 : 0;
}

function deletedIndex(files: number): number {
  return files >= 20_000 ? 12_345 : Math.max(1, Math.floor(files / 2));
}

function pathsFor(files: number): FixturePaths {
  const directory = fixtureDir();
  const root = path.join(directory, `tree-${files}`);
  const created = modifiedIndex(files);
  const deleted = deletedIndex(files);
  return {
    files,
    directories: DIRECTORIES,
    root,
    seedDb: path.join(directory, `seed-${files}.sqlite`),
    workDb: path.join(directory, `work-${files}.sqlite`),
    markerPath: path.join(directory, `fixture-${files}.json`),
    added: { path: path.join(root, directoryName(0), ADDED_FILE) },
    // The seed mtimes are filled from the marker before use.
    modified: { path: filePathFor(root, created), seedMtimeMs: 0 },
    deleted: { path: filePathFor(root, deleted), seedMtimeMs: 0 },
  };
}

async function readMarker(markerPath: string): Promise<FixtureMarker | null> {
  try {
    const parsed = JSON.parse(await readFile(markerPath, "utf8")) as FixtureMarker;
    return parsed.version === MARKER_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

async function createEmptyFile(filePath: string): Promise<void> {
  const handle = await open(filePath, "w");
  await handle.close();
}

async function createEmptyFiles(filePaths: readonly string[], concurrency = 64): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, filePaths.length) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= filePaths.length) return;
      await createEmptyFile(filePaths[index]!);
    }
  });
  await Promise.all(workers);
}

function allPaths(root: string, files: number): string[] {
  const result: string[] = new Array(files);
  for (let index = 0; index < files; index += 1) result[index] = filePathFor(root, index);
  return result;
}

async function createTree(root: string, files: number): Promise<void> {
  await rm(root, { recursive: true, force: true });
  for (let index = 0; index < Math.min(DIRECTORIES, files); index += 1) {
    await mkdir(path.join(root, directoryName(index)), { recursive: true });
  }
  await createEmptyFiles(allPaths(root, files));
}

function seedDatabase(
  dbPath: string,
  root: string,
  rows: ReadonlyArray<{ path: string; size: number; mtimeMs: number }>,
): void {
  const { sqlite } = openProductionDb(dbPath);
  const insert = sqlite.prepare(
    `INSERT INTO files (id, path, filename, library_root, directory, format, file_size, mtime_ms, removed_at, last_scanned_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  );
  const insertRows = sqlite.transaction(
    (records: ReadonlyArray<{ path: string; size: number; mtimeMs: number }>) => {
      for (let index = 0; index < records.length; index += 1) {
        const record = records[index]!;
        const relative = path.relative(root, path.dirname(record.path));
        const directory = relative === "." ? null : relative || null;
        insert.run(
          // Deterministic ids (batchUpsertFiles would generate a uuid).
          `bench-${String(index).padStart(6, "0")}`,
          record.path,
          path.basename(record.path),
          root,
          directory,
          path.extname(record.path).toLowerCase().slice(1) || null,
          record.size,
          record.mtimeMs,
          NOW,
          NOW,
        );
      }
    },
  );
  insertRows(rows);
  sqlite.exec("ANALYZE");
  sqlite.pragma("wal_checkpoint(TRUNCATE)");
  sqlite.close();
}

async function removeDbSidecars(dbPath: string): Promise<void> {
  await rm(`${dbPath}-wal`, { force: true });
  await rm(`${dbPath}-shm`, { force: true });
}

/**
 * Reuse the expensive tree/DB when the marker matches; otherwise build both.
 * Returns paths with the seed mtimes the reset path must restore.
 */
export async function ensureFixture(files: number): Promise<FixturePaths> {
  if (!Number.isInteger(files) || files < 10) {
    throw new Error(`--files must be an integer >= 10 (got ${files})`);
  }
  const fx = pathsFor(files);
  await mkdir(fixtureDir(), { recursive: true });

  const marker = (await readMarker(fx.markerPath)) ?? null;
  const markerMatches =
    marker !== null &&
    marker.files === files &&
    marker.directories === DIRECTORIES &&
    marker.bytes === 0 &&
    existsSync(fx.root) &&
    existsSync(fx.seedDb);

  if (markerMatches) {
    fx.modified.seedMtimeMs = marker.modifiedMtimeMs;
    fx.deleted.seedMtimeMs = marker.deletedMtimeMs;
    return fx;
  }

  const treeReusable =
    marker !== null &&
    marker.files === files &&
    marker.directories === DIRECTORIES &&
    existsSync(fx.root);

  let stats: Array<{ path: string; size: number; mtimeMs: number }>;
  if (treeReusable) {
    stats = await statAll(allPaths(fx.root, files));
  } else {
    await createTree(fx.root, files);
    stats = await statAll(allPaths(fx.root, files));
  }

  await rm(fx.seedDb, { force: true });
  await removeDbSidecars(fx.seedDb);
  seedDatabase(fx.seedDb, fx.root, stats);

  const modifiedRow = stats[modifiedIndex(files)]!;
  const deletedRow = stats[deletedIndex(files)]!;
  const nextMarker: FixtureMarker = {
    version: MARKER_VERSION,
    files,
    directories: DIRECTORIES,
    bytes: 0,
    modifiedMtimeMs: modifiedRow.mtimeMs,
    deletedMtimeMs: deletedRow.mtimeMs,
  };
  await writeFile(fx.markerPath, `${JSON.stringify(nextMarker, null, 2)}\n`, "utf8");

  fx.modified.seedMtimeMs = nextMarker.modifiedMtimeMs;
  fx.deleted.seedMtimeMs = nextMarker.deletedMtimeMs;
  return fx;
}

/**
 * Restore the exact seed state: remove the added file, recreate the deleted
 * one, reset both mtimes, and copy the pristine seed database over the work
 * database (dropping any WAL sidecars).
 */
export async function resetToSeed(fx: FixturePaths): Promise<void> {
  await rm(fx.added.path, { force: true });
  await writeFile(fx.deleted.path, Buffer.alloc(0));
  await utimes(fx.deleted.path, new Date(fx.deleted.seedMtimeMs), new Date(fx.deleted.seedMtimeMs));
  await writeFile(fx.modified.path, Buffer.alloc(0));
  await utimes(
    fx.modified.path,
    new Date(fx.modified.seedMtimeMs),
    new Date(fx.modified.seedMtimeMs),
  );

  await rm(fx.workDb, { force: true });
  await removeDbSidecars(fx.workDb);
  await copyFile(fx.seedDb, fx.workDb);
}

/** The three scenario changes on disk, with deterministic mtimes. */
export async function applyScenarioChanges(fx: FixturePaths): Promise<void> {
  await writeFile(fx.added.path, Buffer.alloc(0));
  await utimes(fx.added.path, new Date(ADDED_MTIME_MS), new Date(ADDED_MTIME_MS));
  await writeFile(fx.modified.path, Buffer.from([0x2a]));
  await utimes(
    fx.modified.path,
    new Date(MODIFIED_MTIME_MS),
    new Date(MODIFIED_MTIME_MS),
  );
  await rm(fx.deleted.path, { force: true });
}

/**
 * Hash of the columns the spec declares as the parity contract.
 *
 * Streams the same bytes `hashJson` would produce for the full array
 * (`[` + stable-stringified rows joined by `,` + `]`) so 100k rows do not
 * require one giant JSON string or array in memory.
 */
export function parityHash(sqlite: Database.Database): string {
  const hash = createHash("sha256");
  hash.update("[");
  let first = true;
  const rows = (
    sqlite.prepare(
      "SELECT path, removed_at, file_size, mtime_ms, directory FROM files ORDER BY path",
    ) as unknown as {
      iterate(): Iterable<{
        path: string;
        removed_at: string | null;
        file_size: number | null;
        mtime_ms: number | null;
        directory: string | null;
      }>;
    }
  ).iterate();
  for (const row of rows) {
    if (!first) hash.update(",");
    first = false;
    // Keys inserted in stableStringify's alphabetical order.
    hash.update(
      JSON.stringify({
        directory: row.directory,
        file_size: row.file_size,
        mtime_ms: row.mtime_ms,
        path: row.path,
        removed_at: row.removed_at,
      }),
    );
  }
  hash.update("]");
  return `sha256:${hash.digest("hex")}`;
}

export function checksum(files: number): string {
  return `files=${files},added=1,modified=1,removed=1`;
}

export interface ExpectedRowState {
  removed: boolean;
  fileSize?: number;
  mtimeMs?: number;
}

/** Confirm one row is queryable in the state the scenario expects. */
export function assertRowState(
  sqlite: Database.Database,
  filePath: string,
  expected: ExpectedRowState,
): void {
  const row = sqlite
    .prepare("SELECT file_size, mtime_ms, removed_at FROM files WHERE path = ?")
    .get(filePath) as { file_size: number | null; mtime_ms: number | null; removed_at: string | null } | undefined;
  if (!row) throw new Error(`no row for ${filePath}`);
  if (expected.removed) {
    if (row.removed_at === null) throw new Error(`row for ${filePath} is not marked removed`);
    return;
  }
  if (row.removed_at !== null) throw new Error(`row for ${filePath} is still marked removed`);
  if (expected.fileSize !== undefined && row.file_size !== expected.fileSize) {
    throw new Error(`row for ${filePath} has size ${row.file_size}, expected ${expected.fileSize}`);
  }
  if (expected.mtimeMs !== undefined && row.mtime_ms !== expected.mtimeMs) {
    throw new Error(`row for ${filePath} has mtime ${row.mtime_ms}, expected ${expected.mtimeMs}`);
  }
}
