import fs from "node:fs";
import path from "node:path";

import type Database from "better-sqlite3";

/**
 * Pre-migration database backups.
 *
 * A release can add tables, columns and indexes; the migration is additive,
 * but additive DDL against a schema written by another build is still the one
 * moment where a bug can make an existing library unreadable by the build the
 * user came from. So a file-backed database is copied before any migration
 * statement runs, and the migration is refused if the copy cannot be written.
 *
 * `VACUUM INTO` is the copy: it produces a consistent, self-contained
 * database even while the source is in WAL mode with committed frames still
 * in the log (a plain file copy would miss them). Backups sit next to the
 * database as `<database>.bak-<version>-<timestamp>`, and the newest
 * `RETAINED_MIGRATION_BACKUPS` are kept per database file.
 */

export const RETAINED_MIGRATION_BACKUPS = 3;

export type MigrationBackup = {
  /** Absolute path of the copy that was written. */
  path: string;
  /** Schema version the copy was taken at; `null` for a pre-ledger database. */
  fromVersion: number | null;
  /** Schema version the migration is about to apply. */
  toVersion: number;
};

export class DatabaseBackupError extends Error {
  readonly databasePath: string;
  readonly backupPath: string;
  readonly toVersion: number;

  constructor(
    databasePath: string,
    backupPath: string,
    toVersion: number,
    cause: unknown,
  ) {
    super(
      `Could not back up ${databasePath} to ${backupPath} before migrating it to ` +
        `schema version ${toVersion}. The migration was not run and the database ` +
        `was left untouched. ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
    );
    this.name = "DatabaseBackupError";
    this.databasePath = databasePath;
    this.backupPath = backupPath;
    this.toVersion = toVersion;
  }
}

function hasApplicationTables(sqlite: Database.Database) {
  const tables = sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1",
    )
    .all() as Array<{ name: string }>;
  return tables.length > 0;
}

function isFileBackedPath(databasePath: string) {
  return (
    Boolean(databasePath) &&
    databasePath !== ":memory:" &&
    !databasePath.startsWith("file::memory:")
  );
}

/** `foleyard.sqlite.bak-20261102T101500Z-v2`; the stamp sorts chronologically. */
export function migrationBackupPath(
  databasePath: string,
  fromVersion: number | null,
  takenAt: Date,
) {
  const stamp = takenAt
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  const version = fromVersion === null ? "unversioned" : `v${fromVersion}`;
  return `${databasePath}.bak-${stamp}-${version}`;
}

/** Two migrations in the same second must not overwrite the first copy. */
function unusedBackupPath(candidate: string) {
  if (!fs.existsSync(candidate)) return candidate;
  for (let attempt = 2; attempt <= 100; attempt += 1) {
    const next = `${candidate}-${attempt}`;
    if (!fs.existsSync(next)) return next;
  }
  throw new Error(`Backup name is taken: ${candidate}`);
}

/** Keeps the newest backups for this database file, drops the rest. */
function pruneBackups(databasePath: string, keep: number) {
  const directory = path.dirname(databasePath);
  const prefix = `${path.basename(databasePath)}.bak-`;
  const backups = fs
    .readdirSync(directory)
    .filter((name) => name.startsWith(prefix))
    .sort()
    .reverse();

  for (const name of backups.slice(keep)) {
    try {
      fs.rmSync(path.join(directory, name), { force: true });
    } catch {
      // Pruning is housekeeping; a lock on one stale copy must not fail a
      // migration that already has its own backup.
    }
  }
}

/**
 * Copies the database before a pending migration runs.
 *
 * Returns `null` when there is nothing to protect: no pending migration (the
 * schema is current, or already newer and refused by the caller), an in-memory
 * database, or a file with no application tables yet.
 */
export function backupBeforeMigration(
  sqlite: Database.Database,
  fromVersion: number | null,
  toVersion: number,
  options: { takenAt?: Date; keep?: number } = {},
): MigrationBackup | null {
  if (fromVersion !== null && fromVersion >= toVersion) return null;

  const databasePath = sqlite.name;
  if (!isFileBackedPath(databasePath)) return null;
  if (!fs.existsSync(databasePath)) return null;
  if (!hasApplicationTables(sqlite)) return null;

  const candidate = migrationBackupPath(
    databasePath,
    fromVersion,
    options.takenAt ?? new Date(),
  );

  let backupPath = candidate;
  try {
    backupPath = unusedBackupPath(candidate);
    sqlite.exec(`VACUUM INTO '${backupPath.replaceAll("'", "''")}'`);
  } catch (error) {
    try {
      fs.rmSync(backupPath, { force: true });
    } catch {}
    throw new DatabaseBackupError(databasePath, candidate, toVersion, error);
  }

  pruneBackups(
    databasePath,
    Math.max(1, Math.trunc(options.keep ?? RETAINED_MIGRATION_BACKUPS)),
  );

  return { path: backupPath, fromVersion, toVersion };
}
