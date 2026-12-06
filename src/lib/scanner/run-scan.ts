import {
  batchMarkRemoved,
  batchTouchFiles,
  batchTouchActiveFiles,
  batchUpdateFileMetadata,
  batchUpsertFiles,
  getAllFilesIncludingRemoved,
  getScanCleanupRows,
  getFileById,
  getFileByPath,
  getFileCount,
  getFiles,
  getFilesByPaths,
  getScanExistingRows,
  getLibraryRoot,
  getLibraryRoots,
  getLibraryStats,
  getMetadataExtractionVersion,
  reconcileMovedFiles,
  analyzeStatistics,
  setLibraryRoots,
  setMetadataExtractionVersion,
  toggleFavorite,
  upsertFile,
} from "@/lib/db";
import { METADATA_EXTRACTION_VERSION } from "@/lib/metadata";
import { triggerAutoTagAfterScan } from "@/lib/extensions-v2/auto-tag-trigger";

import { RealFileSystemSeam } from "./filesystem";
import { getMetadataPool } from "./metadata-pool";
import { ScanRunner } from "./scan-runner";
import { LibraryWatcherManager } from "./watcher";

let _runner: ScanRunner | null = null;

// Watchers are a module-level sibling of the runner: the route module can be
// evaluated once and polled many times, and the watcher set must survive that.
const watcherManager = new LibraryWatcherManager();

/**
 * Starts watchers for the current roots when no scan owns the index. Safe to
 * call from status polling: `sync` is a no-op for an unchanged root set.
 */
function syncWatchers(): void {
  if (getRunner().getStatus().running) return;
  watcherManager.sync(getLibraryRoots());
}

function getRunner(): ScanRunner {
  if (!_runner) {
    _runner = new ScanRunner({
      fileRepo: {
        getFiles,
        getFileCount,
        getAllFilesIncludingRemoved,
        getScanCleanupRows,
        getFileById,
        getFileByPath,
        getFilesByPaths,
        getScanExistingRows,
        upsertFile,
        batchTouchFiles,
        batchTouchActiveFiles,
        batchUpsertFiles,
        batchUpdateFileMetadata,
        batchMarkRemoved,
        reconcileMovedFiles,
        analyzeStatistics,
        toggleFavorite,
      },
      settingsRepo: {
        getLibraryRoot,
        setLibraryRoot: (root: string) => setLibraryRoots([root]),
        getLibraryStats,
      },
      getLibraryRoots,
      fs: new RealFileSystemSeam(),
      // Extraction runs in a lazily-started worker-thread pool so the header
      // probe's synchronous reads and the music-metadata fallback stay off the
      // request loop (see metadata-pool.ts). The pool falls back to
      // `extractMetadata` in-process if workers cannot start.
      metadataExtractor: getMetadataPool(),
      // Repair path for rows indexed by an older extractor (for example the
      // 96 kHz WAVs stored as 0.057 s): the first scan after an extractor
      // version bump re-reads every file's metadata once, then records the
      // version so the sweep does not repeat.
      shouldRefreshAllMetadata: () =>
        getMetadataExtractionVersion() < METADATA_EXTRACTION_VERSION,
      onMetadataRefreshed: () =>
        setMetadataExtractionVersion(METADATA_EXTRACTION_VERSION),
      // Post-scan auto-tag (#194, #234): fire and forget with the files
      // the scan actually added or updated. The runner fires onComplete
      // even for failed runs because arrivals that landed are real; a
      // failing trigger itself must never fail the scan.
      onComplete: ({ startedAt, fileIds }) => {
        // The scan is done with the roots; resume incremental watching. A
        // root change made during the scan is picked up by this sync (and by
        // the next status poll as a fallback).
        syncWatchers();
        void triggerAutoTagAfterScan({ startedAt, fileIds }).catch((error) => {
          console.error("Auto-tag trigger failed after scan", error);
        });
      },
    });
  }
  return _runner;
}

export function getScanStatus() {
  const runnerStatus = getRunner().getStatus();
  // An app restart has no scan to wait for, so the first status poll is what
  // brings watchers back up. During a scan this is a no-op.
  if (!runnerStatus.running) {
    syncWatchers();
  }
  return {
    ...runnerStatus,
    libraryRoot: runnerStatus.libraryRoot ?? getLibraryRoot(),
    stats: getLibraryStats(),
  };
}

export function saveLibraryRoot(libraryRoot: string) {
  setLibraryRoots([libraryRoot]);
  // Do not construct the runner just to change settings; a scan that is
  // already active owns the index and will resync watchers when it finishes.
  if (_runner?.getStatus().running) return;
  watcherManager.sync(getLibraryRoots());
}

export function startScan() {
  const runner = getRunner();
  const wasRunning = runner.getStatus().running;
  if (!wasRunning) {
    // Close watchers synchronously before the scan reads or writes the index.
    // Any in-flight watch flush checks `closed` before persisting and drops
    // its batch, so the scan and watcher never write the same rows.
    watcherManager.suspend();
  }

  const result = runner.startScan();
  if (!result.started && !result.status.running) {
    // A refused start (missing root, say) must not leave watching suspended.
    syncWatchers();
  }
  return result;
}
