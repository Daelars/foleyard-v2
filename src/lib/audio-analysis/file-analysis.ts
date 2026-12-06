import fs from "node:fs";

import type { FileAnalysis, FileAnalysisState } from "@yard-core";

import {
  getFileAnalysisRecord,
  isStoredAnalysisFresh,
  upsertFileAnalysisRecord,
  type StoredFileAnalysis,
} from "@/lib/database/analysis-repository";

import { ANALYZER_VERSION, measureFileLoudness } from "./loudness";

/**
 * Lazy background measurement for the Dossier pane.
 *
 * A request either serves the cached row (identity = source size + mtime +
 * analyzer version) or returns `pending` and starts one measurement. The app
 * has no general background-job contract (the v2 job manager belongs to
 * extensions), so this mirrors the waveform cache instead: an in-process
 * task map, a two-slot measurement limit, and a short failure cooldown. The
 * measurement is one streaming FFmpeg process, so a slot costs no server
 * memory and holds no event-loop time. The renderer polls
 * `GET /api/analysis` until the state settles.
 */

/** Same admission bound as waveform generation: two measurements at a time. */
const MAX_CONCURRENT_ANALYSES = 2;
const FAILURE_RETRY_MS = 30_000;

let running = 0;
const waiting: Array<() => void> = [];
/** Task per file + source identity, so a changed file starts a new task. */
const pending = new Map<string, Promise<void>>();
const failures = new Map<string, { at: number; error: string }>();

export async function withAnalysisSlot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT_ANALYSES) {
    await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
  } else {
    running++;
  }
  try {
    return await work();
  } finally {
    running--;
    const next = waiting.shift();
    if (next) next();
  }
}

function taskKey(fileId: string, size: number, mtimeMs: number): string {
  return `${fileId}:${size}:${mtimeMs}:${ANALYZER_VERSION}`;
}

function toPublic(record: StoredFileAnalysis): FileAnalysis {
  return {
    fileId: record.fileId,
    samplePeakDb: record.samplePeakDb,
    truePeakDb: record.truePeakDb,
    integratedLufs: record.integratedLufs,
    durationSeconds: record.durationSeconds,
    analyzedAt: record.analyzedAt,
    analyzerVersion: record.analyzerVersion,
  };
}

function failed(error: string): FileAnalysisState {
  return { status: "failed", analysis: null, error };
}

/**
 * Read the cached measurement or start a background task. Never decodes on
 * the request path; the caller polls `pending` until it settles.
 */
export function requestFileAnalysis(options: {
  fileId: string;
  filePath: string;
  force?: boolean;
}): FileAnalysisState {
  let source: fs.Stats;
  try {
    source = fs.statSync(options.filePath);
  } catch {
    return failed("Audio file is unavailable");
  }

  const identity = {
    sourceSize: source.size,
    sourceMtimeMs: source.mtimeMs,
    analyzerVersion: ANALYZER_VERSION,
  };
  const stored = getFileAnalysisRecord(options.fileId);
  if (!options.force && isStoredAnalysisFresh(stored, identity)) {
    return { status: "ready", analysis: toPublic(stored) };
  }

  const key = taskKey(options.fileId, identity.sourceSize, identity.sourceMtimeMs);
  if (pending.has(key)) {
    return { status: "pending", analysis: null };
  }
  const failure = failures.get(key);
  if (failure && Date.now() - failure.at < FAILURE_RETRY_MS) {
    return failed(failure.error);
  }

  const task = withAnalysisSlot(async () => {
    const measurement = await measureFileLoudness(options.filePath);
    // Re-stat before persisting: a file replaced while decoding must not
    // write a measurement under the old identity.
    const after = fs.statSync(options.filePath);
    if (after.size !== identity.sourceSize || after.mtimeMs !== identity.sourceMtimeMs) {
      throw new Error("Audio file changed during analysis");
    }
    const record: StoredFileAnalysis = {
      fileId: options.fileId,
      ...identity,
      samplePeakDb: measurement.samplePeakDb,
      truePeakDb: measurement.truePeakDb,
      integratedLufs: measurement.integratedLufs,
      durationSeconds: measurement.durationSeconds,
      analyzedAt: new Date().toISOString(),
    };
    upsertFileAnalysisRecord(record);
    failures.delete(key);
  });

  pending.set(key, task);
  void task
    .catch((error: unknown) => {
      failures.set(key, {
        at: Date.now(),
        error: error instanceof Error ? error.message : "Analysis failed",
      });
    })
    .finally(() => {
      pending.delete(key);
    });

  return { status: "pending", analysis: null };
}
