/**
 * Shared measurement harness for the v2 benchmarks.
 *
 * Every benchmark writes one result file per arm in the shape the existing
 * dashboard already reads (`benchmarks/results/<arm>/<benchmark>.json`), with
 * a few optional fields added for baseline/candidate comparisons. The old
 * five benchmarks keep working because every new field is optional.
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export type Role = "baseline" | "candidate" | "unavailable";
export type Parity = "pass" | "fail" | "unavailable";

export interface RunSample {
  ms: number;
  cpuMs: number;
  rssMiB: number;
}

export interface FixtureInfo {
  path?: string;
  files?: number;
  bytes?: number;
}

export interface MachineInfo {
  os?: string;
  arch?: string;
  cpu?: string;
  runtime?: string;
}

export interface BenchResult {
  benchmark: string;
  language: string;
  implementation: string;
  runAt: string;
  machine: MachineInfo;
  fixture: FixtureInfo;
  warmup: number;
  runs: RunSample[];
  medianMs: number | null;
  p95Ms: number | null;
  outputHash: string | null;
  checksum: string | null;
  notes: string[];
  error: string | null;
  /** Optional v2 comparison fields; ignored by the original viewers. */
  role?: Role;
  baseline?: string | null;
  speedup?: number | null;
  parity?: Parity | null;
  mock?: boolean;
  unavailable?: string | null;
  subject?: string;
}

export interface MeasureOptions {
  benchmark: string;
  language: string;
  implementation: string;
  fixture: FixtureInfo;
  warmup?: number;
  runs?: number;
  notes?: string[];
  role?: Role;
  baseline?: string | null;
  subject?: string;
  runtime?: string;
}

export interface WorkOutput {
  outputHash: string;
  checksum?: string;
  notes?: string[];
  /** Extra result fields set by an arm (speedup, parity, ...). */
  extra?: Partial<BenchResult>;
}

export interface ParsedArgs {
  flags: Record<string, string | true>;
  positional: string[];
}

export function parseArgs(argv = process.argv.slice(2)): ParsedArgs {
  const flags: Record<string, string | true> = {};
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (!token.startsWith("--")) {
      positional.push(token);
      continue;
    }
    const equal = token.indexOf("=");
    if (equal !== -1) {
      flags[token.slice(2, equal)] = token.slice(equal + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[key] = next;
      index += 1;
    } else {
      flags[key] = true;
    }
  }
  return { flags, positional };
}

export function stringFlag(args: ParsedArgs, key: string, fallback: string): string {
  const value = args.flags[key];
  return typeof value === "string" ? value : fallback;
}

export function numberFlag(args: ParsedArgs, key: string, fallback: number): number {
  const value = args.flags[key];
  if (typeof value !== "string") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function boolFlag(args: ParsedArgs, key: string): boolean {
  return args.flags[key] !== undefined && args.flags[key] !== "false";
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Keep fixture paths repo-relative so result files do not leak a worktree. */
export function displayFixturePath(value: string | undefined): string | undefined {
  if (!value || !path.isAbsolute(value)) return value;
  const relative = path.relative(repoRoot, value);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return value;
  return relative.split(path.sep).join("/");
}

function displayFixture(fixture: FixtureInfo): FixtureInfo {
  return { ...fixture, path: displayFixturePath(fixture.path) };
}

export function machineInfo(runtime?: string): MachineInfo {
  const cpus = os.cpus();
  return {
    os: os.platform(),
    arch: os.arch(),
    cpu: cpus[0]?.model.trim() ?? "unknown",
    runtime: runtime ?? `node ${process.version}`,
  };
}

export function sha256(data: string | Buffer): string {
  return `sha256:${createHash("sha256").update(data).digest("hex")}`;
}

/** JSON with object keys sorted so hashes do not depend on insertion order. */
export function stableStringify(value: unknown): string {
  const visit = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(visit);
    if (input !== null && typeof input === "object") {
      const record = input as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(record).sort()) sorted[key] = visit(record[key]);
      return sorted;
    }
    return input;
  };
  return JSON.stringify(visit(value));
}

export function hashJson(value: unknown): string {
  return sha256(stableStringify(value));
}

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index] ?? null;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function sampleRun<T>(work: () => Promise<T>): Promise<{ value: T; sample: RunSample }> {
  let peakRss = process.memoryUsage.rss();
  const timer = setInterval(() => {
    peakRss = Math.max(peakRss, process.memoryUsage.rss());
  }, 2);
  timer.unref();
  const cpuStart = process.cpuUsage();
  const started = performance.now();
  try {
    const value = await work();
    const ms = performance.now() - started;
    const cpu = process.cpuUsage(cpuStart);
    peakRss = Math.max(peakRss, process.memoryUsage.rss());
    return {
      value,
      sample: {
        ms: round(ms),
        cpuMs: round((cpu.user + cpu.system) / 1000),
        rssMiB: Math.round(peakRss / (1024 * 1024)),
      },
    };
  } finally {
    clearInterval(timer);
  }
}

/**
 * Run `work` once per measured iteration after the configured warmups.
 * `work` must return a hash of the bytes it produced; a hash that changes
 * between runs is recorded as an error, never silently ignored.
 */
export async function runMeasured(
  options: MeasureOptions,
  work: (iteration: number, warmup: boolean) => Promise<WorkOutput>,
): Promise<BenchResult> {
  const warmup = options.warmup ?? 1;
  const runs = options.runs ?? 5;

  for (let index = 0; index < warmup; index += 1) {
    await work(index, true);
  }

  const samples: RunSample[] = [];
  const hashes: string[] = [];
  const checksums: string[] = [];
  const extraNotes = new Set<string>();
  for (let index = 0; index < runs; index += 1) {
    const { value, sample } = await sampleRun(() => work(index, false));
    samples.push(sample);
    hashes.push(value.outputHash);
    if (value.checksum !== undefined) checksums.push(value.checksum);
    for (const note of value.notes ?? []) extraNotes.add(note);
    if (value.extra) {
      for (const [key, extra] of Object.entries(value.extra)) {
        if (key === "notes" || key === "runs") continue;
        (options as unknown as Record<string, unknown>)[key] = extra;
      }
    }
  }

  const distinctHashes = new Set(hashes);
  const times = samples.map((sample) => sample.ms);
  return {
    benchmark: options.benchmark,
    language: options.language,
    implementation: options.implementation,
    runAt: nowIso(),
    machine: machineInfo(options.runtime),
    fixture: displayFixture(options.fixture),
    warmup,
    runs: samples,
    medianMs: median(times),
    p95Ms: percentile(times, 95),
    outputHash: hashes[hashes.length - 1] ?? null,
    checksum: checksums[checksums.length - 1] ?? null,
    notes: [...(options.notes ?? []), ...extraNotes],
    error:
      distinctHashes.size > 1
        ? `output hash changed between runs (${distinctHashes.size} distinct)`
        : null,
    role: options.role,
    baseline: options.baseline ?? null,
    speedup: null,
    parity: null,
    mock: false,
    unavailable: null,
    subject: options.subject,
  };
}

/** Fill speedup/parity from the baseline arm with the same fixture. */
export function compareToBaseline(result: BenchResult, baseline: BenchResult): BenchResult {
  result.baseline = baseline.language;
  if (result.role === "unavailable" || result.medianMs === null || baseline.medianMs === null) {
    result.speedup = null;
    result.parity = "unavailable";
    return result;
  }
  result.speedup = round(baseline.medianMs / result.medianMs, 3);
  result.parity =
    result.outputHash !== null && baseline.outputHash !== null
      ? result.outputHash === baseline.outputHash
        ? "pass"
        : "fail"
      : "unavailable";
  return result;
}

export function unavailableResult(
  options: MeasureOptions & { reason: string; baseline?: string | null },
): BenchResult {
  return {
    benchmark: options.benchmark,
    language: options.language,
    implementation: options.implementation,
    runAt: nowIso(),
    machine: machineInfo(options.runtime),
    fixture: displayFixture(options.fixture),
    warmup: 0,
    runs: [],
    medianMs: null,
    p95Ms: null,
    outputHash: null,
    checksum: null,
    notes: options.notes ?? [],
    error: `unavailable: ${options.reason}`,
    role: "unavailable",
    baseline: options.baseline ?? null,
    speedup: null,
    parity: "unavailable",
    mock: false,
    unavailable: options.reason,
    subject: options.subject,
  };
}

export function resultJson(result: BenchResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}

export function resultPath(outDir: string, result: BenchResult): string {
  return path.join(outDir, result.language, `${result.benchmark}.json`);
}

export async function writeResult(outDir: string, result: BenchResult): Promise<string> {
  const file = resultPath(outDir, result);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, resultJson(result), "utf8");
  return file;
}

export async function writeResults(outDir: string, results: readonly BenchResult[]): Promise<string[]> {
  const files: string[] = [];
  for (const result of results) files.push(await writeResult(outDir, result));
  return files;
}

/** One-line summary used by run-all and the benchmark scripts. */
export function summaryLine(result: BenchResult): string {
  if (result.role === "unavailable") {
    return `${result.benchmark}/${result.language}: unavailable (${result.unavailable ?? result.error})`;
  }
  const speedup = result.speedup == null ? "" : ` ${result.speedup.toFixed(2)}x`;
  const parity = result.parity == null ? "" : ` parity=${result.parity}`;
  return `${result.benchmark}/${result.language}: p50 ${result.medianMs?.toFixed(1) ?? "?"} ms, p95 ${
    result.p95Ms?.toFixed(1) ?? "?"
  } ms${speedup}${parity}`;
}
