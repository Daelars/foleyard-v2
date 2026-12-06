import type { NativeDiscoverController } from "./native-discover-contract";

export interface FileSystemSeam {
  stat(filePath: string): Promise<{ size: number; mtimeMs: number }>;
  existsReadableDirectory(dirPath: string): Promise<void>;
  findFirstAudioFile(rootPath: string): Promise<string | null>;
  streamAudioFileBatches(
    rootPath: string,
    options?: {
      batchSize?: number;
      onDiscover?: (filePath: string) => void;
      onError?: (directory: string, error: unknown) => void;
      maxDepth?: number;
    },
  ): AsyncGenerator<string[], void, void>;
}

export interface MetadataSeam {
  extract(
    filePath: string,
    options?: {
      fileSize?: number;
      filename?: string;
      format?: string | null;
      fullParse?: boolean;
    },
  ): Promise<{
    filename: string;
    format: string | null;
    codec: string | null;
    duration: number | null;
    sampleRate: number | null;
    bitDepth: number | null;
    channels: number | null;
    fileSize: number | null;
  }>;
}

export type ExistingFileRecord = {
  id: string;
  path: string;
  filename: string;
  libraryRoot: string | null;
  directory: string | null;
  format: string | null;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  fileSize: number | null;
  isFavorite: boolean;
  removedAt: string | null;
  lastScannedAt: string | null;
  mtimeMs: number | null;
};

export type MetadataUpdateRecord = {
  path: string;
  codec: string | null;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  fileSize: number | null;
  /** Set when extraction failed or found no duration (see `MetadataTask.outcome`). */
  metadataOutcome?: import("@yard-core").MetadataOutcomeIdentity | null;
};

/**
 * A new or changed file whose row is written once extraction finishes, so the
 * index never holds a half-written row and each file costs one write instead
 * of an upsert followed by a metadata update.
 */
export type PendingFileRow = {
  /** Assigned in JS so arrivals resolve without a second read. */
  id: string;
  path: string;
  filename: string;
  libraryRoot: string;
  directory: string | null;
  format: string | null;
  fileSize: number;
  mtimeMs: number;
  lastScannedAt: string;
};

export type MetadataTask = {
  fullParse?: boolean;
  filePath: string;
  fileSize: number;
  mtimeMs: number;
  filename: string;
  format: string | null;
  /**
   * Present when the row itself must be written; absent for the extractor
   * refresh sweep, which re-reads an unchanged row's metadata in place.
   */
  row?: PendingFileRow;
  /**
   * Identity this attempt runs against, recorded when it fails or finds no
   * duration so the next scan can leave the settled row alone.
   */
  outcome: import("@yard-core").MetadataOutcomeIdentity;
};

/** Narrow scan-cleanup projection consumed by removal reconciliation. */
export type ScanCleanupRow = {
  path: string;
  libraryRoot: string | null;
  removedAt: string | null;
};


export type ScanPhaseContext = {
  fileRepo: import("@yard-core").AudioFileRepository;
  fs: FileSystemSeam;
  status: import("@yard-core").ScanStatus;
  nativeDiscover: NativeDiscoverController;
  /**
   * Set for the single run that follows an extractor upgrade: every file's
   * metadata is re-read once, so rows indexed by older rules are repaired
   * without rewriting the file rows themselves.
   */
  refreshAllMetadata: boolean;
  /** Extractor version this run writes into rows it settles without metadata. */
  metadataExtractionVersion: number;
  /**
   * Rows this scan admitted to the metadata queue whose write has not landed
   * yet, keyed by path. Discovery can see the same path twice across
   * overlapping roots, so it must treat a pending row as existing instead of
   * assigning a second id.
   */
  pendingRows: Map<string, PendingFileRow>;
  emitProgress(): void;
  incrementScanErrors(count?: number): void;
};

export interface ScanStatusResponse {
  running: boolean;
  phase: string;
  discovered: number;
  indexed: number;
  skippedUnchanged: number;
  metadataProcessed: number;
  added: number;
  updated: number;
  removed: number;
  failed: number;
  errors: number;
  total: number;
  error: string | null;
}

export const emptyScanStatus: ScanStatusResponse = {
  running: false,
  phase: "idle",
  discovered: 0,
  indexed: 0,
  skippedUnchanged: 0,
  metadataProcessed: 0,
  added: 0,
  updated: 0,
  removed: 0,
  failed: 0,
  errors: 0,
  total: 0,
  error: null,
};
