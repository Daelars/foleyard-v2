import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";

import type { SettingsRepository } from "@yard-core";
import type { LibraryStats } from "@yard-core";

import { sqlite as defaultSqlite } from "./connection";
import * as schema from "@/lib/schema";

import type Database from "better-sqlite3";

function getExtensionSettingKey(extensionId: string) {
  return `extension:${extensionId}:enabled`;
}

export class SqliteSettingsRepository implements SettingsRepository {
  private sqlite: Database;
  private db: ReturnType<typeof drizzle<typeof schema>>;

  constructor(sqlite: Database) {
    this.sqlite = sqlite;
    this.db = drizzle(sqlite, { schema });
  }

  getLibraryRoot(): string | null {
    return this.getLibraryRoots()[0] ?? null;
  }

  getLibraryRoots(): string[] {
    const rootsRow = this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, "libraryRoots"))
      .get();

    if (rootsRow?.value) {
      try {
        const parsed = JSON.parse(rootsRow.value);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (value): value is string => typeof value === "string" && value.length > 0,
          );
        }
      } catch {}
    }

    const row = this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, "libraryRoot"))
      .get();

    return row?.value ? [row.value] : [];
  }

  setLibraryRoot(libraryRoot: string): void {
    this.setLibraryRoots([libraryRoot]);
  }

  setLibraryRoots(libraryRoots: string[]): void {
    const roots = Array.from(new Set(libraryRoots.filter(Boolean)));
    const now = new Date().toISOString();
    const legacyValue = roots[0] ?? null;
    const rootsValue = JSON.stringify(roots);

    // The legacy libraryRoot key and the current libraryRoots key store the
    // same fact twice; write both in one transaction so a failure between
    // them cannot desynchronise the two keys.
    const writeBoth = this.sqlite.transaction(() => {
      this.db.insert(schema.settings)
        .values({
          key: "libraryRoot",
          value: legacyValue,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: legacyValue, updatedAt: now },
        })
        .run();

      this.db.insert(schema.settings)
        .values({
          key: "libraryRoots",
          value: rootsValue,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: rootsValue, updatedAt: now },
        })
        .run();
    });

    writeBoth();
  }

  addLibraryRoot(libraryRoot: string): void {
    this.setLibraryRoots([...this.getLibraryRoots(), libraryRoot]);
  }

  removeLibraryRoot(libraryRoot: string): void {
    this.setLibraryRoots(this.getLibraryRoots().filter((root) => root !== libraryRoot));
  }

  getExtensionEnabled(extensionId: string): boolean {
    const row = this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, getExtensionSettingKey(extensionId)))
      .get();

    return row?.value === "true";
  }

  setExtensionEnabled(extensionId: string, enabled: boolean): void {
    const key = getExtensionSettingKey(extensionId);
    const value = enabled ? "true" : "false";

    this.db.insert(schema.settings)
      .values({
        key,
        value,
        updatedAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value, updatedAt: new Date().toISOString() },
      })
      .run();
  }

  getLibraryStats(): LibraryStats {
    // One pass over the table: `getScanStatus` calls this on every poll while a
    // scan runs, and two counts meant two scans.
    const row = this.sqlite
      .prepare(
        `SELECT
           SUM(CASE WHEN removed_at IS NULL THEN 1 ELSE 0 END) AS activeFiles,
           SUM(CASE WHEN removed_at IS NOT NULL THEN 1 ELSE 0 END) AS removedFiles
         FROM files`,
      )
      .get() as { activeFiles: number | null; removedFiles: number | null } | undefined;

    return {
      activeFiles: row?.activeFiles ?? 0,
      removedFiles: row?.removedFiles ?? 0,
    };
  }

  getOnboardingVersion(): number {
    const row = this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, "onboarding_version"))
      .get();

    const version = Number.parseInt(row?.value ?? "0", 10);
    return Number.isFinite(version) ? version : 0;
  }

  setOnboardingVersion(version: number): void {
    const now = new Date().toISOString();

    this.db.insert(schema.settings)
      .values({
        key: "onboarding_version",
        value: String(version),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: String(version), updatedAt: now },
      })
      .run();
  }

  /**
   * Extractor version that last wrote this index, 0 when it predates the
   * marker. The scanner re-reads every file once when it lags
   * `METADATA_EXTRACTION_VERSION`.
   */
  getMetadataExtractionVersion(): number {
    const row = this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, "metadata_extraction_version"))
      .get();

    const version = Number.parseInt(row?.value ?? "0", 10);
    return Number.isFinite(version) ? version : 0;
  }

  setMetadataExtractionVersion(version: number): void {
    const now = new Date().toISOString();

    this.db.insert(schema.settings)
      .values({
        key: "metadata_extraction_version",
        value: String(version),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: String(version), updatedAt: now },
      })
      .run();
  }
}

let _settingsRepo: SqliteSettingsRepository | null = null;
function getSettingsRepo(): SqliteSettingsRepository {
  if (!_settingsRepo) {
    _settingsRepo = new SqliteSettingsRepository(defaultSqlite as unknown as Database);
  }
  return _settingsRepo;
}

export const getLibraryRoot = () => getSettingsRepo().getLibraryRoot();
export const getLibraryRoots = () => getSettingsRepo().getLibraryRoots();
export const setLibraryRoot = (root: string) => getSettingsRepo().setLibraryRoot(root);
export const setLibraryRoots = (roots: string[]) => getSettingsRepo().setLibraryRoots(roots);
export const addLibraryRoot = (root: string) => getSettingsRepo().addLibraryRoot(root);
export const removeLibraryRoot = (root: string) => getSettingsRepo().removeLibraryRoot(root);
export const getExtensionEnabled = (extId: string) => getSettingsRepo().getExtensionEnabled(extId);
export const setExtensionEnabled = (extId: string, enabled: boolean) => getSettingsRepo().setExtensionEnabled(extId, enabled);
export const getLibraryStats = () => getSettingsRepo().getLibraryStats();
export const getOnboardingVersion = () => getSettingsRepo().getOnboardingVersion();
export const setOnboardingVersion = (version: number) => getSettingsRepo().setOnboardingVersion(version);
export const getMetadataExtractionVersion = () => getSettingsRepo().getMetadataExtractionVersion();
export const setMetadataExtractionVersion = (version: number) =>
  getSettingsRepo().setMetadataExtractionVersion(version);
