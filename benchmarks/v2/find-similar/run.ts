/**
 * findSimilar top-20 over 20,000 x 512-d vectors.
 *
 * The baseline is the shipped V2 embedding operations
 * (`createV2EmbeddingOperations(...).findSimilar`) backed by
 * `SqliteEmbeddingRepository`: every call re-reads all 20,000 blobs, checks
 * liveness in chunks, then scores with the shipped cosine formula.
 *
 * Candidates:
 *   cached-matrix  materialize all vectors once into one contiguous
 *                  Float32Array with precomputed norms and a live bit set,
 *                  then score warm on every call
 *   int8           quantize the cached matrix to symmetric per-vector int8
 *                  and use an integer dot product
 *
 * Usage: npx tsx benchmarks/v2/find-similar/run.ts [--runs 5] [--warmup 1] [--out DIR]
 */
import type Database from "better-sqlite3";

import {
  createV2EmbeddingOperations,
  type V2EmbeddingPorts,
  type V2EmbeddingOperations,
  type V2SimilarFile,
} from "@yard-core";

import { SqliteEmbeddingRepository } from "@/lib/database/embedding-repository";

import {
  compareToBaseline,
  hashJson,
  median,
  numberFlag,
  parseArgs,
  round,
  runMeasured,
  stringFlag,
  summaryLine,
  writeResults,
  type BenchResult,
  type MeasureOptions,
} from "../lib/harness";
import {
  openProductionDb,
  resultsRoot,
  type ProductionConnection,
} from "../lib/production";
import {
  DIM,
  MODEL,
  TARGET_FILE_ID,
  ensureFindSimilarFixture,
  type FindSimilarFixture,
} from "./fixture";

const BENCHMARK = "find-similar";
const SUBJECT = "findSimilar top-20 at 20k x 512-d";
const TOP_N = 20;
const CHECKSUM = "vectors=20000,dim=512,topN=20";
const LIVE_CHUNK = 998;

interface ArmOutput {
  outputHash: string;
  phases: Record<string, number>;
  notes?: string[];
}

interface PhaseCapture {
  readMs: number;
  liveMs: number;
}

interface FloatCache {
  fileIds: string[];
  indexById: Map<string, number>;
  vectors: Float32Array;
  norms: Float32Array;
  live: Uint8Array;
  materializeMs: number;
}

interface Int8Cache {
  fileIds: string[];
  indexById: Map<string, number>;
  vectors: Int8Array;
  scales: Float32Array;
  norms: Float32Array;
  live: Uint8Array;
  materializeMs: number;
}

function bufferBytes(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/** Parity contract: ranked ids and scores rounded to six decimals. */
function outputHashFor(ranked: readonly V2SimilarFile[]): string {
  return hashJson(
    ranked.map((entry) => ({ fileId: entry.fileId, score: round(entry.score, 6) })),
  );
}

function phaseNotes(samples: Record<string, number[]>): string[] {
  return Object.keys(samples)
    .sort()
    .map((name) => `phase:${name}=${round(median(samples[name]!) ?? 0, 1)}`);
}

/** Chunked `files` liveness read (998 bind parameters per statement). */
function readLiveIds(connection: ProductionConnection, ids: readonly string[]): string[] {
  const live: string[] = [];
  for (let start = 0; start < ids.length; start += LIVE_CHUNK) {
    const chunk = ids.slice(start, start + LIVE_CHUNK);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = connection.sqlite
      .prepare(`SELECT id FROM files WHERE id IN (${placeholders}) AND removed_at IS NULL`)
      .all(...chunk) as Array<{ id: string }>;
    for (const row of rows) live.push(row.id);
  }
  return live;
}

async function measureArm(
  options: MeasureOptions,
  work: () => ArmOutput,
): Promise<BenchResult> {
  const runs = options.runs ?? 5;
  const samples: Record<string, number[]> = {};
  return runMeasured(options, async (iteration, isWarmup) => {
    const output = await work();
    const notes = [...(output.notes ?? [])];
    if (!isWarmup) {
      for (const [name, value] of Object.entries(output.phases)) {
        (samples[name] ??= []).push(value);
      }
      if (iteration === runs - 1) notes.push(...phaseNotes(samples));
    }
    return { outputHash: output.outputHash, checksum: CHECKSUM, notes };
  });
}

function createBaseline(
  connection: ProductionConnection,
): { operations: V2EmbeddingOperations; capture: PhaseCapture } {
  const repository = new SqliteEmbeddingRepository(connection.sqlite as unknown as Database);
  const capture: PhaseCapture = { readMs: 0, liveMs: 0 };

  const ports: V2EmbeddingPorts = {
    upsert(fileId, model, dim, vec) {
      repository.upsertEmbedding(fileId, model, dim, vec);
    },
    get(fileId, model) {
      const started = performance.now();
      const row = repository.getEmbedding(fileId, model);
      capture.readMs += performance.now() - started;
      return row ? { dim: row.dim, vec: bufferBytes(row.vec) } : null;
    },
    listIds(model) {
      const started = performance.now();
      const ids = repository.listEmbeddingIds(model);
      capture.readMs += performance.now() - started;
      return ids;
    },
    list(model) {
      const started = performance.now();
      const rows = repository.listEmbeddings(model);
      capture.readMs += performance.now() - started;
      return rows.map((row) => ({
        fileId: row.fileId,
        dim: row.dim,
        vec: bufferBytes(row.vec),
      }));
    },
    removeFile(fileId) {
      repository.deleteEmbeddingsForFile(fileId);
    },
  };

  const operations = createV2EmbeddingOperations({
    extensionId: "benchmark/find-similar",
    effectivePermissions: ["embeddings:read", "embeddings:write"],
    embeddings: ports,
    liveFileIds(ids) {
      const started = performance.now();
      const live = readLiveIds(connection, ids);
      capture.liveMs += performance.now() - started;
      return live;
    },
  });

  return { operations, capture };
}

function buildFloatCache(connection: ProductionConnection): FloatCache {
  const started = performance.now();
  const rows = connection.sqlite
    .prepare(
      "SELECT file_id AS fileId, dim, vec FROM file_embeddings WHERE model = ? ORDER BY file_id ASC",
    )
    .all(MODEL) as Array<{ fileId: string; dim: number; vec: Buffer }>;

  const count = rows.length;
  const vectors = new Float32Array(count * DIM);
  const norms = new Float32Array(count);
  const fileIds: string[] = new Array<string>(count);
  const indexById = new Map<string, number>();

  for (let index = 0; index < count; index += 1) {
    const row = rows[index]!;
    if (row.dim !== DIM || row.vec.byteLength !== DIM * 4) {
      throw new Error(`unexpected vector shape at ${row.fileId}: dim=${row.dim}, bytes=${row.vec.byteLength}`);
    }
    const source = new Float32Array(row.vec.buffer, row.vec.byteOffset, DIM);
    const offset = index * DIM;
    let norm = 0;
    for (let element = 0; element < DIM; element += 1) {
      const value = source[element]!;
      vectors[offset + element] = value;
      norm += value * value;
    }
    norms[index] = norm;
    fileIds[index] = row.fileId;
    indexById.set(row.fileId, index);
  }

  const liveSet = new Set(readLiveIds(connection, fileIds));
  const live = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) {
    live[index] = liveSet.has(fileIds[index]!) ? 1 : 0;
  }

  return { fileIds, indexById, vectors, norms, live, materializeMs: performance.now() - started };
}

/** Same cosine formula as the shipped operations, over the warm cache. */
function findSimilarCached(cache: FloatCache, targetFileId: string, topN: number): V2SimilarFile[] {
  const targetIndex = cache.indexById.get(targetFileId);
  if (targetIndex === undefined) return [];
  const targetOffset = targetIndex * DIM;
  const targetNorm = cache.norms[targetIndex]!;
  const scored: V2SimilarFile[] = [];

  for (let index = 0; index < cache.fileIds.length; index += 1) {
    if (index === targetIndex || cache.live[index] !== 1) continue;
    const offset = index * DIM;
    let dot = 0;
    for (let element = 0; element < DIM; element += 1) {
      dot += cache.vectors[targetOffset + element]! * cache.vectors[offset + element]!;
    }
    const normB = cache.norms[index]!;
    scored.push({
      fileId: cache.fileIds[index]!,
      score: targetNorm === 0 || normB === 0 ? 0 : dot / (Math.sqrt(targetNorm) * Math.sqrt(normB)),
    });
  }

  scored.sort((left, right) => right.score - left.score);
  return scored.slice(0, topN);
}

function buildInt8Cache(connection: ProductionConnection): Int8Cache {
  const started = performance.now();
  const rows = connection.sqlite
    .prepare(
      "SELECT file_id AS fileId, dim, vec FROM file_embeddings WHERE model = ? ORDER BY file_id ASC",
    )
    .all(MODEL) as Array<{ fileId: string; dim: number; vec: Buffer }>;

  const count = rows.length;
  const vectors = new Int8Array(count * DIM);
  const scales = new Float32Array(count);
  const norms = new Float32Array(count);
  const fileIds: string[] = new Array<string>(count);
  const indexById = new Map<string, number>();

  for (let index = 0; index < count; index += 1) {
    const row = rows[index]!;
    if (row.dim !== DIM || row.vec.byteLength !== DIM * 4) {
      throw new Error(`unexpected vector shape at ${row.fileId}: dim=${row.dim}, bytes=${row.vec.byteLength}`);
    }
    const source = new Float32Array(row.vec.buffer, row.vec.byteOffset, DIM);
    const offset = index * DIM;
    let maxAbs = 0;
    let norm = 0;
    for (let element = 0; element < DIM; element += 1) {
      const value = source[element]!;
      const magnitude = Math.abs(value);
      if (magnitude > maxAbs) maxAbs = magnitude;
      norm += value * value;
    }
    const scale = maxAbs === 0 ? 1 : maxAbs / 127;
    for (let element = 0; element < DIM; element += 1) {
      const quantized = Math.round(source[element]! / scale);
      vectors[offset + element] = quantized < -127 ? -127 : quantized > 127 ? 127 : quantized;
    }
    scales[index] = scale;
    norms[index] = norm;
    fileIds[index] = row.fileId;
    indexById.set(row.fileId, index);
  }

  const liveSet = new Set(readLiveIds(connection, fileIds));
  const live = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) {
    live[index] = liveSet.has(fileIds[index]!) ? 1 : 0;
  }

  return { fileIds, indexById, vectors, scales, norms, live, materializeMs: performance.now() - started };
}

/** Integer dot product with per-vector scales, normalized by float norms. */
function findSimilarInt8(cache: Int8Cache, targetFileId: string, topN: number): V2SimilarFile[] {
  const targetIndex = cache.indexById.get(targetFileId);
  if (targetIndex === undefined) return [];
  const targetOffset = targetIndex * DIM;
  const targetNorm = cache.norms[targetIndex]!;
  const targetScale = cache.scales[targetIndex]!;
  const scored: V2SimilarFile[] = [];

  for (let index = 0; index < cache.fileIds.length; index += 1) {
    if (index === targetIndex || cache.live[index] !== 1) continue;
    const offset = index * DIM;
    let dot = 0;
    for (let element = 0; element < DIM; element += 1) {
      dot += cache.vectors[targetOffset + element]! * cache.vectors[offset + element]!;
    }
    const approximation = dot * targetScale * cache.scales[index]!;
    const normB = cache.norms[index]!;
    scored.push({
      fileId: cache.fileIds[index]!,
      score:
        targetNorm === 0 || normB === 0
          ? 0
          : approximation / (Math.sqrt(targetNorm) * Math.sqrt(normB)),
    });
  }

  scored.sort((left, right) => right.score - left.score);
  return scored.slice(0, topN);
}

function sameIdSet(left: readonly V2SimilarFile[], right: readonly V2SimilarFile[]): boolean {
  if (left.length !== right.length) return false;
  const ids = new Set(right.map((entry) => entry.fileId));
  return left.every((entry) => ids.has(entry.fileId));
}

function maxScoreDelta(left: readonly V2SimilarFile[], right: readonly V2SimilarFile[]): number {
  const scores = new Map(right.map((entry) => [entry.fileId, entry.score]));
  let delta = 0;
  for (const entry of left) {
    const other = scores.get(entry.fileId);
    if (other === undefined) continue;
    delta = Math.max(delta, Math.abs(entry.score - other));
  }
  return delta;
}

async function withConnection<T>(
  dbPath: string,
  work: (connection: ProductionConnection) => Promise<T> | T,
): Promise<T> {
  const connection = openProductionDb(dbPath);
  try {
    return await work(connection);
  } finally {
    connection.sqlite.close();
  }
}

async function main(): Promise<void> {
  const args = parseArgs();
  const runs = numberFlag(args, "runs", 5);
  const warmup = numberFlag(args, "warmup", 1);
  const out = stringFlag(args, "out", resultsRoot());

  if (runs < 1) throw new Error("--runs must be at least 1");
  if (warmup < 0) throw new Error("--warmup must be >= 0");

  const fixture: FindSimilarFixture = await ensureFindSimilarFixture();
  console.log(
    `fixture: ${fixture.files} files, ${fixture.vectors} vectors, ${fixture.bytes} bytes (${fixture.generated ? "generated" : "reused"})`,
  );
  console.log(`fixture: ${fixture.dbPath}`);
  console.log(`target: ${fixture.targetFileId}, topN: ${TOP_N}, model: ${MODEL}`);

  const fixtureInfo = {
    path: fixture.dbPath,
    files: fixture.files,
    bytes: fixture.bytes,
  };
  const fixtureNotes = [
    `fixture:generated=${fixture.generated}`,
    `fixture:vectors=${fixture.vectors}`,
    `fixture:dim=${DIM}`,
    `fixture:removed=${fixture.removed} (every 25th file, ${round((fixture.removed / fixture.files) * 100, 1)}%)`,
    `fixture:model=${MODEL}`,
    `fixture:target=${fixture.targetFileId} (live)`,
    "excluded:fixture generation and connection open happen before the measured window",
  ];

  const baseOptions = {
    benchmark: BENCHMARK,
    fixture: fixtureInfo,
    warmup,
    runs,
    subject: SUBJECT,
  };

  let baselineTop: V2SimilarFile[] = [];
  console.log(`\n=== baseline ===`);
  const baseline = await withConnection(fixture.dbPath, (connection) => {
    const { operations, capture } = createBaseline(connection);
    return measureArm(
      {
        ...baseOptions,
        language: "baseline",
        implementation:
          "createV2EmbeddingOperations(...).findSimilar with SqliteEmbeddingRepository ports",
        role: "baseline",
        notes: [
          ...fixtureNotes,
          "read:port.get(target) + port.list(model) re-reads all 20,000 blobs per call",
          "liveness:SELECT id FROM files WHERE id IN (...) AND removed_at IS NULL, 998 ids per query",
          "math:shipped cosineSimilarityTyped + full sort of all live candidates",
        ],
      },
      () => {
        capture.readMs = 0;
        capture.liveMs = 0;
        const started = performance.now();
        const ranked = operations.findSimilar(TARGET_FILE_ID, {
          model: MODEL,
          topN: TOP_N,
        });
        const total = performance.now() - started;
        baselineTop = ranked;
        return {
          outputHash: outputHashFor(ranked),
          phases: {
            read: capture.readMs,
            liveness: capture.liveMs,
            math: Math.max(0, total - capture.readMs - capture.liveMs),
          },
          notes: [`findSimilar:returned=${ranked.length}`],
        };
      },
    );
  });
  console.log(summaryLine(baseline));

  console.log(`\n=== cached-matrix (candidate) ===`);
  const cached = compareToBaseline(
    await withConnection(fixture.dbPath, (connection) => {
      let cache: FloatCache | null = null;
      return measureArm(
        {
          ...baseOptions,
          language: "cached-matrix",
          implementation: "one contiguous Float32Array + precomputed norms + live bit set",
          role: "candidate",
          baseline: "baseline",
          notes: [
            ...fixtureNotes,
            "read:warm runs read nothing; materialization happens during warmup",
            "liveness:warm runs use the cached live bit set",
            "math:same cosine formula over the contiguous matrix; full sort of all live candidates",
            "phase:materialize is the cold one-time materialization (outside measured runs when --warmup >= 1)",
          ],
        },
        () => {
          const warm = cache ?? (cache = buildFloatCache(connection));
          const started = performance.now();
          const ranked = findSimilarCached(warm, TARGET_FILE_ID, TOP_N);
          const math = performance.now() - started;
          return {
            outputHash: outputHashFor(ranked),
            phases: { read: 0, liveness: 0, math },
            notes: [
              `phase:materialize=${round(warm.materializeMs, 1)}`,
              `cache:vectors=${warm.fileIds.length}`,
              `cache:bytes=${warm.vectors.byteLength}`,
              `findSimilar:returned=${ranked.length}`,
            ],
          };
        },
      );
    }),
    baseline,
  );
  console.log(summaryLine(cached));

  console.log(`\n=== int8 (candidate) ===`);
  let int8IdsEqual = false;
  let int8Delta = 0;
  const int8Result = compareToBaseline(
    await withConnection(fixture.dbPath, (connection) => {
      let cache: Int8Cache | null = null;
      return measureArm(
        {
          ...baseOptions,
          language: "int8",
          implementation: "symmetric per-vector int8 matrix + integer dot product",
          role: "candidate",
          baseline: "baseline",
          notes: [
            ...fixtureNotes,
            "read:warm runs read nothing; quantization happens during warmup",
            "liveness:warm runs use the cached live bit set",
            "math:integer dot product scaled by per-vector max-abs/127, normalized by float norms",
            "parity:top-20 ids and rounded scores are hashed; approximate scores may not match the baseline",
          ],
        },
        () => {
          const warm = cache ?? (cache = buildInt8Cache(connection));
          const started = performance.now();
          const ranked = findSimilarInt8(warm, TARGET_FILE_ID, TOP_N);
          const math = performance.now() - started;
          int8IdsEqual = sameIdSet(ranked, baselineTop);
          int8Delta = maxScoreDelta(ranked, baselineTop);
          return {
            outputHash: outputHashFor(ranked),
            phases: { read: 0, liveness: 0, math },
            notes: [
              `phase:materialize=${round(warm.materializeMs, 1)}`,
              `cache:vectors=${warm.fileIds.length}`,
              `cache:bytes=${warm.vectors.byteLength}`,
              `quantization:per-vector symmetric int8, scale=max|x|/127`,
              `int8:id-set-equal=${int8IdsEqual}`,
              `int8:max-score-delta=${round(int8Delta, 6)}`,
              `findSimilar:returned=${ranked.length}`,
            ],
          };
        },
      );
    }),
    baseline,
  );
  console.log(summaryLine(int8Result));

  const results = [baseline, cached, int8Result];
  const files = await writeResults(out, results);
  for (const file of files) console.log(`wrote ${file}`);

  console.log(`\nchecksum: ${CHECKSUM}`);
  console.log(
    `parity: cached-matrix=${cached.parity}, int8=${int8Result.parity} (id-set-equal=${int8IdsEqual}, max-score-delta=${round(int8Delta, 6)})`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
