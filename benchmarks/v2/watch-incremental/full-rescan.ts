/**
 * The shipped rescan path, assembled from the same pieces `ScanRunner` uses:
 * walk -> stat -> read existing rows in 500-path chunks -> production
 * changed/unchanged decision -> touch + upsert -> cleanup diff + mark removed.
 *
 * Metadata extraction is intentionally out of scope for this benchmark (the
 * fixture files are zero-byte WAVs, so a production scan would also leave
 * duration null). Everything else mirrors `processDiscoveredBatch` and
 * `markRemovedFiles`.
 */
import path from "node:path";

import type { IndexedAudioFile, ScanFileRecord } from "@yard-core";

import { productionWalk, statAll } from "../lib/production";
import type { SqliteAudioFileRepository } from "@/lib/database/file-repository";

const READ_CHUNK = 500;

function normalizeDirectory(rootPath: string, filePath: string): string | null {
  const relative = path.relative(rootPath, path.dirname(filePath));
  return relative === "." ? null : relative || null;
}

function normalizeStoredDirectory(directory: string | null | undefined): string | null {
  return directory == null ? null : directory.replace(/\\/g, "/");
}

export async function fullRescan(
  rootPath: string,
  repo: SqliteAudioFileRepository,
  now: string,
  removedAt: string,
): Promise<void> {
  const walked = await productionWalk(rootPath);
  const stats = await statAll(walked);

  const existingByPath = new Map<string, IndexedAudioFile>();
  for (let start = 0; start < walked.length; start += READ_CHUNK) {
    for (const file of repo.getFilesByPaths(walked.slice(start, start + READ_CHUNK))) {
      existingByPath.set(file.path, file);
    }
  }

  const seenPaths = new Set<string>();
  const touchActivePaths: string[] = [];
  const upsertRecords: ScanFileRecord[] = [];

  for (const stat of stats) {
    seenPaths.add(stat.path);
    const existing = existingByPath.get(stat.path);
    const filename = path.basename(stat.path);
    const format = path.extname(stat.path).toLowerCase().slice(1) || null;
    const directory = normalizeDirectory(rootPath, stat.path);
    const changed =
      !existing ||
      existing.duration === null ||
      existing.fileSize !== stat.size ||
      existing.mtimeMs !== stat.mtimeMs ||
      existing.removedAt !== null ||
      normalizeStoredDirectory(existing.directory) !== normalizeStoredDirectory(directory);
    const ownershipChanged = existing?.libraryRoot !== rootPath;

    if (!changed && !ownershipChanged && existing) {
      touchActivePaths.push(stat.path);
      continue;
    }

    upsertRecords.push({
      path: stat.path,
      filename,
      libraryRoot: rootPath,
      directory,
      format,
      codec: null,
      duration: null,
      sampleRate: null,
      bitDepth: null,
      channels: null,
      fileSize: stat.size,
      mtimeMs: stat.mtimeMs,
      removedAt: null,
      lastScannedAt: now,
    });
  }

  repo.batchTouchActiveFiles(touchActivePaths, now);
  repo.batchUpsertFiles(upsertRecords, now);

  const cleanupRows = repo.getScanCleanupRows();
  const removedPaths: string[] = [];
  for (const row of cleanupRows) {
    if (!seenPaths.has(row.path) && row.removedAt === null) removedPaths.push(row.path);
  }
  repo.batchMarkRemoved(removedPaths, removedAt, now);
}
