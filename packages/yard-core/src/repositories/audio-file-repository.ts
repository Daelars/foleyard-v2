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
   * Timestamp-only touch for rows already known to be active with
   * unchanged ownership: updates last_scanned_at and updated_at without
   * rewriting removed_at or library_root. Cheaper under the browse indexes
   * than the generic touch, which is kept for restore/ownership changes.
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
  reconcileMovedFiles(): number;
  /** Refresh SQLite query statistics after a substantial import/migration. */
  analyzeStatistics(): void;
  toggleFavorite(id: string): boolean;
}
