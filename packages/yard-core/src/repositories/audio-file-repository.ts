import type { AudioFile, IndexedAudioFile } from "../domain/audio-file";
import type { FileSearchQuery } from "../domain/search";
import type { ScanExistingFileRow, ScanFileRecord } from "../services/library/scan-types";

export interface AudioFileTouchEntry {
  path: string;
  lastScannedAt: string;
  libraryRoot?: string | null;
}

export interface AudioFileRepository {
  getFiles(query?: FileSearchQuery): AudioFile[];
  getFileCount(query?: FileSearchQuery): number;
  getAllFilesIncludingRemoved(): IndexedAudioFile[];
  /**
   * Narrow projection for scan cleanup (removal reconciliation only needs
   * path, library root and removed state); cheaper than materializing full
   * records for every scan.
   */
  getScanCleanupRows(): Array<{ path: string; libraryRoot: string | null; removedAt: string | null }>;
  getFileById(id: string): IndexedAudioFile | null;
  getFileByPath(filePath: string): IndexedAudioFile | null;
  getFilesByPaths(paths: string[]): IndexedAudioFile[];
  /**
   * Narrow projection reconcile consults before deciding a discovered file is
   * unchanged: identity columns plus the recorded metadata outcome, without
   * the full-record mapping. Callers chunk large path lists themselves.
   */
  getScanExistingRows(paths: string[]): ScanExistingFileRow[];
  upsertFile(record: ScanFileRecord): void;
  batchTouchFiles(entries: AudioFileTouchEntry[], now: string): void;
  /**
   * Timestamp-only touch for rows already known to be active: updates
   * last_scanned_at and updated_at without rewriting removed_at or
   * library_root, and so stays out of the browse indexes. The scan no longer
   * calls it — unchanged rows are not rewritten at all — but restore and
   * ownership flows keep the narrower write.
   */
  batchTouchActiveFiles(paths: string[], now: string): void;
  batchUpsertFiles(records: ScanFileRecord[], now: string): void;
  batchUpdateFileMetadata(
    records: Array<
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
    >,
    now: string,
  ): void;
  batchMarkRemoved(paths: string[], removedAt: string, now: string): void;
  /**
   * Relink organization data for a removed row whose identity now matches a
   * single active row. Pass the paths this scan removed to keep the work
   * bounded to them; omitting the argument keeps the full removed-row sweep.
   */
  reconcileMovedFiles(removedPaths?: string[]): number;
  /**
   * Refresh SQLite query statistics after a substantial import/migration. With
   * change counts the scan decides between `ANALYZE` and `PRAGMA optimize`;
   * without them it always runs `ANALYZE`.
   */
  analyzeStatistics(options?: { changedRows?: number; totalRows?: number }): void;
  toggleFavorite(id: string): boolean;
}
