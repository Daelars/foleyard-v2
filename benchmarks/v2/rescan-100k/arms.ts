/**
 * The three rescan arms. All of them operate on a freshly copied production
 * database; only the discovery/read/diff/write strategy changes.
 */
import path from "node:path";

import type { ScanFileRecord } from "@yard-core";

import { SqliteAudioFileRepository } from "@/lib/database/file-repository";

import { hashJson } from "../lib/harness";
import { statAll, type ProductionConnection, productionWalk } from "../lib/production";

export interface StatEntry {
  path: string;
  size: number;
  mtimeMs: number;
}

export interface ArmOutput {
  outputHash: string;
  phases: Record<string, number>;
  counts: {
    files: number;
    removed: number;
    touched: number;
    changed: number;
  };
}

export interface ArmContext {
  libraryRoot: string;
  connection: ProductionConnection;
}

const READ_CHUNK = 500;
const UPSERT_CHUNK = 500;
const STAT_CONCURRENCY = 32;

/** Start/stop accumulator, so multi-segment stages (e.g. two reads) add up. */
export class PhaseTimer {
  private totals = new Map<string, number>();

  start(): number {
    return performance.now();
  }

  add(name: string, started: number): void {
    this.totals.set(name, (this.totals.get(name) ?? 0) + (performance.now() - started));
  }

  set(name: string, value: number): void {
    this.totals.set(name, value);
  }

  values(): Record<string, number> {
    return Object.fromEntries(this.totals);
  }
}

function normalizeDirectory(rootPath: string, filePath: string): string | null {
  const relative = path.relative(rootPath, path.dirname(filePath));
  return relative === "." ? null : relative || null;
}

function normalizeStoredDirectory(directory: string | null | undefined): string | null {
  return directory == null ? null : directory.replace(/\\/g, "/");
}

function scanRecord(rootPath: string, entry: StatEntry, now: string): ScanFileRecord {
  return {
    path: entry.path,
    filename: path.basename(entry.path),
    libraryRoot: rootPath,
    directory: normalizeDirectory(rootPath, entry.path),
    format: path.extname(entry.path).toLowerCase().slice(1) || null,
    codec: null,
    duration: null,
    sampleRate: null,
    bitDepth: null,
    channels: null,
    fileSize: entry.size,
    mtimeMs: entry.mtimeMs,
    removedAt: null,
    lastScannedAt: now,
  };
}

interface StateRow {
  path: string;
  removed_at: string | null;
  file_size: number | null;
  mtime_ms: number | null;
}

/** Parity contract: all 100k rows, stable order, no last_scanned_at. */
function hashState(sqlite: ProductionConnection["sqlite"]): { hash: string; files: number } {
  const rows = sqlite
    .prepare("SELECT path, removed_at, file_size, mtime_ms FROM files ORDER BY path ASC")
    .all() as StateRow[];
  return { hash: hashJson(rows), files: rows.length };
}

function finish(
  sqlite: ProductionConnection["sqlite"],
  phases: Record<string, number>,
  counts: ArmOutput["counts"],
): ArmOutput {
  const started = performance.now();
  const state = hashState(sqlite);
  phases.hash = (phases.hash ?? 0) + (performance.now() - started);
  if (state.files !== 100_000) {
    throw new Error(`database holds ${state.files} rows after the scan, expected 100000`);
  }
  if (counts.removed !== 0 || counts.changed !== 1_000 || counts.touched !== 100_000) {
    throw new Error(
      `unexpected rescan work: removed=${counts.removed} touched=${counts.touched} changed=${counts.changed}`,
    );
  }
  return { outputHash: state.hash, phases, counts };
}

/**
 * Baseline: the shipped walk + 32-way stat + the shipped repository reconcile
 * calls (getFilesByPaths in 500-path chunks, getScanCleanupRows + Set diff,
 * batchTouchActiveFiles, batchUpsertFiles). No raw SQL reads or writes here.
 */
export async function runProductionArm(context: ArmContext): Promise<ArmOutput> {
  const phase = new PhaseTimer();
  const now = new Date().toISOString();
  const { sqlite } = context.connection;
  const repo = new SqliteAudioFileRepository(sqlite as never);

  // The runner reads the cleanup projection before discovery starts.
  let started = phase.start();
  const cleanupRows = repo.getScanCleanupRows();
  phase.add("read", started);

  started = phase.start();
  const paths = await productionWalk(context.libraryRoot);
  phase.add("walk", started);

  started = phase.start();
  const stats = await statAll(paths, STAT_CONCURRENCY);
  phase.add("stat", started);

  started = phase.start();
  const existing = new Map<string, { fileSize: number | null; mtimeMs: number | null; removedAt: string | null; directory: string | null; duration: number | null }>();
  for (let index = 0; index < paths.length; index += READ_CHUNK) {
    for (const file of repo.getFilesByPaths(paths.slice(index, index + READ_CHUNK))) {
      existing.set(file.path, {
        fileSize: file.fileSize,
        mtimeMs: file.mtimeMs,
        removedAt: file.removedAt,
        directory: file.directory,
        duration: file.duration,
      });
    }
  }
  phase.add("read", started);

  started = phase.start();
  const seenPaths = new Set(paths);
  const touchPaths: string[] = [];
  const upsertRecords: ScanFileRecord[] = [];
  for (const entry of stats) {
    const row = existing.get(entry.path);
    const directory = normalizeDirectory(context.libraryRoot, entry.path);
    const changed =
      !row ||
      row.duration === null ||
      row.fileSize !== entry.size ||
      row.mtimeMs !== entry.mtimeMs ||
      row.removedAt !== null ||
      normalizeStoredDirectory(row.directory) !== normalizeStoredDirectory(directory);
    if (changed) {
      upsertRecords.push(scanRecord(context.libraryRoot, entry, now));
    } else {
      touchPaths.push(entry.path);
    }
  }
  const removedPaths: string[] = [];
  for (const row of cleanupRows) {
    if (!seenPaths.has(row.path) && row.removedAt === null) removedPaths.push(row.path);
  }
  phase.add("diff", started);

  started = phase.start();
  for (let index = 0; index < touchPaths.length; index += READ_CHUNK) {
    repo.batchTouchActiveFiles(touchPaths.slice(index, index + READ_CHUNK), now);
  }
  if (removedPaths.length > 0) {
    repo.batchMarkRemoved(removedPaths, now, now);
    repo.reconcileMovedFiles();
  }
  phase.add("touch", started);

  started = phase.start();
  for (let index = 0; index < upsertRecords.length; index += UPSERT_CHUNK) {
    repo.batchUpsertFiles(upsertRecords.slice(index, index + UPSERT_CHUNK), now);
  }
  phase.add("upsert", started);

  return finish(sqlite, phase.values(), {
    files: paths.length,
    removed: removedPaths.length,
    touched: paths.length,
    changed: upsertRecords.length,
  });
}

interface NarrowRow {
  id: string;
  path: string;
  file_size: number | null;
  mtime_ms: number | null;
  removed_at: string | null;
  directory: string | null;
  library_root: string | null;
}

/**
 * Shared narrow storage path. `stats` is the walk result (Node stat or the Go
 * walker). One narrow read, one JS diff, one touch statement, then the same
 * production upsert for the changed rows.
 */
async function runNarrowStorage(
  context: ArmContext,
  stats: readonly StatEntry[],
  phase: PhaseTimer,
  now: string,
): Promise<ArmOutput> {
  const { sqlite } = context.connection;
  const repo = new SqliteAudioFileRepository(sqlite as never);

  let started = phase.start();
  const rows = sqlite
    .prepare(
      "SELECT id, path, file_size, mtime_ms, removed_at, directory, library_root FROM files",
    )
    .all() as NarrowRow[];
  const byPath = new Map<string, NarrowRow>();
  for (const row of rows) byPath.set(row.path, row);
  phase.add("read", started);

  started = phase.start();
  const seenPaths = new Set(stats.map((entry) => entry.path));
  const upsertRecords: ScanFileRecord[] = [];
  for (const entry of stats) {
    const row = byPath.get(entry.path);
    const directory = normalizeDirectory(context.libraryRoot, entry.path);
    const changed =
      !row ||
      row.file_size !== entry.size ||
      row.mtime_ms !== entry.mtimeMs ||
      row.removed_at !== null ||
      normalizeStoredDirectory(row.directory) !== normalizeStoredDirectory(directory);
    if (changed) {
      upsertRecords.push(scanRecord(context.libraryRoot, entry, now));
    }
  }
  const removedPaths: string[] = [];
  for (const row of rows) {
    if (row.removed_at === null && !seenPaths.has(row.path)) removedPaths.push(row.path);
  }
  phase.add("diff", started);

  started = phase.start();
  // last_scanned_at is kept: getFileIdsScannedSince reads it for the post-scan
  // auto-tag arrivals list, so it is not write-only. One statement replaces the
  // 500-row touch transactions; removed rows (none here) are excluded.
  sqlite
    .prepare("UPDATE files SET last_scanned_at = ?, updated_at = ? WHERE removed_at IS NULL")
    .run(now, now);
  if (removedPaths.length > 0) {
    repo.batchMarkRemoved(removedPaths, now, now);
    repo.reconcileMovedFiles();
  }
  phase.add("touch", started);

  started = phase.start();
  for (let index = 0; index < upsertRecords.length; index += UPSERT_CHUNK) {
    repo.batchUpsertFiles(upsertRecords.slice(index, index + UPSERT_CHUNK), now);
  }
  phase.add("upsert", started);

  return finish(sqlite, phase.values(), {
    files: stats.length,
    removed: removedPaths.length,
    touched: stats.length,
    changed: upsertRecords.length,
  });
}

/** Candidate: production walk + 32-way Node stat, narrow SQL storage path. */
export async function runNodeNarrowArm(context: ArmContext): Promise<ArmOutput> {
  const phase = new PhaseTimer();
  const now = new Date().toISOString();

  let started = phase.start();
  const paths = await productionWalk(context.libraryRoot);
  phase.add("walk", started);

  started = phase.start();
  const stats = await statAll(paths, STAT_CONCURRENCY);
  phase.add("stat", started);

  return runNarrowStorage(context, stats, phase, now);
}

/** Candidate: Go walker (walk + stat) then the same narrow storage path. */
export async function runNativeWalkArm(
  context: ArmContext,
  stats: readonly StatEntry[],
  walkMs: number,
): Promise<ArmOutput> {
  const phase = new PhaseTimer();
  const now = new Date().toISOString();
  phase.set("walk", walkMs);
  phase.set("stat", 0);
  return runNarrowStorage(context, stats, phase, now);
}
