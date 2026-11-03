import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import { getFilesByIdsRaw } from "./by-ids";

// Area: raw batched file lookup (auto-tag perf). One prepared statement per
// id-chunk size, mapped to the same shape Drizzle's getFileById returns.

function createDatabase(): Database.Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE files (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,
      filename TEXT NOT NULL,
      library_root TEXT,
      directory TEXT,
      format TEXT,
      codec TEXT,
      duration REAL,
      sample_rate INTEGER,
      bit_depth INTEGER,
      channels INTEGER,
      file_size INTEGER,
      mtime_ms INTEGER,
      is_favorite INTEGER DEFAULT 0,
      removed_at TEXT,
      last_scanned_at TEXT,
      created_at TEXT,
      updated_at TEXT
    )
  `);
  const insert = db.prepare(
    `INSERT INTO files (id, path, filename, library_root, directory, format, codec, duration,
       sample_rate, bit_depth, channels, file_size, mtime_ms, is_favorite, removed_at,
       last_scanned_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (let index = 0; index < 3; index += 1) {
    insert.run(
      `f${index}`,
      `P:/lib/f${index}.wav`,
      `f${index}.wav`,
      "P:/lib",
      "P:/lib",
      "wav",
      "pcm",
      1.5,
      48000,
      24,
      2,
      1234,
      1700000000000,
      index === 1 ? 1 : 0,
      index === 2 ? "2026-01-01T00:00:00.000Z" : null,
      "2026-01-02T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    );
  }
  return db;
}

describe("getFilesByIdsRaw", () => {
  let db: Database.Database | null = null;

  afterEach(() => {
    db?.close();
    db = null;
  });

  it("maps snake_case rows to the indexed shape", () => {
    db = createDatabase();
    expect(getFilesByIdsRaw(["f0", "f1", "f2"], db)).toEqual([
      expect.objectContaining({
        id: "f0",
        filename: "f0.wav",
        libraryRoot: "P:/lib",
        duration: 1.5,
        sampleRate: 48000,
        bitDepth: 24,
        channels: 2,
        fileSize: 1234,
        mtimeMs: 1700000000000,
        isFavorite: false,
        removedAt: null,
        lastScannedAt: "2026-01-02T00:00:00.000Z",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
      expect.objectContaining({ id: "f1", isFavorite: true }),
      expect.objectContaining({ id: "f2", removedAt: "2026-01-01T00:00:00.000Z" }),
    ]);
  });

  it("omits unknown ids and dedupes repeats", () => {
    db = createDatabase();
    expect(getFilesByIdsRaw(["f1", "missing", "f1"], db).map((file) => file.id)).toEqual(["f1"]);
    expect(getFilesByIdsRaw([], db)).toEqual([]);
  });

  it("chunks past the SQLite variable limit", () => {
    db = createDatabase();
    const ids = Array.from({ length: 1500 }, (_, index) => `f${index}`);
    expect(getFilesByIdsRaw(ids, db).map((file) => file.id).sort()).toEqual(["f0", "f1", "f2"]);
  });
});
