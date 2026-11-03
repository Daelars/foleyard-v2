import { mapConcurrent } from "@yard-core";
import path from "node:path";
import { v4 as uuid } from "uuid";
import type { MetadataOutcomeIdentity, ScanExistingFileRow } from "@yard-core";
import type { MetadataTask, PendingFileRow, ScanCleanupRow, ScanPhaseContext } from "./types";
import type { createMetadataQueue } from "./metadata-queue";

function normalizeDirectory(rootPath: string, filePath: string) {
  const relativeDirectory = path.relative(rootPath, path.dirname(filePath));
  return relativeDirectory === "." ? null : relativeDirectory || null;
}

function normalizeStoredDirectory(directory: string | null | undefined) {
  return directory == null ? null : directory.replace(/\\/g, "/");
}

/**
 * True when the last extraction attempt for this row ran against exactly this
 * file identity with this extractor version and found nothing. Such a row is
 * settled: re-reading it cannot produce a duration, so a rescan must not touch
 * it, re-upsert it or report it as an arrival.
 */
function metadataOutcomeSettled(
  row: ScanExistingFileRow,
  size: number,
  mtimeMs: number,
  version: number,
) {
  return (
    row.metadataOutcomeSize === size &&
    row.metadataOutcomeMtimeMs === mtimeMs &&
    row.metadataOutcomeVersion === version
  );
}

export async function processDiscoveredBatch(context: ScanPhaseContext, filePaths: string[], normalizedRoot: string, lastScannedAt: string, seenPaths: Set<string>, metadataQueue: ReturnType<typeof createMetadataQueue>, arrivals: string[]) {
    const existingByPath = new Map(
      context.fileRepo.getScanExistingRows(filePaths).map((file) => [file.path, file]),
    );
    // Metadata refreshes to queue for files whose row itself is unchanged.
    const refreshTasks: MetadataTask[] = [];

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
      // Overlapping roots can discover the same path twice in one run; the
      // first discovery's row may still be waiting for its metadata. Treat the
      // pending row as the existing row so both discoveries share one id.
      const pending = existing ? undefined : context.pendingRows.get(filePath);
      const stored = existing ?? pending;
      const filename = path.basename(filePath);
      const format = path.extname(filePath).toLowerCase().slice(1) || null;
      const mtimeMs = Math.trunc(stats.mtimeMs);
      const directory = normalizeDirectory(normalizedRoot, filePath);
      const outcome: MetadataOutcomeIdentity = {
        size: stats.size,
        mtimeMs,
        version: context.metadataExtractionVersion,
      };
      const changed =
        !stored ||
        // A row with no duration is only "unread" while no recorded outcome
        // accounts for it. Once extraction has run and found nothing at this
        // identity, the row is settled until size, mtime or the extractor
        // version changes.
        (existing?.duration === null &&
          !metadataOutcomeSettled(existing, stats.size, mtimeMs, context.metadataExtractionVersion)) ||
        stored.fileSize !== stats.size ||
        stored.mtimeMs !== mtimeMs ||
        (existing?.removedAt ?? null) !== null ||
        normalizeStoredDirectory(stored.directory) !== normalizeStoredDirectory(directory);
      const ownershipChanged = stored?.libraryRoot !== normalizedRoot;

      seenPaths.add(filePath);
      context.status.indexed += 1;

      if (!changed && !ownershipChanged && existing) {
        // Already active with unchanged ownership: nothing about the row is
        // stale, so the scan writes nothing for it. Removal detection uses the
        // in-memory seen set, not a row timestamp.
        context.status.skippedUnchanged += 1;
        if (context.refreshAllMetadata) {
          // One-time repair after an extractor upgrade: re-read the file
          // without touching the row or the arrival list, so auto-tag is
          // not re-triggered for the whole library.
          refreshTasks.push({
            filePath,
            fileSize: stats.size,
            mtimeMs,
            filename,
            format,
            fullParse: true,
            outcome,
          });
        }
        continue;
      }

      // The id is assigned here so the arrival list is exact without a second
      // read after the write lands.
      const row: PendingFileRow = {
        id: stored?.id ?? uuid(),
        path: filePath,
        filename,
        libraryRoot: normalizedRoot,
        directory,
        format,
        fileSize: stats.size,
        mtimeMs,
        lastScannedAt,
      };

      if (existing || pending) {
        context.status.updated += 1;
      } else {
        context.status.added += 1;
      }
      arrivals.push(row.id);

      // Unknown files escalate to a full parse in the same job when the
      // header cannot see required fields (B05): header-first is preserved
      // inside extractMetadata, so files with complete headers never pay
      // for a full read. Known files keep the cheap header-only refresh
      // unless the extractor changed under them.
      // Awaitable admission pauses discovery while the waiting list is at
      // capacity instead of growing an unbounded backlog.
      await metadataQueue.enqueue({
        filePath,
        fileSize: stats.size,
        mtimeMs,
        filename,
        format,
        fullParse: !existing || existing.duration === null || context.refreshAllMetadata,
        row,
        outcome,
      });
    }

    for (const task of refreshTasks) {
      await metadataQueue.enqueue(task);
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

    // Only the rows this scan removed can have a fresh counterpart, so the
    // relink pass is bounded to them instead of every removed row ever held.
    const relinkedFiles = context.fileRepo.reconcileMovedFiles(removedPaths);
    context.status.removed = Math.max(0, context.status.removed - relinkedFiles);
  }
