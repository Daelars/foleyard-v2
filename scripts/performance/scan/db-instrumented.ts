/**
 * Build-time stand-in for `@/lib/db`, used only by the bundled scan
 * benchmark (`bun run bench:scan`).
 *
 * The benchmark drives the production entrypoint (`startScan` /
 * `getScanStatus` in `src/lib/scanner/run-scan.ts`) so a scan measures the
 * real wiring. That module imports its repository functions by name, which
 * can never be monkey-patched from outside an ESM bundle. `build.mjs`
 * therefore rewrites the `@/lib/db` specifier inside the benchmark bundle to
 * this module: it re-exports the real module untouched and wraps the
 * functions the scanner calls with per-call timers. No product file changes,
 * and the timers disappear when the benchmark bundle is not in use.
 */
import { performance } from "node:perf_hooks";

import * as raw from "../../../src/lib/db";

export * from "../../../src/lib/db";

export type BenchDbTimer = { calls: number; ms: number };

export type BenchScanEnd = {
  /** Last database call the scanner makes in a run. */
  source: string;
  at: number;
  cpu: NodeJS.CpuUsage;
  /** Per-call timers as they stood at the scan's real end. */
  dbCalls: Record<string, BenchDbTimer>;
};

const timers = new Map<string, BenchDbTimer>();
let scanEnd: BenchScanEnd | null = null;
let endListener: ((end: BenchScanEnd) => void) | null = null;

function snapshot(): Record<string, BenchDbTimer> {
  return Object.fromEntries(
    [...timers.entries()].map(([name, timer]) => [
      name,
      { calls: timer.calls, ms: Math.round(timer.ms * 100) / 100 },
    ]),
  );
}

/**
 * Marks that the scan just finished: `analyzeStatistics` and
 * `reconcileMovedFiles` are the last two repository calls of a run, so the
 * timestamp taken right after them is the run's real end. The driver uses it
 * to stop sampling (RSS, event-loop delay) and to snapshot the timers before
 * any post-scan Auto Tag job touches the event loop.
 */
function recordScanEnd(name: string) {
  if (name !== "analyzeStatistics" && name !== "reconcileMovedFiles") return;
  scanEnd = { source: name, at: performance.now(), cpu: process.cpuUsage(), dbCalls: snapshot() };
  endListener?.(scanEnd);
}

export const __benchDb = {
  reset() {
    timers.clear();
    scanEnd = null;
  },
  scanEnd(): BenchScanEnd | null {
    return scanEnd;
  },
  /** Fired synchronously from inside the scan's last repository call. */
  onScanEnd(listener: ((end: BenchScanEnd) => void) | null) {
    endListener = listener;
  },
  snapshot,
};

function timed<A extends unknown[], R>(
  name: string,
  fn: (...args: A) => R,
): (...args: A) => R {
  return (...args: A): R => {
    const startedAt = performance.now();
    try {
      return fn(...args);
    } finally {
      const elapsedMs = performance.now() - startedAt;
      const timer = timers.get(name) ?? { calls: 0, ms: 0 };
      timer.calls += 1;
      timer.ms += elapsedMs;
      timers.set(name, timer);
      recordScanEnd(name);
    }
  };
}

// The repository seam `run-scan.ts` builds its ScanRunner with. Timers are
// per scan (the driver resets between runs), so `calls` also exposes query
// shape regressions such as a new N+1.
export const getFiles = timed("getFiles", raw.getFiles);
export const getFileCount = timed("getFileCount", raw.getFileCount);
export const getAllFilesIncludingRemoved = timed(
  "getAllFilesIncludingRemoved",
  raw.getAllFilesIncludingRemoved,
);
export const getScanCleanupRows = timed("getScanCleanupRows", raw.getScanCleanupRows);
export const getFileById = timed("getFileById", raw.getFileById);
export const getFileByPath = timed("getFileByPath", raw.getFileByPath);
export const getFilesByPaths = timed("getFilesByPaths", raw.getFilesByPaths);
export const upsertFile = timed("upsertFile", raw.upsertFile);
export const batchTouchFiles = timed("batchTouchFiles", raw.batchTouchFiles);
export const batchTouchActiveFiles = timed("batchTouchActiveFiles", raw.batchTouchActiveFiles);
export const batchUpsertFiles = timed("batchUpsertFiles", raw.batchUpsertFiles);
export const batchUpdateFileMetadata = timed("batchUpdateFileMetadata", raw.batchUpdateFileMetadata);
export const batchMarkRemoved = timed("batchMarkRemoved", raw.batchMarkRemoved);
export const reconcileMovedFiles = timed("reconcileMovedFiles", raw.reconcileMovedFiles);
export const analyzeStatistics = timed("analyzeStatistics", raw.analyzeStatistics);
export const toggleFavorite = timed("toggleFavorite", raw.toggleFavorite);

export const getLibraryRoot = timed("getLibraryRoot", raw.getLibraryRoot);
export const getLibraryRoots = timed("getLibraryRoots", raw.getLibraryRoots);
export const getLibraryStats = timed("getLibraryStats", raw.getLibraryStats);
export const getMetadataExtractionVersion = timed(
  "getMetadataExtractionVersion",
  raw.getMetadataExtractionVersion,
);
export const setMetadataExtractionVersion = timed(
  "setMetadataExtractionVersion",
  raw.setMetadataExtractionVersion,
);
export const setLibraryRoots = timed("setLibraryRoots", raw.setLibraryRoots);
