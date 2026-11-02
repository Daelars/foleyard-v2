import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import {
  CURRENT_SCHEMA_VERSION,
  getDatabaseVersionInfo,
  initializeDatabaseSchema,
} from "./migrations";

// Area: Dossier schema. Version 3 adds the analysis cache and saved regions;
// applying the migration again is a no-op and an old database baselines to
// the current version without losing its rows.

describe("dossier schema migration", () => {
  const databases: Database.Database[] = [];

  function open() {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    databases.push(sqlite);
    return sqlite;
  }

  afterEach(() => {
    for (const sqlite of databases.splice(0)) sqlite.close();
  });

  it("creates the analysis and region tables at version 3", () => {
    const sqlite = open();
    initializeDatabaseSchema(sqlite);
    expect(CURRENT_SCHEMA_VERSION).toBe(3);
    expect(getDatabaseVersionInfo(sqlite).appliedVersion).toBe(3);

    const tables = sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('file_analysis', 'file_regions') ORDER BY name",
      )
      .all() as Array<{ name: string }>;
    expect(tables.map((table) => table.name)).toEqual([
      "file_analysis",
      "file_regions",
    ]);
  });

  it("is idempotent and keeps existing file rows", () => {
    const sqlite = open();
    initializeDatabaseSchema(sqlite);
    sqlite
      .prepare("INSERT INTO files (id, path, filename) VALUES (?, ?, ?)")
      .run("file-a", "/library/a.wav", "a.wav");

    initializeDatabaseSchema(sqlite);

    const file = sqlite
      .prepare("SELECT id FROM files WHERE id = ?")
      .get("file-a") as { id: string } | undefined;
    expect(file?.id).toBe("file-a");
    expect(getDatabaseVersionInfo(sqlite).appliedVersion).toBe(3);
  });

  it("baselines a pre-ledger database to the current version", () => {
    const sqlite = open();
    sqlite.exec(`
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
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    `);
    expect(getDatabaseVersionInfo(sqlite).migration).toBe("unversioned");

    initializeDatabaseSchema(sqlite);

    const info = getDatabaseVersionInfo(sqlite);
    expect(info.migration).toBe("versioned");
    expect(info.appliedVersion).toBe(3);
    expect(
      sqlite
        .prepare("SELECT name FROM sqlite_master WHERE name = 'file_regions'")
        .get(),
    ).toBeTruthy();
  });
});
