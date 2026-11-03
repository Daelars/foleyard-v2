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

let _runner: ScanRunner | null = null;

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
  return {
    ...runnerStatus,
    libraryRoot: runnerStatus.libraryRoot ?? getLibraryRoot(),
    stats: getLibraryStats(),
  };
}

export function saveLibraryRoot(libraryRoot: string) {
  setLibraryRoots([libraryRoot]);
}

export function startScan() {
  return getRunner().startScan();
}
