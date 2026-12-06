import type Database from "better-sqlite3";

import type { IndexedAudioFile } from "@yard-core";

import { sqlite as defaultSqlite } from "../connection";
import { SQLITE_MAX_VARIABLES } from "../sql-parameters";

/**
 * Raw batched Library lookups (Application context, #perf).
 *
 * Drizzle builds and maps a query per row for `getFileById`, which the
 * post-scan Auto Tag path called once per arrival and once per attachment.
 * This adapter prepares one statement per id-chunk size and binds the ids
 * directly, so a 500-id job costs one SQLite execution instead of 500
 * Drizzle rounds. Rows are returned in SQLite order; callers that need the
 * caller's order index them by id (see `createV2LibraryPorts`).
 *
 * The statement cache lives per database handle and is keyed by chunk size,
 * so it never outlives the connection it was prepared on. Chunks stay below
 * `SQLITE_MAX_VARIABLES`; the largest seen wins and is reused.
 */

const MAX_ROWS_PER_CHUNK = SQLITE_MAX_VARIABLES - 2;

type FileRow = {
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
  isFavorite: number | boolean | null;
  removedAt: string | null;
  lastScannedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

const SELECT_COLUMNS = `
  id,
  path,
  filename,
  library_root AS libraryRoot,
  directory,
  format,
  codec,
  duration,
  sample_rate AS sampleRate,
  bit_depth AS bitDepth,
  channels,
  file_size AS fileSize,
  mtime_ms AS mtimeMs,
  is_favorite AS isFavorite,
  removed_at AS removedAt,
  last_scanned_at AS lastScannedAt,
  created_at AS createdAt,
  updated_at AS updatedAt`;

function toIndexed(row: FileRow): IndexedAudioFile {
  return {
    id: row.id,
    path: row.path,
    filename: row.filename,
    libraryRoot: row.libraryRoot,
    directory: row.directory,
    format: row.format,
    duration: row.duration,
    sampleRate: row.sampleRate,
    bitDepth: row.bitDepth,
    channels: row.channels,
    fileSize: row.fileSize,
    isFavorite: row.isFavorite === 1 || row.isFavorite === true,
    removedAt: row.removedAt ?? null,
    lastScannedAt: row.lastScannedAt ?? null,
    mtimeMs: row.mtimeMs ?? null,
    createdAt: row.createdAt ?? null,
  };
}

const statements = new WeakMap<Database, Map<number, Database.Statement>>();

function statementFor(sqlite: Database, size: number): Database.Statement {
  let bySize = statements.get(sqlite);
  if (!bySize) {
    bySize = new Map();
    statements.set(sqlite, bySize);
  }
  const cached = bySize.get(size);
  if (cached) return cached;
  const statement = sqlite.prepare(
    `SELECT ${SELECT_COLUMNS} FROM files WHERE id IN (${new Array(size).fill("?").join(", ")})`,
  );
  bySize.set(size, statement);
  return statement;
}

/**
 * Read indexed files by id in chunks, bypassing Drizzle per-row mapping.
 * Unknown ids are simply absent; callers decide how to report them.
 */
export function getFilesByIdsRaw(
  ids: string[],
  sqlite: Database = defaultSqlite as unknown as Database,
): IndexedAudioFile[] {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];

  const out: IndexedAudioFile[] = [];
  for (let start = 0; start < unique.length; start += MAX_ROWS_PER_CHUNK) {
    const chunk = unique.slice(start, start + MAX_ROWS_PER_CHUNK);
    const rows = statementFor(sqlite, chunk.length).all(...chunk) as FileRow[];
    for (const row of rows) out.push(toIndexed(row));
  }
  return out;
}
