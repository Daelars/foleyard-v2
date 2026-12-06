import { mapConcurrent } from "@yard-core";
import path from "node:path";
import type { ScanFileRecord } from "@yard-core";
import type { ScanCleanupRow, ScanPhaseContext } from "./types";
import type { createMetadataQueue } from "./metadata-queue";
import type { NativeDiscoverRecord } from "./native-discover-contract";

function normalizeDirectory(rootPath: string, filePath: string) {
  const relativeDirectory = path.relative(rootPath, path.dirname(filePath));
  return relativeDirectory === "." ? null : relativeDirectory || null;
}

function normalizeStoredDirectory(directory: string | null | undefined) {
  return directory == null ? null : directory.replace(/\\/g, "/");
}

export async function processDiscoveredBatch(context: ScanPhaseContext, filePaths: string[], normalizedRoot: string, lastScannedAt: string, seenPaths: Set<string>, metadataQueue: ReturnType<typeof createMetadataQueue>, arrivals: string[]) {
    const existingByPath = new Map(
      context.fileRepo.getFilesByPaths(filePaths).map((file) => [file.path, file]),
    );
    const touchActivePaths: string[] = [];
    const upsertRecords: ScanFileRecord[] = [];
    const newPaths: string[] = [];

    filePaths.forEach((filePath) => seenPaths.add(filePath));
    const statResults = await mapConcurrent(filePaths, 32, async (filePath) => {
        try {
          const stats = await context.fs.stat(filePath);
          return { filePath, stats };
        } catch {
          context.incrementScanErrors();
          return null;
        }
      });

    for (const result of statResults) {
      if (!result) {
        continue;
      }

      const { filePath, stats } = result;
      const existing = existingByPath.get(filePath);
      const filename = path.basename(filePath);
      const format = path.extname(filePath).toLowerCase().slice(1) || null;
      const mtimeMs = Math.trunc(stats.mtimeMs);
      const directory = normalizeDirectory(normalizedRoot, filePath);
      const changed =
        !existing ||
        existing.duration === null ||
        existing.fileSize !== stats.size ||
        existing.mtimeMs !== mtimeMs ||
        existing.removedAt !== null ||
        normalizeStoredDirectory(existing.directory) !== normalizeStoredDirectory(directory);
      const ownershipChanged = existing?.libraryRoot !== normalizedRoot;

      seenPaths.add(filePath);
      context.status.indexed += 1;

      if (!changed && !ownershipChanged && existing) {
        // Already active with unchanged ownership: only the timestamps
        // move. This keeps the browse indexes out of the write path and
        // is equivalent to the generic touch for this state, where
        // removed_at is already NULL and library_root is unchanged.
        touchActivePaths.push(filePath);
        context.status.skippedUnchanged += 1;
        continue;
      }

      upsertRecords.push({
        path: filePath,
        filename,
        libraryRoot: normalizedRoot,
        directory,
        format,
        codec: null,
        duration: null,
        sampleRate: null,
        bitDepth: null,
        channels: null,
        fileSize: stats.size,
        mtimeMs,
        removedAt: null,
        lastScannedAt,
      });

      if (existing) {
        context.status.updated += 1;
        arrivals.push(existing.id);
      } else {
        context.status.added += 1;
        newPaths.push(filePath);
      }
    }

    context.fileRepo.batchTouchActiveFiles(touchActivePaths, lastScannedAt);
    context.fileRepo.batchUpsertFiles(upsertRecords, lastScannedAt);
    if (newPaths.length > 0) {
      // New rows get their ids at insert; resolve them so the arrival list
      // matches the files the scan actually added.
      for (const file of context.fileRepo.getFilesByPaths(newPaths)) {
        arrivals.push(file.id);
      }
    }

    for (const record of upsertRecords) {
      // Unknown files escalate to a full parse in the same job when the
      // header cannot see required fields (B05): header-first is preserved
      // inside extractMetadata, so files with complete headers never pay
      // for a full read. Known files keep the cheap header-only refresh.
      // Awaitable admission pauses discovery while the waiting list is at
      // capacity instead of growing an unbounded backlog.
      const prior = existingByPath.get(record.path);
      await metadataQueue.enqueue({
        filePath: record.path,
        fileSize: record.fileSize ?? 0,
        filename: record.filename,
        format: record.format,
        fullParse: !prior || prior.duration === null,
      });
    }
  }

function recordPath(normalizedRoot: string, relPath: string) {
  return path.join(normalizedRoot, ...relPath.split("/"));
}

/**
 * Native counterpart of `processDiscoveredBatch`. The sidecar already read
 * size/mtime, so this skips the stat pass; an `S` record means the file was
 * discovered but is unreadable: it is seen, counted as an error, and never
 * upserted/touched so removal reconciliation leaves it alone.
 */
export async function processDiscoveredRecordBatch(context: ScanPhaseContext, records: NativeDiscoverRecord[], normalizedRoot: string, lastScannedAt: string, seenPaths: Set<string>, metadataQueue: ReturnType<typeof createMetadataQueue>, arrivals: string[]) {
    const fileRecords = records.filter((record) => record.kind === "file");
    const filePaths = fileRecords.map((record) => recordPath(normalizedRoot, record.relPath));
    const existingByPath = new Map(
      context.fileRepo.getFilesByPaths(filePaths).map((file) => [file.path, file]),
    );
    const touchActivePaths: string[] = [];
    const upsertRecords: ScanFileRecord[] = [];
    const newPaths: string[] = [];

    for (const record of records) {
      const filePath = recordPath(normalizedRoot, record.relPath);
      seenPaths.add(filePath);

      if (record.kind === "seen") {
        // Discovered but metadata-unreadable: the path stays seen so it is
        // not marked removed, and the error count matches Node's stat catch.
        context.incrementScanErrors();
        continue;
      }

      const existing = existingByPath.get(filePath);
      const filename = path.basename(filePath);
      const format = path.extname(filePath).toLowerCase().slice(1) || null;
      const mtimeMs = Math.trunc(record.mtimeMs);
      const directory = normalizeDirectory(normalizedRoot, filePath);
      const changed =
        !existing ||
        existing.duration === null ||
        existing.fileSize !== record.size ||
        existing.mtimeMs !== mtimeMs ||
        existing.removedAt !== null ||
        normalizeStoredDirectory(existing.directory) !== normalizeStoredDirectory(directory);
      const ownershipChanged = existing?.libraryRoot !== normalizedRoot;

      context.status.indexed += 1;

      if (!changed && !ownershipChanged && existing) {
        touchActivePaths.push(filePath);
        context.status.skippedUnchanged += 1;
        continue;
      }

      upsertRecords.push({
        path: filePath,
        filename,
        libraryRoot: normalizedRoot,
        directory,
        format,
        codec: null,
        duration: null,
        sampleRate: null,
        bitDepth: null,
        channels: null,
        fileSize: record.size,
        mtimeMs,
        removedAt: null,
        lastScannedAt,
      });

      if (existing) {
        context.status.updated += 1;
        arrivals.push(existing.id);
      } else {
        context.status.added += 1;
        newPaths.push(filePath);
      }
    }

    context.fileRepo.batchTouchActiveFiles(touchActivePaths, lastScannedAt);
    context.fileRepo.batchUpsertFiles(upsertRecords, lastScannedAt);
    if (newPaths.length > 0) {
      for (const file of context.fileRepo.getFilesByPaths(newPaths)) {
        arrivals.push(file.id);
      }
    }

    for (const record of upsertRecords) {
      const prior = existingByPath.get(record.path);
      await metadataQueue.enqueue({
        filePath: record.path,
        fileSize: record.fileSize ?? 0,
        filename: record.filename,
        format: record.format,
        fullParse: !prior || prior.duration === null,
      });
    }
  }

export function markRemovedFiles(context: ScanPhaseContext, allExistingFiles: ScanCleanupRow[], seenPaths: Set<string>, now: string) {
    context.status.phase = "cleaning";
    context.emitProgress();
    const removedAt = new Date().toISOString();
    const removedPaths: string[] = [];

    for (const file of allExistingFiles) {
      if (seenPaths.has(file.path) || file.removedAt !== null) {
        continue;
      }

      removedPaths.push(file.path);
      context.status.removed += 1;
    }

    context.fileRepo.batchMarkRemoved(removedPaths, removedAt, now);

    const relinkedFiles = context.fileRepo.reconcileMovedFiles();
    context.status.removed = Math.max(0, context.status.removed - relinkedFiles);
  }

