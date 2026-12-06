import { v4 as uuid } from "uuid";
import type { AudioFileTouchEntry, ScanFileRecord } from "@yard-core";
import { bumpLibraryRevision } from "@/lib/database/library-revision";
import { chunkArray, SQLITE_MAX_VARIABLES } from "../sql-parameters";
import type { FileRepositoryContext } from "./context";

export function batchTouchFiles(context: FileRepositoryContext, entries: AudioFileTouchEntry[], now: string): void {
    if (entries.length === 0) return;
    const stmt = context.sqlite.prepare(
      "UPDATE files SET removed_at = NULL, last_scanned_at = ?, library_root = COALESCE(?, library_root), updated_at = ? WHERE path = ?",
    );
    const txn = context.sqlite.transaction((batchEntries: AudioFileTouchEntry[]) => {
      for (const entry of batchEntries) {
        stmt.run(now, entry.libraryRoot ?? null, now, entry.path);
      }
    });

    txn(entries);
  }

/**
 * Timestamp-only touch for rows already known to be active with unchanged
 * ownership (the scanner's unchanged branch, where removed_at is already
 * NULL and library_root is unchanged). Touching fewer columns keeps the
 * partial browse indexes out of the write path where possible.
 */
export function batchTouchActiveFiles(context: FileRepositoryContext, paths: string[], now: string): void {
    if (paths.length === 0) return;
    const stmt = context.sqlite.prepare(
      "UPDATE files SET last_scanned_at = ?, updated_at = ? WHERE path = ?",
    );
    const txn = context.sqlite.transaction((batchPaths: string[]) => {
      for (const filePath of batchPaths) {
        stmt.run(now, now, filePath);
      }
    });

    txn(paths);
  }

export function batchUpsertFiles(context: FileRepositoryContext, records: ScanFileRecord[], now: string): void {
    if (records.length === 0) return;

    const stmt = context.sqlite.prepare(
      `INSERT INTO files (id, path, filename, library_root, directory, format, codec, duration, sample_rate, bit_depth, channels, file_size, mtime_ms, removed_at, last_scanned_at, updated_at, metadata_outcome_size, metadata_outcome_mtime_ms, metadata_outcome_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         filename=excluded.filename, library_root=excluded.library_root, directory=excluded.directory, format=excluded.format, codec=excluded.codec,
         duration=excluded.duration, sample_rate=excluded.sample_rate, bit_depth=excluded.bit_depth,
         channels=excluded.channels, file_size=excluded.file_size, mtime_ms=excluded.mtime_ms,
         removed_at=excluded.removed_at, last_scanned_at=excluded.last_scanned_at, updated_at=excluded.updated_at,
         metadata_outcome_size=excluded.metadata_outcome_size,
         metadata_outcome_mtime_ms=excluded.metadata_outcome_mtime_ms,
         metadata_outcome_version=excluded.metadata_outcome_version`,
    );
    const txn = context.sqlite.transaction((batchRecords: ScanFileRecord[]) => {
      for (const record of batchRecords) {
        stmt.run(
          record.id ?? uuid(),
          record.path,
          record.filename,
          record.libraryRoot ?? null,
          record.directory,
          record.format,
          record.codec,
          record.duration,
          record.sampleRate,
          record.bitDepth,
          record.channels,
          record.fileSize,
          record.mtimeMs,
          record.removedAt,
          record.lastScannedAt,
          now,
          record.metadataOutcome?.size ?? null,
          record.metadataOutcome?.mtimeMs ?? null,
          record.metadataOutcome?.version ?? null,
        );
      }
    });

    txn(records);
    bumpLibraryRevision();
  }

export function batchUpdateFileMetadata(context: FileRepositoryContext, records: Array<
      Pick<
        ScanFileRecord,
        | "path"
        | "codec"
        | "duration"
        | "sampleRate"
        | "bitDepth"
        | "channels"
        | "fileSize"
        | "metadataOutcome"
      >
    >, now: string): void {
    if (records.length === 0) return;

    // Only the extractor refresh sweep reaches this path. The WHERE clause is
    // null-safe (`IS NOT`) and skips rows whose values are already right, so a
    // repair sweep does not churn the browse and duration indexes for files
    // the new extractor reads identically.
    const stmt = context.sqlite.prepare(
      `UPDATE files
       SET codec = ?,
           duration = ?,
           sample_rate = ?,
           bit_depth = ?,
           channels = ?,
           file_size = ?,
           metadata_outcome_size = ?,
           metadata_outcome_mtime_ms = ?,
           metadata_outcome_version = ?,
           updated_at = ?
       WHERE path = ?
         AND (codec IS NOT ? OR duration IS NOT ? OR sample_rate IS NOT ? OR bit_depth IS NOT ?
              OR channels IS NOT ? OR file_size IS NOT ?
              OR metadata_outcome_size IS NOT ? OR metadata_outcome_mtime_ms IS NOT ?
              OR metadata_outcome_version IS NOT ?)`,
    );
    const txn = context.sqlite.transaction((batchRecords: typeof records) => {
      for (const record of batchRecords) {
        const outcomeSize = record.metadataOutcome?.size ?? null;
        const outcomeMtime = record.metadataOutcome?.mtimeMs ?? null;
        const outcomeVersion = record.metadataOutcome?.version ?? null;
        stmt.run(
          record.codec,
          record.duration,
          record.sampleRate,
          record.bitDepth,
          record.channels,
          record.fileSize,
          outcomeSize,
          outcomeMtime,
          outcomeVersion,
          now,
          record.path,
          record.codec,
          record.duration,
          record.sampleRate,
          record.bitDepth,
          record.channels,
          record.fileSize,
          outcomeSize,
          outcomeMtime,
          outcomeVersion,
        );
      }
    });

    txn(records);
  }

export function batchMarkRemoved(context: FileRepositoryContext, paths: string[], removedAt: string, now: string): void {
    if (paths.length === 0) return;

    const stmt = context.sqlite.prepare(
      "UPDATE files SET removed_at = ?, updated_at = ? WHERE path = ? AND removed_at IS NULL",
    );
    const txn = context.sqlite.transaction((batchPaths: string[]) => {
      for (const filePath of batchPaths) {
        stmt.run(removedAt, now, filePath);
      }
    });

    txn(paths);
    bumpLibraryRevision();
  }

const REMOVED_FILE_COLUMNS = `id, filename, library_root as libraryRoot, file_size as fileSize,
        duration, codec, sample_rate as sampleRate, bit_depth as bitDepth,
        channels, is_favorite as isFavorite`;

type RemovedFileRow = {
  id: string;
  filename: string;
  libraryRoot: string | null;
  fileSize: number | null;
  duration: number | null;
  codec: string | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  isFavorite: number | boolean | null;
};

/**
 * Relink a removed row's organization data to the single active row that now
 * carries the same identity.
 *
 * `removedPaths` bounds the work to the rows this scan just removed: without it
 * every removed row the library ever held is re-checked, once per scan, and
 * that set only grows. A caller that omits it (direct repository use) keeps the
 * previous full sweep, so which moves are relinked is unchanged for a scan that
 * passes its removal set.
 */
export function reconcileMovedFiles(context: FileRepositoryContext, removedPaths?: string[]): number {
    const removedFiles: RemovedFileRow[] = [];

    if (removedPaths) {
      if (removedPaths.length === 0) return 0;
      const chunkSize = Math.max(1, SQLITE_MAX_VARIABLES - 1);
      for (const chunk of chunkArray(removedPaths, chunkSize)) {
        const placeholders = chunk.map(() => "?").join(", ");
        removedFiles.push(
          ...(context.sqlite
            .prepare(
              `SELECT ${REMOVED_FILE_COLUMNS}
               FROM files
               WHERE removed_at IS NOT NULL AND path IN (${placeholders})`,
            )
            .all(...chunk) as RemovedFileRow[]),
        );
      }
    } else {
      removedFiles.push(
        ...(context.sqlite
          .prepare(`SELECT ${REMOVED_FILE_COLUMNS} FROM files WHERE removed_at IS NOT NULL`)
          .all() as RemovedFileRow[]),
      );
    }

    if (removedFiles.length === 0) return 0;

    const findActiveMatch = context.sqlite.prepare(
      `SELECT id
       FROM files
       WHERE removed_at IS NULL
         AND filename = ?
         AND COALESCE(library_root, '') = COALESCE(?, '')
         AND COALESCE(file_size, -1) = COALESCE(?, -1)
         AND ABS(COALESCE(duration, -1) - COALESCE(?, -1)) < 0.01
         AND COALESCE(codec, '') = COALESCE(?, '')
         AND COALESCE(sample_rate, -1) = COALESCE(?, -1)
         AND COALESCE(bit_depth, -1) = COALESCE(?, -1)
         AND COALESCE(channels, -1) = COALESCE(?, -1)`,
    );
    const copyCollections = context.sqlite.prepare(
      `INSERT OR IGNORE INTO file_collections (file_id, collection_id)
       SELECT ?, collection_id FROM file_collections WHERE file_id = ?`,
    );
    const copyTags = context.sqlite.prepare(
      `INSERT OR IGNORE INTO file_tags (file_id, tag_id, origin, confidence)
       SELECT ?, tag_id, origin, confidence FROM file_tags WHERE file_id = ?`,
    );
    const copyEmbeddings = context.sqlite.prepare(
      `INSERT OR IGNORE INTO file_embeddings (file_id, model, dim, vec)
       SELECT ?, model, dim, vec FROM file_embeddings WHERE file_id = ?`,
    );
    const preserveFavorite = context.sqlite.prepare("UPDATE files SET is_favorite = 1 WHERE id = ?");
    const deleteOldCollections = context.sqlite.prepare("DELETE FROM file_collections WHERE file_id = ?");
    const deleteOldTags = context.sqlite.prepare("DELETE FROM file_tags WHERE file_id = ?");
    const deleteOldEmbeddings = context.sqlite.prepare("DELETE FROM file_embeddings WHERE file_id = ?");
    const deleteOldFile = context.sqlite.prepare("DELETE FROM files WHERE id = ?");

    const reconcile = context.sqlite.transaction(() => {
      let relinked = 0;

      for (const removedFile of removedFiles) {
        const matches = findActiveMatch.all(
          removedFile.filename,
          removedFile.libraryRoot,
          removedFile.fileSize,
          removedFile.duration,
          removedFile.codec,
          removedFile.sampleRate,
          removedFile.bitDepth,
          removedFile.channels,
        ) as Array<{ id: string }>;

        if (matches.length !== 1) {
          continue;
        }

        const activeFileId = matches[0].id;
        copyCollections.run(activeFileId, removedFile.id);
        copyTags.run(activeFileId, removedFile.id);
        copyEmbeddings.run(activeFileId, removedFile.id);

        if (Boolean(removedFile.isFavorite)) {
          preserveFavorite.run(activeFileId);
        }

        deleteOldCollections.run(removedFile.id);
        deleteOldTags.run(removedFile.id);
        deleteOldEmbeddings.run(removedFile.id);
        deleteOldFile.run(removedFile.id);
        relinked += 1;
      }

      return relinked;
    });

    const relinked = reconcile();
    bumpLibraryRevision();
    return relinked;
  }
