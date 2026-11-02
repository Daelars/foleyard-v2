import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";

import type { FileAnalysis } from "@yard-core";
import * as schema from "@/lib/schema";

import { sqlite as defaultSqlite } from "./connection";

import type Database from "better-sqlite3";

/**
 * SQLite cache for measured levels (Dossier). One row per Audio file. The
 * row carries the source identity it was measured from, so a changed file
 * or a bumped analyzer version is a cache miss rather than a stale readout.
 * Deleting the file row cascades this cache away.
 */
export type StoredFileAnalysis = FileAnalysis & {
  sourceSize: number;
  sourceMtimeMs: number;
};

export function isStoredAnalysisFresh(
  stored: StoredFileAnalysis | null,
  identity: { sourceSize: number; sourceMtimeMs: number; analyzerVersion: number },
): stored is StoredFileAnalysis {
  return (
    stored !== null &&
    stored.sourceSize === identity.sourceSize &&
    stored.sourceMtimeMs === identity.sourceMtimeMs &&
    stored.analyzerVersion === identity.analyzerVersion
  );
}

export class SqliteFileAnalysisRepository {
  private db: ReturnType<typeof drizzle<typeof schema>>;

  constructor(sqlite: Database) {
    this.db = drizzle(sqlite, { schema });
  }

  get(fileId: string): StoredFileAnalysis | null {
    const row = this.db
      .select()
      .from(schema.fileAnalysis)
      .where(eq(schema.fileAnalysis.fileId, fileId))
      .get();
    return row ? toStored(row) : null;
  }

  upsert(record: StoredFileAnalysis): void {
    this.db
      .insert(schema.fileAnalysis)
      .values({
        fileId: record.fileId,
        sourceSize: record.sourceSize,
        sourceMtimeMs: record.sourceMtimeMs,
        analyzerVersion: record.analyzerVersion,
        samplePeakDb: record.samplePeakDb,
        truePeakDb: record.truePeakDb,
        integratedLufs: record.integratedLufs,
        durationSeconds: record.durationSeconds,
        analyzedAt: record.analyzedAt,
      })
      .onConflictDoUpdate({
        target: schema.fileAnalysis.fileId,
        set: {
          sourceSize: record.sourceSize,
          sourceMtimeMs: record.sourceMtimeMs,
          analyzerVersion: record.analyzerVersion,
          samplePeakDb: record.samplePeakDb,
          truePeakDb: record.truePeakDb,
          integratedLufs: record.integratedLufs,
          durationSeconds: record.durationSeconds,
          analyzedAt: record.analyzedAt,
        },
      })
      .run();
  }

  delete(fileId: string): void {
    this.db
      .delete(schema.fileAnalysis)
      .where(eq(schema.fileAnalysis.fileId, fileId))
      .run();
  }
}

function toStored(
  row: typeof schema.fileAnalysis.$inferSelect,
): StoredFileAnalysis {
  return {
    fileId: row.fileId,
    sourceSize: row.sourceSize,
    sourceMtimeMs: row.sourceMtimeMs,
    analyzerVersion: row.analyzerVersion,
    samplePeakDb: row.samplePeakDb,
    truePeakDb: row.truePeakDb,
    integratedLufs: row.integratedLufs,
    durationSeconds: row.durationSeconds,
    analyzedAt: row.analyzedAt,
  };
}

let _analysisRepo: SqliteFileAnalysisRepository | null = null;

function getAnalysisRepo(): SqliteFileAnalysisRepository {
  if (!_analysisRepo) {
    _analysisRepo = new SqliteFileAnalysisRepository(
      defaultSqlite as unknown as Database,
    );
  }
  return _analysisRepo;
}

export const getFileAnalysisRecord = (fileId: string) =>
  getAnalysisRepo().get(fileId);
export const upsertFileAnalysisRecord = (record: StoredFileAnalysis) =>
  getAnalysisRepo().upsert(record);
export const deleteFileAnalysisRecord = (fileId: string) =>
  getAnalysisRepo().delete(fileId);
