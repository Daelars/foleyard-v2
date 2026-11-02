import { randomUUID } from "node:crypto";

import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";

import type { FileRegion, FileRegionPatch } from "@yard-core";
import * as schema from "@/lib/schema";

import { sqlite as defaultSqlite } from "./connection";

import type Database from "better-sqlite3";

export const DEFAULT_REGION_LABEL = "Region";
export const MAX_REGION_LABEL_LENGTH = 120;
export const MAX_REGION_SECONDS = 24 * 60 * 60;

/** Normalize a user label; an absent or blank label becomes the default. */
export function normalizeRegionLabel(label: string | undefined): string {
  if (label === undefined) return DEFAULT_REGION_LABEL;
  const trimmed = label.trim();
  if (trimmed.length === 0) return DEFAULT_REGION_LABEL;
  if (trimmed.length > MAX_REGION_LABEL_LENGTH) {
    throw new RangeError(
      `Region label must be at most ${MAX_REGION_LABEL_LENGTH} characters`,
    );
  }
  return trimmed;
}

/** Validate an in/out range before it reaches SQLite's CHECK constraints. */
export function assertRegionRange(startSeconds: number, endSeconds: number): void {
  if (!Number.isFinite(startSeconds) || startSeconds < 0) {
    throw new RangeError("startSeconds must be a non-negative number");
  }
  if (!Number.isFinite(endSeconds) || endSeconds <= startSeconds) {
    throw new RangeError("endSeconds must be greater than startSeconds");
  }
  if (endSeconds > MAX_REGION_SECONDS) {
    throw new RangeError(`endSeconds must be at most ${MAX_REGION_SECONDS}`);
  }
}

/**
 * Saved waveform regions (Dossier). Regions belong to one indexed Audio
 * file and delete with it; ordering is stable by start time so a saved
 * region keeps its slot on the waveform.
 */
export class SqliteFileRegionRepository {
  private db: ReturnType<typeof drizzle<typeof schema>>;

  constructor(sqlite: Database) {
    this.db = drizzle(sqlite, { schema });
  }

  list(fileId: string): FileRegion[] {
    return this.db
      .select()
      .from(schema.fileRegions)
      .where(eq(schema.fileRegions.fileId, fileId))
      .orderBy(
        asc(schema.fileRegions.startSeconds),
        asc(schema.fileRegions.createdAt),
      )
      .all()
      .map(toRegion);
  }

  get(id: string): FileRegion | null {
    const row = this.db
      .select()
      .from(schema.fileRegions)
      .where(eq(schema.fileRegions.id, id))
      .get();
    return row ? toRegion(row) : null;
  }

  create(
    fileId: string,
    input: { label?: string; startSeconds: number; endSeconds: number },
  ): FileRegion {
    const label = normalizeRegionLabel(input.label);
    assertRegionRange(input.startSeconds, input.endSeconds);
    const now = new Date().toISOString();
    const id = `rgn_${randomUUID()}`;
    this.db
      .insert(schema.fileRegions)
      .values({
        id,
        fileId,
        label,
        startSeconds: input.startSeconds,
        endSeconds: input.endSeconds,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.get(id)!;
  }

  update(id: string, patch: FileRegionPatch): FileRegion | null {
    const existing = this.get(id);
    if (!existing) return null;
    const label =
      patch.label === undefined ? existing.label : normalizeRegionLabel(patch.label);
    const startSeconds = patch.startSeconds ?? existing.startSeconds;
    const endSeconds = patch.endSeconds ?? existing.endSeconds;
    assertRegionRange(startSeconds, endSeconds);
    this.db
      .update(schema.fileRegions)
      .set({
        label,
        startSeconds,
        endSeconds,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(schema.fileRegions.id, id))
      .run();
    return this.get(id);
  }

  delete(id: string): boolean {
    const result = this.db
      .delete(schema.fileRegions)
      .where(eq(schema.fileRegions.id, id))
      .run();
    return result.changes > 0;
  }
}

function toRegion(row: typeof schema.fileRegions.$inferSelect): FileRegion {
  return {
    id: row.id,
    fileId: row.fileId,
    label: row.label,
    startSeconds: row.startSeconds,
    endSeconds: row.endSeconds,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

let _regionRepo: SqliteFileRegionRepository | null = null;

function getRegionRepo(): SqliteFileRegionRepository {
  if (!_regionRepo) {
    _regionRepo = new SqliteFileRegionRepository(
      defaultSqlite as unknown as Database,
    );
  }
  return _regionRepo;
}

export const listFileRegions = (fileId: string) => getRegionRepo().list(fileId);
export const getFileRegion = (id: string) => getRegionRepo().get(id);
export const createFileRegion = (
  fileId: string,
  input: { label?: string; startSeconds: number; endSeconds: number },
) => getRegionRepo().create(fileId, input);
export const updateFileRegion = (id: string, patch: FileRegionPatch) =>
  getRegionRepo().update(id, patch);
export const deleteFileRegion = (id: string) => getRegionRepo().delete(id);
