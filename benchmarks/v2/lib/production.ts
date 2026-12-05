/**
 * Glue between the benchmark scripts and the shipped code. Importing the real
 * modules (rather than copying them) is what keeps "baseline" honest.
 */
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { mapConcurrent } from "@yard-core";

import { createDatabaseConnection } from "@/lib/database/connection";
import { streamAudioFileBatches } from "@/lib/scanner/filesystem";

const here = path.dirname(fileURLToPath(import.meta.url));

export function repoRoot(): string {
  return path.resolve(here, "..", "..", "..");
}

export function benchmarksRoot(): string {
  return path.join(repoRoot(), "benchmarks");
}

export function v2Root(): string {
  return path.join(benchmarksRoot(), "v2");
}

export function fixtureRoot(name: string): string {
  return path.join(v2Root(), "fixtures", name);
}

export function resultsRoot(): string {
  return process.env.FOLEYARD_BENCH_RESULTS ?? path.join(benchmarksRoot(), "results");
}

export type ProductionConnection = ReturnType<typeof createDatabaseConnection>;

/** Opens a database through the production connection (schema, indexes, FTS). */
export function openProductionDb(dbPath: string): ProductionConnection {
  return createDatabaseConnection(dbPath);
}

/** Production directory walk, including its audio-extension filter. */
export async function productionWalk(root: string): Promise<string[]> {
  const paths: string[] = [];
  for await (const batch of streamAudioFileBatches(root)) {
    paths.push(...batch);
  }
  return paths;
}

/** Production concurrent stat setting (32-way). */
export async function statAll(
  paths: readonly string[],
  concurrency = 32,
): Promise<Array<{ path: string; size: number; mtimeMs: number }>> {
  const results = await mapConcurrent(paths, concurrency, async (filePath) => {
    const stats = await stat(filePath);
    return { path: filePath, size: stats.size, mtimeMs: Math.trunc(stats.mtimeMs) };
  });
  return results;
}

export function modelsDir(): string {
  return process.env.FOLEYARD_MODELS_DIR ?? path.join(repoRoot(), "foleyard-models");
}
