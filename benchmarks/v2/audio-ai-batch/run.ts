/**
 * audio-ai-batch: CLAP audio tagging throughput.
 *
 * Baseline is the shipped transformers.js backend, one clip at a time.
 * Candidates are batched audio-tower inference, a worker_threads pool of the
 * shipped backend, and native ONNX Runtime only if it is already installed.
 *
 * Every available arm runs the same decodes and produces one normalized
 * embedding per clip; candidates are accepted by cosine similarity to the
 * baseline embeddings, never by hash equality (batch kernels differ in the
 * last bits). See README.md for the exact contract.
 */
import { readdir, rm, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { Worker } from "node:worker_threads";

import { createClapBackend } from "../../../src/lib/audio-analysis/clap-backend";
import { ensureDir, directoryStats, pathExists, runFfmpeg, writePcm16Wav } from "../lib/fixtures";
import {
  hashJson,
  median,
  numberFlag,
  parseArgs,
  round,
  runMeasured,
  stringFlag,
  summaryLine,
  unavailableResult,
  writeResults,
  type BenchResult,
  type MeasureOptions,
} from "../lib/harness";
import { fixtureRoot, modelsDir, repoRoot, resultsRoot } from "../lib/production";

import { CLAP_SAMPLE_RATE, isMp3, loadClipSamples } from "./samples";

const BENCHMARK = "audio-ai-batch";
const MODEL_ID = "clap-htsat-unfused";
const PARITY_THRESHOLD = 0.999;
const EMBEDDING_ROUND_DIGITS = 5;
const DURATIONS = [1, 5, 10] as const;

const args = parseArgs();
const clips = Math.max(1, Math.floor(numberFlag(args, "clips", 20)));
const runs = Math.max(1, Math.floor(numberFlag(args, "runs", 3)));
const warmup = Math.max(0, Math.floor(numberFlag(args, "warmup", 1)));
const batchSize = Math.max(1, Math.floor(numberFlag(args, "batch", 8)));
const targetWorkers = Math.max(1, Math.floor(numberFlag(args, "workers", 8)));
const outDir = stringFlag(args, "out", resultsRoot());
const fixtures = fixtureRoot(BENCHMARK);
const modelDir = path.join(modelsDir(), MODEL_ID);
const modelFile = path.join(modelDir, "onnx", "audio_model_quantized.onnx");

type FixturePlan = { file: string; duration: number; format: "wav" | "mp3" };
type Stats = { decodeMs: number; inferenceMs: number };

type ArmOutput = {
  embeddings: Float32Array[];
  stats: Stats[];
  modelLoadMs: number;
};

// ---------------------------------------------------------------- fixtures

function fixturePlan(count: number): FixturePlan[] {
  const plan: FixturePlan[] = [];
  for (let index = 0; index < count; index += 1) {
    const duration = DURATIONS[index % DURATIONS.length]!;
    // 10 s stays WAV: an MP3 could decode past the window and trigger CLAP's
    // random crop, which would make the output hash unstable.
    const format: FixturePlan["format"] = index % 4 === 3 && duration !== 10 ? "mp3" : "wav";
    const stem = `clip-${String(index).padStart(2, "0")}-${duration}s`;
    plan.push({ file: `${stem}.${format}`, duration, format });
  }
  return plan;
}

async function ensureFixtures(directory: string, plan: FixturePlan[]): Promise<void> {
  const expected = plan.map((entry) => entry.file);
  const existing = await pathExists(directory);
  if (existing) {
    const names = await readdir(directory);
    const sameSet =
      names.length === expected.length && expected.every((name) => names.includes(name));
    if (sameSet && (await Promise.all(expected.map((name) => pathExists(path.join(directory, name))))).every(Boolean)) {
      return;
    }
    await rm(directory, { recursive: true, force: true });
  }
  await ensureDir(directory);
  for (let index = 0; index < plan.length; index += 1) {
    const entry = plan[index]!;
    const seed = `${BENCHMARK}:${index}:${entry.duration}`;
    if (entry.format === "wav") {
      await writePcm16Wav(path.join(directory, entry.file), {
        seconds: entry.duration,
        sampleRate: 48_000,
        channels: 1,
        seed,
        frequency: 180 + ((index * 53) % 640),
      });
      continue;
    }
    const source = path.join(directory, `clip-${String(index).padStart(2, "0")}-${entry.duration}s.src.wav`);
    await writePcm16Wav(source, {
      seconds: entry.duration,
      sampleRate: 48_000,
      channels: 1,
      seed,
      frequency: 180 + ((index * 53) % 640),
    });
    runFfmpeg([
      "-i",
      source,
      "-map_metadata",
      "-1",
      "-codec:a",
      "libmp3lame",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-ac",
      "1",
      path.join(directory, entry.file),
    ]);
    await unlink(source);
  }
}

// ---------------------------------------------------------------- math / hashes

function normalize(vector: Float32Array): Float32Array {
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (norm === 0) return vector;
  const out = new Float32Array(vector.length);
  for (let index = 0; index < vector.length; index += 1) out[index] = vector[index]! / norm;
  return out;
}

function cosine(left: Float32Array, right: Float32Array): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    dot += left[index]! * right[index]!;
    leftNorm += left[index]! * left[index]!;
    rightNorm += right[index]! * right[index]!;
  }
  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

function embeddingsHash(files: readonly string[], embeddings: readonly Float32Array[]): string {
  return hashJson(
    embeddings.map((vector, index) => ({
      clip: path.basename(files[index] ?? String(index)),
      vec: Array.from(vector, (value) => round(value, EMBEDDING_ROUND_DIGITS)),
    })),
  );
}

function assertOneEmbeddingPerClip(files: readonly string[], embeddings: readonly Float32Array[]): void {
  if (embeddings.length !== files.length) {
    throw new Error(`expected ${files.length} embeddings, produced ${embeddings.length}`);
  }
  for (let index = 0; index < embeddings.length; index += 1) {
    if (!embeddings[index] || embeddings[index]!.length === 0) {
      throw new Error(`clip ${path.basename(files[index] ?? String(index))} produced no embedding`);
    }
  }
}

function minCosineAgainst(files: readonly string[], candidate: readonly Float32Array[], baseline: readonly Float32Array[]): number {
  if (candidate.length !== files.length || baseline.length !== files.length) {
    throw new Error("embedding count mismatch while checking parity");
  }
  let minimum = Infinity;
  for (let index = 0; index < files.length; index += 1) {
    minimum = Math.min(minimum, cosine(candidate[index]!, baseline[index]!));
  }
  return minimum;
}

function statMedian(stats: readonly Stats[], key: keyof Stats): number {
  return median(stats.map((entry) => entry[key])) ?? 0;
}

// ---------------------------------------------------------------- options

function measureOptions(
  language: string,
  implementation: string,
  role: MeasureOptions["role"],
  fixture: MeasureOptions["fixture"],
  extraNotes: string[] = [],
): MeasureOptions {
  return {
    benchmark: BENCHMARK,
    language,
    implementation,
    fixture,
    warmup,
    runs,
    role,
    baseline: role === "candidate" ? "serial" : null,
    subject: `CLAP tagging, ${clips} clips (1/5/10 s)`,
    notes: extraNotes,
  };
}

function finishAvailable(
  result: BenchResult,
  output: Pick<ArmOutput, "stats" | "modelLoadMs">,
  files: readonly string[],
  extraNotes: string[] = [],
): BenchResult {
  const decodedViaFfmpeg = files.filter(isMp3).length;
  result.notes.push(
    `phase:modelLoad=${round(output.modelLoadMs, 1)}`,
    `phase:decode=${round(statMedian(output.stats, "decodeMs"), 1)}`,
    `phase:inference=${round(statMedian(output.stats, "inferenceMs"), 1)}`,
    `decodePath=ffmpeg:${decodedViaFfmpeg}/${files.length}`,
    `hashing=embeddings rounded ${EMBEDDING_ROUND_DIGITS}dp`,
    ...extraNotes,
  );
  if (result.medianMs && result.medianMs > 0) {
    result.notes.push(`clipsPerMinute=${round((files.length / result.medianMs) * 60_000, 1)}`);
  }
  return result;
}

function setParity(
  result: BenchResult,
  files: readonly string[],
  candidateEmbeddings: readonly Float32Array[],
  baselineEmbeddings: readonly Float32Array[] | null,
  batchLabel: string,
): void {
  if (!baselineEmbeddings) {
    result.parity = "unavailable";
    result.notes.push(`parity:minCosine=n/a (no baseline embeddings)`);
    result.checksum = `clips=${files.length},batch=${batchLabel},minCosine=n/a`;
    return;
  }
  const minimum = minCosineAgainst(files, candidateEmbeddings, baselineEmbeddings);
  const rounded = round(minimum, 6);
  result.parity = minimum >= PARITY_THRESHOLD ? "pass" : "fail";
  result.notes.push(`parity:threshold=${PARITY_THRESHOLD}`, `parity:minCosine=${rounded}`);
  result.checksum = `clips=${files.length},batch=${batchLabel},minCosine=${rounded}`;
}

// ---------------------------------------------------------------- serial

async function runSerialArm(fixture: MeasureOptions["fixture"], files: string[]): Promise<{ result: BenchResult; embeddings: Float32Array[] }> {
  console.log(`[serial] loading ${MODEL_ID} ...`);
  const loadStart = performance.now();
  const backend = await createClapBackend(modelDir);
  const modelLoadMs = performance.now() - loadStart;
  console.log(`[serial] model loaded in ${Math.round(modelLoadMs)} ms`);

  let embeddings: Float32Array[] = [];
  const stats: Stats[] = [];
  const result = await runMeasured(
    measureOptions("serial", "production createClapBackend (transformers.js q8), serial", "baseline", fixture),
    async (_iteration, isWarmup) => {
      const produced: Float32Array[] = [];
      let decodeMs = 0;
      let inferenceMs = 0;
      for (const file of files) {
        const decodeStart = performance.now();
        const samples = await loadClipSamples(file);
        decodeMs += performance.now() - decodeStart;
        const inferenceStart = performance.now();
        produced.push(await backend.embedAudio(samples, CLAP_SAMPLE_RATE));
        inferenceMs += performance.now() - inferenceStart;
      }
      embeddings = produced;
      if (!isWarmup) stats.push({ decodeMs, inferenceMs });
      return { outputHash: embeddingsHash(files, produced) };
    },
  );
  assertOneEmbeddingPerClip(files, embeddings);
  result.parity = "pass";
  result.notes.push(`parity:minCosine=1 (self)`);
  result.checksum = `clips=${files.length},batch=1,minCosine=1`;
  finishAvailable(result, { stats, modelLoadMs }, files);
  return { result, embeddings };
}

// ---------------------------------------------------------------- batched

type BatchRuntime = {
  processor: (audio: Float32Array) => Promise<{ input_features: { data: Float32Array; dims: number[] } }>;
  audioModel: (inputs: Record<string, unknown>) => Promise<{ audio_embeds: { data: Float32Array; dims: number[] } }>;
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
};

async function loadBatchRuntime(): Promise<BatchRuntime> {
  const transformers = (await import("@huggingface/transformers")) as unknown as {
    env: { cacheDir: string; allowRemoteModels?: boolean; allowLocalModels?: boolean };
    AutoProcessor: { from_pretrained(id: string, options?: Record<string, unknown>): Promise<BatchRuntime["processor"]> };
    ClapAudioModelWithProjection: {
      from_pretrained(id: string, options?: Record<string, unknown>): Promise<BatchRuntime["audioModel"]>;
    };
    Tensor: BatchRuntime["Tensor"];
  };
  transformers.env.cacheDir = modelDir;
  transformers.env.allowRemoteModels = false;
  transformers.env.allowLocalModels = true;
  const options = { local_files_only: true };
  const [processor, audioModel] = await Promise.all([
    transformers.AutoProcessor.from_pretrained(modelDir, options),
    transformers.ClapAudioModelWithProjection.from_pretrained(modelDir, { dtype: "q8", ...options }),
  ]);
  return { processor, audioModel, Tensor: transformers.Tensor };
}

async function embedBatch(runtime: BatchRuntime, samplesList: readonly Float32Array[]): Promise<Float32Array[]> {
  const features: Array<{ data: Float32Array; dims: number[] }> = [];
  for (const samples of samplesList) {
    const output = await runtime.processor(samples);
    features.push(output.input_features);
  }
  const first = features[0]!;
  const perClip = first.data.length;
  const data = new Float32Array(perClip * features.length);
  features.forEach((feature, index) => {
    if (feature.data.length !== perClip) throw new Error("preprocessed clip shapes differ; cannot stack a batch");
    data.set(feature.data, index * perClip);
  });
  const tensor = new runtime.Tensor("float32", data, [features.length, ...first.dims.slice(1)]);
  const output = await runtime.audioModel({ input_features: tensor });
  const dim = output.audio_embeds.dims[1] ?? 512;
  const rows: Float32Array[] = [];
  for (let row = 0; row < features.length; row += 1) {
    rows.push(normalize(output.audio_embeds.data.slice(row * dim, (row + 1) * dim)));
  }
  return rows;
}

async function runBatchedArm(
  fixture: MeasureOptions["fixture"],
  files: string[],
  baselineEmbeddings: Float32Array[] | null,
): Promise<{ result: BenchResult; embeddings: Float32Array[] }> {
  console.log(`[batched] loading processor + audio tower ...`);
  const loadStart = performance.now();
  const runtime = await loadBatchRuntime();
  const modelLoadMs = performance.now() - loadStart;
  console.log(`[batched] model loaded in ${Math.round(modelLoadMs)} ms`);

  let embeddings: Float32Array[] = [];
  const stats: Stats[] = [];
  const result = await runMeasured(
    measureOptions(
      "batched",
      `transformers.js audio tower, batch ${batchSize}`,
      "candidate",
      fixture,
    ),
    async (_iteration, isWarmup) => {
      const produced: Float32Array[] = [];
      let decodeMs = 0;
      let inferenceMs = 0;
      for (let start = 0; start < files.length; start += batchSize) {
        const slice = files.slice(start, start + batchSize);
        const samplesList: Float32Array[] = [];
        for (const file of slice) {
          const decodeStart = performance.now();
          samplesList.push(await loadClipSamples(file));
          decodeMs += performance.now() - decodeStart;
        }
        const inferenceStart = performance.now();
        produced.push(...(await embedBatch(runtime, samplesList)));
        inferenceMs += performance.now() - inferenceStart;
      }
      embeddings = produced;
      if (!isWarmup) stats.push({ decodeMs, inferenceMs });
      return { outputHash: embeddingsHash(files, produced) };
    },
  );
  assertOneEmbeddingPerClip(files, embeddings);
  setParity(result, files, embeddings, baselineEmbeddings, String(batchSize));
  finishAvailable(result, { stats, modelLoadMs }, files, [
    "parity:note=batch=1 is bit-identical to serial; batch>1 differs only in ONNX kernel reduction order (q8)",
  ]);
  return { result, embeddings };
}

// ---------------------------------------------------------------- workers

type RunResponse = {
  type: "result";
  runId: number;
  embeddings: Float32Array[];
  decodeMs: number;
  inferenceMs: number;
};

class WorkerSlot {
  readonly worker: Worker;
  readonly ready: Promise<number>;
  private nextRunId = 0;
  private readonly pending = new Map<
    number,
    { resolve: (value: RunResponse) => void; reject: (error: Error) => void }
  >();

  constructor(workerData: { modelDir: string; files: string[] }) {
    this.worker = new Worker(path.join(import.meta.dirname, "worker.ts"), {
      workerData,
      execArgv: ["--import", "tsx"],
    });
    this.ready = new Promise<number>((resolve, reject) => {
      const onMessage = (message: { type: string; loadMs?: number; error?: string }) => {
        if (message.type === "ready") {
          this.worker.off("message", onMessage);
          resolve(message.loadMs ?? 0);
        } else if (message.type === "fatal") {
          this.worker.off("message", onMessage);
          reject(new Error(message.error ?? "worker failed to load"));
        }
      };
      this.worker.on("message", onMessage);
      this.worker.once("error", reject);
      this.worker.once("exit", (code) => {
        if (code !== 0) reject(new Error(`worker exited ${code} before ready`));
      });
    });
    this.worker.on("message", (message: { type: string; runId?: number; error?: string }) => {
      if (message.type === "error") {
        const pending = this.pending.get(message.runId ?? -1);
        if (pending) {
          this.pending.delete(message.runId ?? -1);
          pending.reject(new Error(message.error ?? "worker run failed"));
        }
      } else if (message.type === "result") {
        const response = message as unknown as RunResponse;
        const pending = this.pending.get(response.runId);
        if (pending) {
          this.pending.delete(response.runId);
          pending.resolve(response);
        }
      }
    });
  }

  run(): Promise<RunResponse> {
    const runId = this.nextRunId;
    this.nextRunId += 1;
    return new Promise<RunResponse>((resolve, reject) => {
      this.pending.set(runId, { resolve, reject });
      this.worker.postMessage({ type: "run", runId });
    });
  }

  close(): void {
    for (const pending of this.pending.values()) pending.reject(new Error("worker pool closed"));
    this.pending.clear();
    this.worker.postMessage({ type: "close" });
    void this.worker.terminate();
  }
}

type Pool = {
  slots: WorkerSlot[];
  chunks: Array<{ indices: number[] }>;
  modelLoadMs: number;
  runOnce: () => Promise<{ embeddings: Float32Array[]; decodeMs: number; inferenceMs: number }>;
  close: () => void;
};

async function createPool(files: string[], workerCount: number): Promise<Pool> {
  const chunks: Array<{ indices: number[]; files: string[] }> = [];
  const base = Math.floor(files.length / workerCount);
  const remainder = files.length % workerCount;
  let cursor = 0;
  for (let worker = 0; worker < workerCount; worker += 1) {
    const size = base + (worker < remainder ? 1 : 0);
    const indices: number[] = [];
    for (let index = 0; index < size; index += 1) indices.push(cursor++);
    chunks.push({ indices, files: indices.map((index) => files[index]!) });
  }

  const loadStart = performance.now();
  const slots = chunks.map((chunk) => new WorkerSlot({ modelDir, files: chunk.files }));
  try {
    await Promise.all(slots.map((slot) => slot.ready));
  } catch (error) {
    slots.forEach((slot) => slot.close());
    throw error;
  }
  const modelLoadMs = performance.now() - loadStart;

  return {
    slots,
    chunks,
    modelLoadMs,
    async runOnce() {
      const responses = await Promise.all(slots.map((slot) => slot.run()));
      const embeddings: Float32Array[] = new Array(files.length);
      let decodeMs = 0;
      let inferenceMs = 0;
      responses.forEach((response, worker) => {
        decodeMs += response.decodeMs;
        inferenceMs += response.inferenceMs;
        const indices = chunks[worker]!.indices;
        if (response.embeddings.length !== indices.length) {
          throw new Error(
            `worker ${worker} returned ${response.embeddings.length} embeddings for ${indices.length} clips`,
          );
        }
        response.embeddings.forEach((embedding, offset) => {
          embeddings[indices[offset]!] = embedding;
        });
      });
      return { embeddings, decodeMs, inferenceMs };
    },
    close() {
      slots.forEach((slot) => slot.close());
    },
  };
}

async function runWorkersArm(
  fixture: MeasureOptions["fixture"],
  files: string[],
  workerCount: number,
  baselineEmbeddings: Float32Array[] | null,
): Promise<{ result: BenchResult; embeddings: Float32Array[] }> {
  console.log(`[workers-${workerCount}] spawning ${workerCount} workers ...`);
  const pool = await createPool(files, workerCount);
  console.log(`[workers-${workerCount}] pool ready in ${Math.round(pool.modelLoadMs)} ms`);
  let embeddings: Float32Array[] = [];
  const stats: Stats[] = [];
  try {
    const result = await runMeasured(
      measureOptions(
        `workers-${workerCount}`,
        `worker_threads pool (${workerCount}) with production backend per worker`,
        "candidate",
        fixture,
      ),
      async (_iteration, isWarmup) => {
        const output = await pool.runOnce();
        embeddings = output.embeddings;
        if (!isWarmup) stats.push({ decodeMs: output.decodeMs, inferenceMs: output.inferenceMs });
        return { outputHash: embeddingsHash(files, output.embeddings) };
      },
    );
    assertOneEmbeddingPerClip(files, embeddings);
    setParity(result, files, embeddings, baselineEmbeddings, `workers-${workerCount}`);
    finishAvailable(
      result,
      { stats, modelLoadMs: pool.modelLoadMs },
      files,
      [
        `workers=${workerCount}`,
        `workers:modelLoad=wall time until all ${workerCount} workers reported ready`,
        "workers:cpu/rss = process-wide, so worker threads are included (unlike a separate-process pool)",
        "workers:note=the serial backend already uses ORT WASM threads across the cores, so the pool shares the same total CPU budget",
      ],
    );
    return { result, embeddings };
  } finally {
    pool.close();
  }
}

// ---------------------------------------------------------------- native

async function nativeOrtUnavailable(fixture: MeasureOptions["fixture"]): Promise<BenchResult> {
  try {
    createRequire(import.meta.url)("onnxruntime-node");
  } catch {
    return unavailableResult({
      ...measureOptions("native-ort", "native ONNX Runtime audio tower", "unavailable", fixture),
      reason: "onnxruntime-node not installed (not a declared dependency; nothing was installed)",
    });
  }
  return unavailableResult({
    ...measureOptions("native-ort", "native ONNX Runtime audio tower", "unavailable", fixture),
    reason: "onnxruntime-node is importable but the native ORT arm is not implemented in this benchmark",
  });
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  console.log(
    `${BENCHMARK}: clips=${clips} runs=${runs} warmup=${warmup} batch=${batchSize} workers=${targetWorkers}`,
  );
  const plan = fixturePlan(clips);
  await ensureFixtures(fixtures, plan);
  const stats = await directoryStats(fixtures);
  if (stats.files !== clips) {
    throw new Error(`fixture directory has ${stats.files} files, expected ${clips}`);
  }
  const files = plan.map((entry) => path.join(fixtures, entry.file));
  const fixtureInfo = {
    path: path.relative(repoRoot(), fixtures).replaceAll("\\", "/"),
    files: stats.files,
    bytes: stats.bytes,
  };
  console.log(`fixture: ${fixtureInfo.path} (${fixtureInfo.files} files, ${fixtureInfo.bytes} bytes)`);

  if (!(await pathExists(modelFile))) {
    const reason = `CLAP model missing at ${modelDir} (no download attempted)`;
    const unavailable = ["serial", "batched", "native-ort", "workers-8"].map((arm) =>
      unavailableResult({
        ...measureOptions(arm, "unavailable", "unavailable", fixtureInfo),
        reason,
      }),
    );
    const written = await writeResults(outDir, unavailable);
    written.forEach((file) => console.log(`wrote ${file}`));
    unavailable.forEach((result) => console.log(summaryLine(result)));
    return;
  }

  const results: BenchResult[] = [];

  let baselineEmbeddings: Float32Array[] | null = null;
  try {
    const { result, embeddings } = await runSerialArm(fixtureInfo, files);
    baselineEmbeddings = embeddings;
    results.push(result);
    console.log(summaryLine(result));
  } catch (error) {
    const reason = `baseline failed: ${(error as Error).message}`;
    results.push(
      ...["serial", "batched", "native-ort", "workers-8"].map((arm) =>
        unavailableResult({
          ...measureOptions(arm, "unavailable", "unavailable", fixtureInfo),
          reason,
        }),
      ),
    );
    const written = await writeResults(outDir, results);
    written.forEach((file) => console.log(`wrote ${file}`));
    results.forEach((result) => console.log(summaryLine(result)));
    return;
  }

  try {
    const { result } = await runBatchedArm(fixtureInfo, files, baselineEmbeddings);
    results.push(result);
    console.log(summaryLine(result));
  } catch (error) {
    results.push(
      unavailableResult({
        ...measureOptions("batched", "transformers.js audio tower", "unavailable", fixtureInfo),
        reason: `batched inference failed: ${(error as Error).message}`,
        baseline: "serial",
      }),
    );
    console.log(summaryLine(results[results.length - 1]!));
  }

  const workerCount = Math.min(targetWorkers, clips);
  try {
    const { result } = await runWorkersArm(fixtureInfo, files, workerCount, baselineEmbeddings);
    results.push(result);
    console.log(summaryLine(result));
  } catch (error) {
    results.push(
      unavailableResult({
        ...measureOptions(
          `workers-${workerCount}`,
          "worker_threads pool",
          "unavailable",
          fixtureInfo,
        ),
        reason: `worker pool failed: ${(error as Error).message}`,
        baseline: "serial",
      }),
    );
    console.log(summaryLine(results[results.length - 1]!));
  }

  const native = await nativeOrtUnavailable(fixtureInfo);
  results.push(native);
  console.log(summaryLine(native));

  const baseline = results.find((result) => result.language === "serial");
  if (baseline?.medianMs) {
    for (const result of results) {
      if (result.role === "candidate" && result.medianMs) {
        result.speedup = round(baseline.medianMs / result.medianMs, 3);
      }
    }
  }

  const written = await writeResults(outDir, results);
  written.forEach((file) => console.log(`wrote ${file}`));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
