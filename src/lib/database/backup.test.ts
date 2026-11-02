import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import {
  backupBeforeMigration,
  DatabaseBackupError,
  migrationBackupPath,
  RETAINED_MIGRATION_BACKUPS,
} from "./backup";
import { createStatementCachingDatabase } from "./prepared-statements";

// Area: release readiness. A migration must never be the first write against a
// library that has no copy of it, and the copy must contain committed WAL rows
// that a plain file copy would miss.

describe("pre-migration database backup", () => {
  const databases: Database.Database[] = [];
  const directories: string[] = [];

  function scratchDatabase() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-backup-"));
    directories.push(dir);
    const dbPath = path.join(dir, "foleyard.sqlite");
    const sqlite = new Database(dbPath);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    databases.push(sqlite);
    return { dir, dbPath, sqlite };
  }

  function backupFiles(dir: string) {
    return fs
      .readdirSync(dir)
      .filter((name) => name.includes(".bak-"))
      .sort();
  }

  afterEach(() => {
    for (const sqlite of databases.splice(0)) sqlite.close();
    for (const dir of directories.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("copies the database, including rows still in the WAL, before migrating", () => {
    const { dir, sqlite } = scratchDatabase();
    sqlite.exec("CREATE TABLE files (id TEXT PRIMARY KEY)");
    sqlite.prepare("INSERT INTO files (id) VALUES ('wal-only')").run();

    const backup = backupBeforeMigration(sqlite, null, 3, {
      takenAt: new Date("2026-11-02T10:15:00.000Z"),
    });

    expect(backup).not.toBeNull();
    expect(path.basename(backup!.path)).toBe(
      "foleyard.sqlite.bak-20261102T101500Z-unversioned",
    );
    expect(backupFiles(dir)).toEqual([
      "foleyard.sqlite.bak-20261102T101500Z-unversioned",
    ]);

    const copy = new Database(backup!.path);
    try {
      expect(copy.prepare("SELECT id FROM files").all()).toEqual([
        { id: "wal-only" },
      ]);
    } finally {
      copy.close();
    }
  });

  it("does nothing when the schema is already current", () => {
    const { dir, sqlite } = scratchDatabase();
    sqlite.exec("CREATE TABLE files (id TEXT PRIMARY KEY)");

    expect(backupBeforeMigration(sqlite, 3, 3)).toBeNull();
    expect(backupBeforeMigration(sqlite, 4, 3)).toBeNull();
    expect(backupFiles(dir)).toEqual([]);
  });

  it("does nothing for an in-memory database or a database with no tables", () => {
    const memory = new Database(":memory:");
    try {
      memory.exec("CREATE TABLE files (id TEXT PRIMARY KEY)");
      expect(backupBeforeMigration(memory, null, 3)).toBeNull();
    } finally {
      memory.close();
    }

    const { dir, sqlite } = scratchDatabase();
    expect(backupBeforeMigration(sqlite, null, 3)).toBeNull();
    expect(backupFiles(dir)).toEqual([]);
  });

  it("keeps the newest copies and drops older ones", () => {
    const { dir, sqlite } = scratchDatabase();
    sqlite.exec("CREATE TABLE files (id TEXT PRIMARY KEY)");

    for (let minute = 0; minute <= RETAINED_MIGRATION_BACKUPS; minute += 1) {
      backupBeforeMigration(sqlite, 1, 2, {
        takenAt: new Date(`2026-11-02T10:1${minute}:00.000Z`),
      });
    }

    const kept = backupFiles(dir);
    expect(kept).toHaveLength(RETAINED_MIGRATION_BACKUPS);
    expect(kept).not.toContain("foleyard.sqlite.bak-20261102T101000Z-v1");
    expect(kept).toContain(
      `foleyard.sqlite.bak-20261102T101${RETAINED_MIGRATION_BACKUPS}00Z-v1`,
    );
  });

  it("refuses to continue when the copy cannot be written", () => {
    const { dir, dbPath } = scratchDatabase();
    const failing = {
      name: dbPath,
      prepare: () => ({ all: () => [{ name: "files" }] }),
      exec: () => {
        throw new Error("disk is full");
      },
    } as unknown as Database.Database;

    expect(() =>
      backupBeforeMigration(failing, 2, 3, {
        takenAt: new Date("2026-11-02T10:15:00.000Z"),
      }),
    ).toThrow(DatabaseBackupError);
    expect(backupFiles(dir)).toEqual([]);
  });

  it("works through the statement-caching connection wrapper", () => {
    const { dir, sqlite } = scratchDatabase();
    sqlite.exec("CREATE TABLE files (id TEXT PRIMARY KEY)");

    const backup = backupBeforeMigration(
      createStatementCachingDatabase(sqlite),
      1,
      2,
      { takenAt: new Date("2026-11-02T10:15:00.000Z") },
    );

    expect(backup?.path).toBeDefined();
    expect(backupFiles(dir)).toEqual([
      "foleyard.sqlite.bak-20261102T101500Z-v1",
    ]);
  });

  it("names the copy by the timestamp and source version", () => {
    expect(
      migrationBackupPath(
        "data/foleyard.sqlite",
        null,
        new Date("2026-11-02T10:15:00.000Z"),
      ),
    ).toBe("data/foleyard.sqlite.bak-20261102T101500Z-unversioned");
    expect(
      migrationBackupPath(
        "data/foleyard.sqlite",
        2,
        new Date("2026-11-02T10:15:00.000Z"),
      ),
    ).toBe("data/foleyard.sqlite.bak-20261102T101500Z-v2");
  });
});
