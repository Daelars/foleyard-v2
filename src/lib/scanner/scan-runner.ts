import { createScanStatus, resetScanStatus, finishScanStatus } from "./progress";
import { discoverRoots } from "./discovery";
import { validateLibraryRoot } from "./validation";
import { markRemovedFiles } from "./reconcile";
import path from "path";

import type {
  AudioFileRepository,
  PathValidation,
  ScanStatus,
  ScannerService,
  SettingsRepository,
} from "@yard-core";

import type { FileSystemSeam, MetadataSeam, MetadataUpdateRecord, PendingFileRow, ScanCleanupRow } from "./types";
export type { FileSystemSeam, MetadataSeam } from "./types";
import { createMetadataQueue } from "./metadata-queue";
import type { NativeDiscoverController } from "./native-discover-contract";
import { createNativeDiscoverController } from "./native-discover";
import { METADATA_EXTRACTION_VERSION } from "@/lib/metadata";
import type { MetadataOutcomeIdentity, ScanFileRecord } from "@yard-core";

const METADATA_CONCURRENCY = 16;
const METADATA_WRITE_BATCH_SIZE = 250;

/**
 * The row a deferred file write persists: the stat identity reconcile measured
 * plus whatever extraction produced (null when it failed or found nothing).
 * An attempt that yields no duration records the identity it ran against so
 * the next scan leaves the settled row alone.
 */
function toScanFileRecord(
  row: PendingFileRow,
  metadata: Pick<MetadataUpdateRecord, "codec" | "duration" | "sampleRate" | "bitDepth" | "channels"> | null,
  outcome: MetadataOutcomeIdentity | null,
): ScanFileRecord {
  return {
    id: row.id,
    path: row.path,
    filename: row.filename,
    libraryRoot: row.libraryRoot,
    directory: row.directory,
    format: row.format,
    codec: metadata?.codec ?? null,
    duration: metadata?.duration ?? null,
    sampleRate: metadata?.sampleRate ?? null,
    bitDepth: metadata?.bitDepth ?? null,
    channels: metadata?.channels ?? null,
    // The stat size is authoritative: a lying extractor must not make the row
    // look changed on every scan.
    fileSize: row.fileSize,
    mtimeMs: row.mtimeMs,
    removedAt: null,
    lastScannedAt: row.lastScannedAt,
    metadataOutcome: metadata?.duration == null ? outcome : null,
  };
}

export class ScanRunner implements ScannerService {
  private fileRepo: AudioFileRepository;
  private settingsRepo: SettingsRepository;
  private getLibraryRoots: () => string[];
  private fs: FileSystemSeam;
  private metadataExtractor: MetadataSeam;
  private nativeDiscover: NativeDiscoverController;
  private shouldRefreshAllMetadata?: () => boolean;
  private onMetadataRefreshed?: () => void;
  private onProgress?: (status: ScanStatus) => void;
  private onComplete?: (completion: { startedAt: string; fileIds: string[] }) => void;

  private status = createScanStatus();
  /** Read once per run from `shouldRefreshAllMetadata` in `startScan`. */
  private refreshAllMetadata = false;
  /** Deferred row writes for this run, keyed by path (see `ScanPhaseContext`). */
  private pendingRows = new Map<string, PendingFileRow>();

  private activeScan: Promise<void> | null = null;

  constructor(deps: {
    fileRepo: AudioFileRepository;
    settingsRepo: SettingsRepository;
    getLibraryRoots: () => string[];
    fs: FileSystemSeam;
    metadataExtractor: MetadataSeam;
    /** Optional test seam; defaults to the process-wide environment flag. */
    nativeDiscover?: NativeDiscoverController;
    /**
     * True while the index was written by an older metadata extractor; the
     * run then re-reads every file's metadata once (see
     * `METADATA_EXTRACTION_VERSION` in `src/lib/metadata.ts`).
     */
    shouldRefreshAllMetadata?: () => boolean;
    /** Fires after a run that refreshed every file's metadata succeeded. */
    onMetadataRefreshed?: () => void;
    onProgress?: (status: ScanStatus) => void;
    /**
     * Fires once per finished run, success or failure, with the files the
     * run actually added or updated. Arrivals that landed before a failure
     * are real, and deterministic tagging is idempotent, so there is
     * nothing to gain by skipping failed runs.
     */
    onComplete?: (completion: { startedAt: string; fileIds: string[] }) => void;
  }) {
    this.fileRepo = deps.fileRepo;
    this.settingsRepo = deps.settingsRepo;
    this.getLibraryRoots = deps.getLibraryRoots;
    this.fs = deps.fs;
    this.metadataExtractor = deps.metadataExtractor;
    this.nativeDiscover = deps.nativeDiscover ?? createNativeDiscoverController();
    this.shouldRefreshAllMetadata = deps.shouldRefreshAllMetadata;
    this.onMetadataRefreshed = deps.onMetadataRefreshed;
    this.onProgress = deps.onProgress;
    this.onComplete = deps.onComplete;
  }

  getStatus(): ScanStatus {
    return { ...this.status };
  }

  async validateLibraryRoot(inputPath: string): Promise<PathValidation> {
    return validateLibraryRoot(inputPath, this.fs);
  }

  saveLibraryRoot(libraryRoot: string): void {
    this.settingsRepo.setLibraryRoot(libraryRoot);
  }

  startScan(): { started: boolean; reason?: string; status: ScanStatus } {
    if (this.status.running) {
      return {
        started: false,
        reason: "already-running",
        status: this.getStatus(),
      };
    }

    const libraryRoots = this.getLibraryRoots();
    if (libraryRoots.length === 0) {
      return {
        started: false,
        reason: "missing-root",
        status: this.getStatus(),
      };
    }

    this.resetScanStatus(libraryRoots.join(path.delimiter));
    this.refreshAllMetadata = this.shouldRefreshAllMetadata?.() ?? false;

    this.activeScan = this.runScan(libraryRoots);
    void this.activeScan.finally(() => {
      this.activeScan = null;
    });

    return { started: true, status: this.getStatus() };
  }

  private phaseContext() {
    return { fileRepo: this.fileRepo, fs: this.fs, status: this.status, nativeDiscover: this.nativeDiscover, refreshAllMetadata: this.refreshAllMetadata, metadataExtractionVersion: METADATA_EXTRACTION_VERSION, pendingRows: this.pendingRows, emitProgress: () => this.emitProgress(), incrementScanErrors: (count = 1) => this.incrementScanErrors(count) };
  }

  private emitProgress() {
    this.onProgress?.({ ...this.status });
  }

  private resetScanStatus(libraryRoot: string) { resetScanStatus(this.status, libraryRoot); this.emitProgress(); }

  private incrementScanErrors(count = 1) {
    this.status.errors += count;
    this.status.failed = this.status.errors;
  }

  private flushMetadataUpdates(metadataUpdates: MetadataUpdateRecord[]) {
    if (metadataUpdates.length === 0) {
      return;
    }

    const batch = metadataUpdates.slice();
    this.fileRepo.batchUpdateFileMetadata(batch, new Date().toISOString());
    metadataUpdates.splice(0, batch.length);
  }

  /**
   * Persist deferred row writes in one transaction. A row is written exactly
   * once: extraction has already finished, so the index never holds a file with
   * blanked metadata while a second update waits behind it.
   */
  private flushFileWrites(fileWrites: ScanFileRecord[], lastScannedAt: string) {
    if (fileWrites.length === 0) {
      return;
    }

    const batch = fileWrites.slice();
    this.fileRepo.batchUpsertFiles(batch, lastScannedAt);
    fileWrites.splice(0, batch.length);
  }

  private markRemovedFiles(allExistingFiles: ScanCleanupRow[], seenPaths: Set<string>, now: string) { return markRemovedFiles(this.phaseContext(), allExistingFiles, seenPaths, now); }

  private async runScan(libraryRoots: string[]) {
    let metadataQueue: ReturnType<typeof createMetadataQueue> | null = null;
    const metadataUpdates: MetadataUpdateRecord[] = [];
    const fileWrites: ScanFileRecord[] = [];
    // Files actually added or updated by this run, in discovery order.
    // Collected outside the try so a partial failure still hands off the
    // arrivals that landed (#234).
    const arrivals: string[] = [];
    let lastScannedAt = new Date().toISOString();
    this.pendingRows.clear();

    try {
      const seenPaths = new Set<string>();
      // Narrow scan-cleanup projection: removal reconciliation only needs
      // path, library root and removed state, so a large library is not
      // fully materialized through the repository mapping for every scan.
      const allExistingFiles = this.fileRepo.getScanCleanupRows();
      lastScannedAt = new Date().toISOString();
      metadataQueue = createMetadataQueue(
        METADATA_CONCURRENCY,
        (record, task) => {
          this.status.metadataProcessed += 1;
          const row = task.row;
          if (row) {
            // Changed or new file: the single write happens here, once
            // extraction has produced the metadata.
            this.pendingRows.delete(record.path);
            fileWrites.push(toScanFileRecord(row, record, task.outcome));
            if (fileWrites.length >= METADATA_WRITE_BATCH_SIZE) {
              this.flushFileWrites(fileWrites, lastScannedAt);
            }
            return;
          }

          // Unchanged row during the extractor refresh sweep: metadata columns
          // only, and only where a value actually differs.
          metadataUpdates.push({
            ...record,
            fileSize: task.fileSize,
            metadataOutcome: record.duration == null ? task.outcome : null,
          });
          if (metadataUpdates.length >= METADATA_WRITE_BATCH_SIZE) {
            this.flushMetadataUpdates(metadataUpdates);
          }
        },
        this.metadataExtractor,
        () => this.incrementScanErrors(),
        {
          onAdmit: (task) => {
            if (task.row) this.pendingRows.set(task.filePath, task.row);
          },
          onFailure: (task) => {
            // A file whose extraction failed is still indexed, with null
            // metadata, so discovery never silently drops it.
            if (!task.row) return;
            this.pendingRows.delete(task.filePath);
            fileWrites.push(toScanFileRecord(task.row, null, task.outcome));
            if (fileWrites.length >= METADATA_WRITE_BATCH_SIZE) {
              this.flushFileWrites(fileWrites, lastScannedAt);
            }
          },
        },
      );

      const healthyRoots = await discoverRoots(this.phaseContext(), libraryRoots, lastScannedAt, seenPaths, metadataQueue, arrivals);

      this.status.phase = "metadata";
      this.emitProgress();
      await metadataQueue.onIdle();
      this.flushFileWrites(fileWrites, lastScannedAt);
      this.flushMetadataUpdates(metadataUpdates);

      this.markRemovedFiles(allExistingFiles.filter((file) => file.libraryRoot !== null && healthyRoots.has(file.libraryRoot)), seenPaths, lastScannedAt);

      finishScanStatus(this.status);
      // Record the sweep only for a finished run over a readable root: a
      // failed scan, or one where every root was offline, must retry the
      // refresh next time rather than leave stale rows behind.
      if (this.refreshAllMetadata && healthyRoots.size > 0) {
        try {
          this.onMetadataRefreshed?.();
        } catch (error) {
          console.warn("Could not record the metadata refresh", error);
        }
        this.refreshAllMetadata = false;
      }
      // Refresh SQLite query statistics after the import so browse queries
      // get the ordered index plans the statistics were measured for. A full
      // ANALYZE only when the run moved enough rows (first scan or >10% of the
      // index); a smaller change set falls back to `PRAGMA optimize`, and a
      // rescan that wrote nothing skips statistics entirely (no WAL growth).
      // This runs outside the interactive request path; a failure is not worth
      // failing the scan over.
      try {
        this.fileRepo.analyzeStatistics({
          changedRows: this.status.added + this.status.updated + this.status.removed,
          totalRows: this.status.indexed,
        });
      } catch (error) {
        console.warn("Could not refresh query statistics after scan", error);
      }
      this.emitProgress();
    } catch (error) {
      metadataQueue?.cancel();
      // Files whose row write was deferred must still be indexed even when the
      // run aborts: a discovered file never disappears because its extraction
      // never ran. No metadata outcome is recorded here, because no extraction
      // ran: the next scan retries the file.
      for (const row of this.pendingRows.values()) {
        fileWrites.push(toScanFileRecord(row, null, null));
      }
      this.pendingRows.clear();
      try { this.flushFileWrites(fileWrites, lastScannedAt); } catch (flushError) { console.error("Could not persist buffered scan rows", flushError); }
      try { this.flushMetadataUpdates(metadataUpdates); } catch (flushError) { console.error("Could not persist buffered scan metadata", flushError); }
      finishScanStatus(this.status, error);
      this.emitProgress();
    } finally {
      this.pendingRows.clear();
      this.status.running = false;
      this.onComplete?.({ startedAt: lastScannedAt, fileIds: arrivals });
      this.emitProgress();
    }
  }
}
