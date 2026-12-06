import path from "node:path";
import { performance } from "node:perf_hooks";

import { mapConcurrent } from "@yard-core";

import type { ScanPhaseContext } from "./types";
import type { createMetadataQueue } from "./metadata-queue";
import { validateLibraryRoot } from "./validation";
import { processDiscoveredBatch, processDiscoveredRecordBatch } from "./reconcile";
import {
  canonicalNativeRecordsHash,
  isUncRoot,
  type NativeDiscoverController,
  type NativeDiscoverRecord,
  type NativeDiscoverSummary,
  type NativeWalkError,
} from "./native-discover-contract";
import {
  NativeDiscoverError,
  formatNativeDiscoverLog,
  nativeDiscoverExtensions,
  type NativeDiscoverSummaryWithTimings,
} from "./native-discover";

const DISCOVERY_BATCH_SIZE = 500;
const NATIVE_MAX_DEPTH = 128;

type NativeLogFields = Record<
  string,
  string | number | boolean | null | undefined
>;

/**
 * Native records arrive as microtasks: without a macrotask break, an
 * unchanged root (no metadata I/O) can be reconciled in one long task and
 * starve timers/progress for the whole scan. Yield once per batch; the cost is
 * negligible and the Node path keeps its own async stat cadence.
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function logNative(controller: NativeDiscoverController, fields: NativeLogFields) {
  const log = (controller as NativeDiscoverController & {
    log?: (line: string) => void;
  }).log;
  log?.(formatNativeDiscoverLog(fields));
}

function failureReason(error: unknown): string {
  if (error instanceof NativeDiscoverError) {
    return `${error.phase}:${error.code}`;
  }
  if (error instanceof Error) {
    return `error:${error.message}`;
  }
  return "unknown";
}

function notEnabledReason(
  controller: NativeDiscoverController,
  root: string,
): string {
  const runtime = controller as NativeDiscoverController & {
    available?: boolean;
    disabledReason?: string | null;
  };
  if (runtime.disabledReason) return "disabled";
  if (runtime.available === false) return "unavailable";
  if (isUncRoot(root)) return "unc";
  return "platform";
}

/**
 * The permanent Node walker. This is the original discovery loop, kept intact
 * so a flag-off scan produces byte-for-byte the same work as before native
 * discovery existed.
 */
async function discoverRootWithNode(
  context: ScanPhaseContext,
  normalizedRoot: string,
  lastScannedAt: string,
  seenPaths: Set<string>,
  metadataQueue: ReturnType<typeof createMetadataQueue>,
  arrivals: string[],
): Promise<boolean> {
  let discoveryFailed = false;

  for await (const batch of context.fs.streamAudioFileBatches(normalizedRoot, {
    batchSize: DISCOVERY_BATCH_SIZE,
    onDiscover: () => {
      context.status.discovered += 1;
      context.status.total = context.status.discovered;
    },
    onError: () => {
      discoveryFailed = true;
      context.incrementScanErrors();
    },
  })) {
    context.status.phase = "indexing";
    context.emitProgress();
    await processDiscoveredBatch(
      context,
      batch,
      normalizedRoot,
      lastScannedAt,
      seenPaths,
      metadataQueue,
      arrivals,
    );
  }

  return !discoveryFailed;
}

function applyNativeBatch(
  context: ScanPhaseContext,
  batch: NativeDiscoverRecord[],
  normalizedRoot: string,
  lastScannedAt: string,
  seenPaths: Set<string>,
  metadataQueue: ReturnType<typeof createMetadataQueue>,
  arrivals: string[],
) {
  context.status.discovered += batch.length;
  context.status.total = context.status.discovered;
  return processDiscoveredRecordBatch(
    context,
    batch,
    normalizedRoot,
    lastScannedAt,
    seenPaths,
    metadataQueue,
    arrivals,
  );
}

/**
 * Runs the sidecar for one root. A failure before the first applied batch
 * falls back to the Node walk immediately (nothing was written). A failure
 * after a batch keeps the applied rows, marks the root unhealthy, counts one
 * error and aborts the root without a re-walk.
 */
async function discoverRootWithNative(
  context: ScanPhaseContext,
  controller: NativeDiscoverController,
  normalizedRoot: string,
  lastScannedAt: string,
  seenPaths: Set<string>,
  metadataQueue: ReturnType<typeof createMetadataQueue>,
  arrivals: string[],
): Promise<boolean> {
  let discoveryFailed = false;
  let observedWalkErrors = 0;
  let batchesApplied = 0;
  let recordsApplied = 0;
  let summary: NativeDiscoverSummary | null = null;
  let failure: unknown = null;
  let finished = false;
  const startedAt = performance.now();

  const iterator = controller
    .stream(normalizedRoot, {
      batchSize: DISCOVERY_BATCH_SIZE,
      maxDepth: NATIVE_MAX_DEPTH,
      extensions: nativeDiscoverExtensions(),
      onWalkError: (error: NativeWalkError) => {
        observedWalkErrors += 1;
        if (error.scope === "dir" || error.scope === "root") {
          discoveryFailed = true;
        }
        context.incrementScanErrors();
      },
    })
    [Symbol.asyncIterator]();

  try {
    for (;;) {
      let step: IteratorResult<
        { records: NativeDiscoverRecord[] },
        NativeDiscoverSummary
      >;
      try {
        step = await iterator.next();
      } catch (error) {
        failure = error;
        break;
      }
      if (step.done) {
        summary = step.value;
        finished = true;
        break;
      }

      context.status.phase = "indexing";
      context.emitProgress();
      await applyNativeBatch(
        context,
        step.value.records,
        normalizedRoot,
        lastScannedAt,
        seenPaths,
        metadataQueue,
        arrivals,
      );
      batchesApplied += 1;
      recordsApplied += step.value.records.length;
      await yieldToEventLoop();
    }
  } finally {
    if (!finished) {
      try {
        await iterator.return?.(undefined as never);
      } catch {
        // The sidecar is already gone; the original error wins.
      }
    }
  }

  const nativeMs = performance.now() - startedAt;

  if (failure) {
    const reason = failureReason(failure);
    controller.disable(reason);
    if (batchesApplied === 0) {
      logNative(controller, {
        outcome: "fallback",
        reason,
        root: normalizedRoot,
        protocol: 1,
        records: 0,
        statErrors: 0,
        walkErrors: observedWalkErrors,
        nativeMs: Math.round(nativeMs),
        parseMs: 0,
        batches: 0,
      });
      return discoverRootWithNode(
        context,
        normalizedRoot,
        lastScannedAt,
        seenPaths,
        metadataQueue,
        arrivals,
      );
    }

    discoveryFailed = true;
    context.incrementScanErrors();
    logNative(controller, {
      outcome: "aborted",
      reason,
      root: normalizedRoot,
      protocol: 1,
      records: recordsApplied,
      statErrors: 0,
      walkErrors: observedWalkErrors,
      nativeMs: Math.round(nativeMs),
      parseMs: 0,
      batches: batchesApplied,
    });
    return false;
  }

  if (!summary) {
    const reason = "missing_summary";
    controller.disable(reason);
    if (batchesApplied === 0) {
      logNative(controller, {
        outcome: "fallback",
        reason,
        root: normalizedRoot,
        protocol: 1,
        records: 0,
        statErrors: 0,
        walkErrors: observedWalkErrors,
        nativeMs: Math.round(nativeMs),
        parseMs: 0,
        batches: 0,
      });
      return discoverRootWithNode(
        context,
        normalizedRoot,
        lastScannedAt,
        seenPaths,
        metadataQueue,
        arrivals,
      );
    }
    discoveryFailed = true;
    context.incrementScanErrors();
    logNative(controller, {
      outcome: "aborted",
      reason,
      root: normalizedRoot,
      protocol: 1,
      records: recordsApplied,
      statErrors: 0,
      walkErrors: observedWalkErrors,
      nativeMs: Math.round(nativeMs),
      parseMs: 0,
      batches: batchesApplied,
    });
    return false;
  }

  // `E` detail lines are capped at 100 while `Z` counts every walk problem.
  // Account for the hidden tail so `errors` matches the Node oracle exactly.
  if (summary.walkErrors > observedWalkErrors) {
    context.incrementScanErrors(summary.walkErrors - observedWalkErrors);
  }

  if (summary.status === "failed" || summary.dirErrors > 0) {
    discoveryFailed = true;
    // A failed root must hurt the scan even if every detail E line was capped
    // and the sidecar (incorrectly) reported no walk errors at all.
    if (summary.walkErrors === 0 && observedWalkErrors === 0) {
      context.incrementScanErrors();
    }
  }

  const timings = summary as NativeDiscoverSummaryWithTimings;
  logNative(controller, {
    outcome: "used",
    reason: summary.status,
    root: normalizedRoot,
    protocol: 1,
    records: summary.records,
    statErrors: summary.statErrors,
    walkErrors: summary.walkErrors,
    nativeMs: Math.round(timings.nativeMs ?? nativeMs),
    parseMs: Math.round(timings.parseMs ?? 0),
    batches: batchesApplied,
  });

  return !discoveryFailed;
}

function seenRelPaths(records: readonly NativeDiscoverRecord[]): Set<string> {
  const seen = new Set<string>();
  for (const record of records) {
    if (record.kind === "seen") seen.add(record.relPath);
  }
  return seen;
}

function sameSet(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) return false;
  for (const value of left) {
    if (!right.has(value)) return false;
  }
  return true;
}

/** Independent Node walk used only to verify native output in shadow mode. */
async function collectNodeOracle(
  context: ScanPhaseContext,
  normalizedRoot: string,
): Promise<NativeDiscoverRecord[]> {
  const records: NativeDiscoverRecord[] = [];
  for await (const batch of context.fs.streamAudioFileBatches(normalizedRoot, {
    batchSize: DISCOVERY_BATCH_SIZE,
  })) {
    const results = await mapConcurrent(batch, 32, async (filePath) => {
      try {
        return { filePath, stats: await context.fs.stat(filePath) };
      } catch {
        return { filePath, stats: null };
      }
    });
    for (const result of results) {
      const relPath = path
        .relative(normalizedRoot, result.filePath)
        .replace(/\\/g, "/");
      if (!result.stats) {
        records.push({ kind: "seen", relPath });
      } else {
        records.push({
          kind: "file",
          relPath,
          size: result.stats.size,
          mtimeMs: Math.trunc(result.stats.mtimeMs),
        });
      }
    }
  }
  return records;
}

/**
 * Shadow mode: collect native output, apply the Node walk (the oracle
 * behaviour), then compare aggregate hashes and the S set. Native never
 * writes anything and a shadow failure only logs.
 */
async function discoverRootInShadow(
  context: ScanPhaseContext,
  controller: NativeDiscoverController,
  normalizedRoot: string,
  lastScannedAt: string,
  seenPaths: Set<string>,
  metadataQueue: ReturnType<typeof createMetadataQueue>,
  arrivals: string[],
): Promise<boolean> {
  const nativeRecords: NativeDiscoverRecord[] = [];
  let nativeSummary: NativeDiscoverSummary | null = null;
  let nativeFailure: unknown = null;
  let finished = false;
  let batchesCollected = 0;
  const startedAt = performance.now();
  const iterator = controller
    .stream(normalizedRoot, {
      batchSize: DISCOVERY_BATCH_SIZE,
      maxDepth: NATIVE_MAX_DEPTH,
      extensions: nativeDiscoverExtensions(),
    })
    [Symbol.asyncIterator]();

  try {
    for (;;) {
      let step: IteratorResult<
        { records: NativeDiscoverRecord[] },
        NativeDiscoverSummary
      >;
      try {
        step = await iterator.next();
      } catch (error) {
        nativeFailure = error;
        break;
      }
      if (step.done) {
        nativeSummary = step.value;
        finished = true;
        break;
      }
      nativeRecords.push(...step.value.records);
      batchesCollected += 1;
      await yieldToEventLoop();
    }
  } finally {
    if (!finished) {
      try {
        await iterator.return?.(undefined as never);
      } catch {
        // Shadow failures never affect the scan.
      }
    }
  }

  const nativeMs = performance.now() - startedAt;
  const healthy = await discoverRootWithNode(
    context,
    normalizedRoot,
    lastScannedAt,
    seenPaths,
    metadataQueue,
    arrivals,
  );

  if (nativeFailure || !nativeSummary) {
    logNative(controller, {
      outcome: "shadow",
      reason: nativeFailure ? failureReason(nativeFailure) : "missing_summary",
      root: normalizedRoot,
      protocol: 1,
      records: nativeRecords.length,
      statErrors: 0,
      walkErrors: 0,
      nativeMs: Math.round(nativeMs),
      parseMs: 0,
      batches: batchesCollected,
      mismatch: 1,
    });
    return healthy;
  }

  try {
    const oracleRecords = await collectNodeOracle(context, normalizedRoot);
    const nativeHash = canonicalNativeRecordsHash(nativeRecords);
    const oracleHash = canonicalNativeRecordsHash(oracleRecords);
    const seenMismatch = !sameSet(
      seenRelPaths(nativeRecords),
      seenRelPaths(oracleRecords),
    );
    const mismatch = nativeHash !== oracleHash || seenMismatch;
    logNative(controller, {
      outcome: "shadow",
      reason: mismatch ? "mismatch" : "ok",
      root: normalizedRoot,
      protocol: 1,
      records: nativeRecords.length,
      statErrors: nativeSummary.statErrors,
      walkErrors: nativeSummary.walkErrors,
      oracleRecords: oracleRecords.length,
      seenMismatch: seenMismatch ? 1 : 0,
      mismatch: mismatch ? 1 : 0,
      nativeMs: Math.round(nativeMs),
      parseMs: 0,
      batches: batchesCollected,
    });
  } catch (error) {
    logNative(controller, {
      outcome: "shadow",
      reason: `oracle_failed:${failureReason(error)}`,
      root: normalizedRoot,
      protocol: 1,
      records: nativeRecords.length,
      statErrors: nativeSummary.statErrors,
      walkErrors: nativeSummary.walkErrors,
      nativeMs: Math.round(nativeMs),
      parseMs: 0,
      batches: batchesCollected,
      mismatch: 1,
    });
  }

  return healthy;
}

export async function discoverRoots(context: ScanPhaseContext, libraryRoots: string[], lastScannedAt: string, seenPaths: Set<string>, metadataQueue: ReturnType<typeof createMetadataQueue>, arrivals: string[]) {
  const healthyRoots = new Set<string>();
      for (const libraryRoot of libraryRoots) {
        context.status.phase = "validating";
        context.emitProgress();
        const validation = await validateLibraryRoot(libraryRoot, context.fs);
        if (!validation.valid || !validation.normalizedPath) {
          context.incrementScanErrors();
          continue;
        }

        const normalizedRoot = validation.normalizedPath;
        context.status.phase = "discovering";
        context.emitProgress();

        const controller = context.nativeDiscover;
        let healthy: boolean;

        if (controller.mode === "off") {
          healthy = await discoverRootWithNode(
            context,
            normalizedRoot,
            lastScannedAt,
            seenPaths,
            metadataQueue,
            arrivals,
          );
        } else if (controller.mode === "shadow") {
          if (controller.enabledFor(normalizedRoot)) {
            healthy = await discoverRootInShadow(
              context,
              controller,
              normalizedRoot,
              lastScannedAt,
              seenPaths,
              metadataQueue,
              arrivals,
            );
          } else {
            logNative(controller, {
              outcome: "fallback",
              reason: notEnabledReason(controller, normalizedRoot),
              root: normalizedRoot,
              protocol: 1,
              records: 0,
              statErrors: 0,
              walkErrors: 0,
              nativeMs: 0,
              parseMs: 0,
              batches: 0,
            });
            healthy = await discoverRootWithNode(
              context,
              normalizedRoot,
              lastScannedAt,
              seenPaths,
              metadataQueue,
              arrivals,
            );
          }
        } else if (controller.enabledFor(normalizedRoot)) {
          healthy = await discoverRootWithNative(
            context,
            controller,
            normalizedRoot,
            lastScannedAt,
            seenPaths,
            metadataQueue,
            arrivals,
          );
        } else {
          logNative(controller, {
            outcome: "fallback",
            reason: notEnabledReason(controller, normalizedRoot),
            root: normalizedRoot,
            protocol: 1,
            records: 0,
            statErrors: 0,
            walkErrors: 0,
            nativeMs: 0,
            parseMs: 0,
            batches: 0,
          });
          healthy = await discoverRootWithNode(
            context,
            normalizedRoot,
            lastScannedAt,
            seenPaths,
            metadataQueue,
            arrivals,
          );
        }

        if (healthy) healthyRoots.add(normalizedRoot);
      }

  return healthyRoots;
}
