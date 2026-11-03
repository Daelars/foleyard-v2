import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import {
  CURRENT_SCHEMA_VERSION,
  DatabaseSchemaTooNewError,
  getDatabaseVersionInfo,
  initializeDatabaseSchema,
} from "./migrations";
import { createDatabaseConnection } from "./connection";

// Area: Dossier schema. Version 3 adds the analysis cache and saved regions;
// applying the migration again is a no-op and an old database baselines to
// the current version without losing its rows. Release readiness adds two
// guards around that: a copy is written before a pending migration, and a
// database written by a newer build is refused instead of "upgraded".

describe("dossier schema migration", () => {
  const databases: Database.Database[] = [];
  const directories: string[] = [];

  function open() {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    databases.push(sqlite);
    return sqlite;
  }

  function openFileDatabase() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-migration-"));
    directories.push(dir);
    const dbPath = path.join(dir, "foleyard.sqlite");
    const sqlite = new Database(dbPath);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    databases.push(sqlite);
    return { dir, dbPath, sqlite };
  }

  afterEach(() => {
    for (const sqlite of databases.splice(0)) sqlite.close();
    for (const dir of directories.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("applies version 5 and keeps the analysis and region tables", () => {
    const sqlite = open();
    initializeDatabaseSchema(sqlite);
    expect(CURRENT_SCHEMA_VERSION).toBe(5);
    expect(getDatabaseVersionInfo(sqlite).appliedVersion).toBe(5);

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
    expect(getDatabaseVersionInfo(sqlite).appliedVersion).toBe(5);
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
    expect(info.appliedVersion).toBe(5);
    expect(
      sqlite
        .prepare("SELECT name FROM sqlite_master WHERE name = 'file_regions'")
        .get(),
    ).toBeTruthy();
  });

  it("drops the index the unchanged-row touch used to need", () => {
    const sqlite = open();
    initializeDatabaseSchema(sqlite);
    sqlite.exec(`CREATE INDEX idx_files_last_scanned_at ON files(last_scanned_at)`);

    initializeDatabaseSchema(sqlite);

    expect(
      sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_files_last_scanned_at'",
        )
        .get(),
    ).toBeUndefined();
  });

  it("replaces the origin-only tag index with the origin/file composite", () => {
    const sqlite = open();
    initializeDatabaseSchema(sqlite);

    const indexes = sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'file_tags'",
      )
      .all() as Array<{ name: string }>;
    const names = indexes.map((index) => index.name);

    expect(names).toContain("idx_file_tags_origin_file");
    expect(names).not.toContain("idx_file_tags_origin");
  });

  it("keeps an unchanged filename out of the FTS index but rewrites a rename", () => {
    const sqlite = open();
    initializeDatabaseSchema(sqlite);
    const upsert = sqlite.prepare(
      `INSERT INTO files (id, path, filename) VALUES (?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET filename = excluded.filename`,
    );
    // total_changes counts the trigger's shadow-table writes too, so a
    // same-filename upsert that fires the trigram delete+insert is visible.
    const totalChanges = () =>
      (sqlite.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
    const search = (query: string) =>
      sqlite
        .prepare("SELECT filename FROM files_fts WHERE files_fts MATCH ?")
        .all(query) as Array<{ filename: string }>;

    upsert.run("file-a", "/library/kick.wav", "kick.wav");

    let before = totalChanges();
    upsert.run("file-b", "/library/kick.wav", "kick.wav");
    expect(
      totalChanges() - before,
      "an unchanged filename must not rewrite the trigram postings",
    ).toBe(1);

    before = totalChanges();
    upsert.run("file-b", "/library/kick.wav", "snare.wav");
    expect(totalChanges() - before).toBeGreaterThan(1);
    expect(search("snare")).toEqual([{ filename: "snare.wav" }]);
    expect(search("kick")).toEqual([]);
  });

  it("copies a file database before a pending migration runs", () => {
    const { dir, sqlite } = openFileDatabase();
    // A database as an older build left it: current tables, ledger at 2.
    initializeDatabaseSchema(sqlite);
    sqlite.exec(`
      DELETE FROM schema_migrations;
      INSERT INTO schema_migrations (version) VALUES (2);
      INSERT INTO files (id, path, filename) VALUES ('file-a', '/library/a.wav', 'a.wav');
    `);

    initializeDatabaseSchema(sqlite);

    const backups = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith("foleyard.sqlite.bak-"));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/\.bak-\d{8}T\d{6}Z-v2$/);

    const copy = new Database(path.join(dir, backups[0]));
    try {
      expect(copy.prepare("SELECT id FROM files").all()).toEqual([
        { id: "file-a" },
      ]);
      expect(
        copy
          .prepare("SELECT MAX(version) AS version FROM schema_migrations")
          .get(),
      ).toEqual({ version: 2 });
    } finally {
      copy.close();
    }

    expect(getDatabaseVersionInfo(sqlite).appliedVersion).toBe(5);
  });

  it("writes no copy for a new database or a current schema", () => {
    const fresh = openFileDatabase();
    initializeDatabaseSchema(fresh.sqlite);
    initializeDatabaseSchema(fresh.sqlite);
    expect(
      fs.readdirSync(fresh.dir).filter((name) => name.includes(".bak-")),
    ).toEqual([]);
  });

  it("backs up and upgrades through the real connection", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-migration-"));
    directories.push(dir);
    const dbPath = path.join(dir, "foleyard.sqlite");

    const older = new Database(dbPath);
    try {
      initializeDatabaseSchema(older);
      older.exec(`
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version) VALUES (2);
        INSERT INTO files (id, path, filename) VALUES ('file-a', '/library/a.wav', 'a.wav');
      `);
    } finally {
      older.close();
    }

    const connection = createDatabaseConnection(dbPath);
    try {
      expect(getDatabaseVersionInfo(connection.sqlite).appliedVersion).toBe(5);
    } finally {
      connection.sqlite.close();
    }

    const backups = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith("foleyard.sqlite.bak-"));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/\.bak-\d{8}T\d{6}Z-v2$/);
  });

  it("refuses a database written by a newer build, without migrating it", () => {
    const sqlite = open();
    sqlite.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      INSERT INTO schema_migrations (version) VALUES (6);
    `);

    expect(() => initializeDatabaseSchema(sqlite)).toThrow(
      DatabaseSchemaTooNewError,
    );
    expect(() => initializeDatabaseSchema(sqlite)).toThrow(
      /schema version 6 is newer than this build supports \(5\)/,
    );

    // Nothing was created and the ledger still says 6.
    expect(
      sqlite
        .prepare("SELECT name FROM sqlite_master WHERE name = 'file_regions'")
        .get(),
    ).toBeUndefined();
    expect(getDatabaseVersionInfo(sqlite).appliedVersion).toBe(6);
  });
});
