/**
 * Native peaks benchmark harness.
 *
 *   bun scripts/native-peaks/benchmark.ts
 *
 * The parity gate always runs first: production Node peaks (native forced off)
 * are compared with `createNativePeaksClient` for every fixture, exactly, over
 * `supported` and all 512 peaks. Any mismatch exits nonzero before timing.
 *
 * Timed runs are strictly sequential and use `performance.now()`; never
 * `Date.now()`. One warmup pass per implementation, then at least five runs.
 *
 * TIMING HOLD (see docs/adr/native-peaks.md): do not run the default timing
 * mode until the benchmark window opens. `--help` and `--parity-only` are safe.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, open, readdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";

import {
  generateWaveformNode,
  WAVEFORM_PEAK_COUNT,
  type WaveformPeaks,
} from "../../src/lib/waveform-generator";
import { createNativePeaksClient } from "../../src/lib/native/native-peaks";
import { makeFixtures, type FixtureFormat } from "./make-fixtures";

// The production Node path must be measured with native peaks disabled.
process.env.FOLEYARD_NATIVE_PEAKS = "0";

const DEFAULT_RUNS = 5;
const MIN_RUNS = 5;
const DEFAULT_WARMUP = 1;
const DEFAULT_JSON = path.resolve("benchmarks", "native-peaks", "results.json");
const DEFAULT_BINARY = path.resolve(
  "native",
  "bin",
  "win32-x64",
  "foleyard-peaks.exe",
);

const KNOWN_FIXTURE_FILES = [
  "long-5m-stereo16.wav",
  "mono-1m-16.wav",
  "short-1m-stereo24.wav",
] as const;
const KNOWN_FIXTURE_HASH =
  "sha256:86546006c014dbbe84fb7531b7feefba67c9dccb5811a9e3ca8b024e02f395f0";

type CliOptions = {
  help: boolean;
  parityOnly: boolean;
  fixtures: string | null;
  runs: number;
  warmup: number;
  binary: string | null;
  json: string;
  keepFixtures: boolean;
};

type WavFormat = FixtureFormat;

type BenchmarkFixture = {
  name: string;
  path: string;
  bytes: number;
  sha256: string;
  format: WavFormat | null;
};

type LoadedFixtures = {
  dir: string;
  files: BenchmarkFixture[];
  knownFixtureSet: boolean;
  generated: boolean;
  cleanup: () => Promise<void>;
};

type BinaryInfo = {
  path: string;
  version: string | null;
  buildId: string | null;
  sha256: string | null;
  bytes: number | null;
  versionError: string | null;
};

type Stats = {
  runsMs: number[];
  medianMs: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
};

type RunSample = {
  perFileMs: number[];
  totalMs: number;
  outputHash: string;
};

type ImplementationSummary = {
  name: string;
  files: Array<{ name: string } & Stats>;
  total: Stats;
  outputHash: string | null;
  outputHashStable: boolean;
};

type ParityReport = {
  ok: boolean;
  diffs: string[];
  knownFixtureSet: boolean;
  knownHashes: { expected: string; node: string | null; native: string | null } | null;
  nodeHash: string | null;
  nativeHash: string | null;
};

function usage(): string {
  return `Usage: bun scripts/native-peaks/benchmark.ts [options]

Runs a parity check (Node WAV reader vs native sidecar) before any timing.

Options:
  --help, -h              Show this message and exit (no timing)
  --parity-only           Run the parity comparison only, no timing
  --fixtures <dir>        Use existing WAV fixtures instead of generating them
  --runs <n>              Timed runs per implementation (default: ${DEFAULT_RUNS}, minimum: ${MIN_RUNS})
  --warmup <n>            Warmup passes per implementation (default: ${DEFAULT_WARMUP}, minimum: 1)
  --binary <path>         Sidecar binary (default: FOLEYARD_NATIVE_PEAKS_PATH, then native/bin/win32-x64/foleyard-peaks.exe)
  --json <path>           JSON result path (default: benchmarks/native-peaks/results.json)
  --keep-fixtures         Keep generated fixtures after the run

Fixtures are generated deterministically (stereo/mono PCM24 and PCM16,
30-60 s at 48 kHz) unless --fixtures is supplied.
`;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    help: false,
    parityOnly: false,
    fixtures: null,
    runs: DEFAULT_RUNS,
    warmup: DEFAULT_WARMUP,
    binary: null,
    json: DEFAULT_JSON,
    keepFixtures: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = (): string => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[index];
    };

    switch (arg) {
      case "--help":
      case "-h":
        options.help = true;
        break;
      case "--parity-only":
        options.parityOnly = true;
        break;
      case "--fixtures":
        options.fixtures = value();
        break;
      case "--runs":
        options.runs = Number(value());
        break;
      case "--warmup":
        options.warmup = Number(value());
        break;
      case "--binary":
        options.binary = value();
        break;
      case "--json":
        options.json = value();
        break;
      case "--keep-fixtures":
        options.keepFixtures = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function validateTimingOptions(options: CliOptions): void {
  if (!Number.isInteger(options.runs) || options.runs < MIN_RUNS) {
    throw new Error(`--runs must be an integer >= ${MIN_RUNS}`);
  }
  if (!Number.isInteger(options.warmup) || options.warmup < 1) {
    throw new Error("--warmup must be an integer >= 1");
  }
}

function resolveBinary(explicit: string | null): string {
  const envOverride = process.env.FOLEYARD_NATIVE_PEAKS_PATH?.trim() || null;
  const candidates = [explicit, envOverride, DEFAULT_BINARY].filter(
    (candidate): candidate is string => Boolean(candidate),
  );

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (existsSync(resolved)) return resolved;
  }

  throw new Error(
    `Native peaks binary not found. Looked in:\n  ${candidates
      .map((candidate) => path.resolve(candidate))
      .join("\n  ")}\n` +
      "Build it with `npm run native:peaks:build` or set FOLEYARD_NATIVE_PEAKS_PATH.",
  );
}

async function describeBinary(binaryPath: string): Promise<BinaryInfo> {
  const info: BinaryInfo = {
    path: binaryPath,
    version: null,
    buildId: null,
    sha256: null,
    bytes: null,
    versionError: null,
  };

  try {
    info.bytes = (await stat(binaryPath)).size;
  } catch (error) {
    info.versionError = `stat failed: ${describeError(error)}`;
  }

  try {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(binaryPath)) hash.update(chunk);
    info.sha256 = `sha256:${hash.digest("hex")}`;
  } catch (error) {
    // The parity request will surface an unreadable binary clearly.
    info.versionError = info.versionError ?? `hash failed: ${describeError(error)}`;
  }

  try {
    const output = execFileSync(binaryPath, ["--version"], {
      encoding: "utf8",
      timeout: 10_000,
      windowsHide: true,
    }).trim();
    // foleyard-peaks 0.1.0 (protocol 1, build 6ab781e4)
    const match = /^(\S+)\s+(\S+)\s+\(protocol\s+(\d+),\s+build\s+(.+)\)$/.exec(output);
    if (match) {
      info.version = `${match[1]} ${match[2]}`;
      info.buildId = match[4].trim();
    } else {
      info.version = output || null;
    }
  } catch (error) {
    info.versionError = describeError(error);
  }

  return info;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function hashFile(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return `sha256:${hash.digest("hex")}`;
}

/** Best-effort header inspection; parity still decides correctness. */
async function inspectWav(filePath: string): Promise<WavFormat | null> {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (
      bytesRead < 44 ||
      buffer.toString("ascii", 0, 4) !== "RIFF" ||
      buffer.toString("ascii", 8, 12) !== "WAVE"
    ) {
      return null;
    }

    let channels = 0;
    let bits = 0;
    let sampleRate = 0;
    let blockAlign = 0;
    let dataBytes = 0;

    for (let offset = 12; offset + 8 <= bytesRead; ) {
      const id = buffer.toString("ascii", offset, offset + 4);
      const length = buffer.readUInt32LE(offset + 4);
      const start = offset + 8;
      if (id === "fmt " && length >= 16 && start + 16 <= bytesRead) {
        channels = buffer.readUInt16LE(start + 2);
        sampleRate = buffer.readUInt32LE(start + 4);
        blockAlign = buffer.readUInt16LE(start + 12);
        bits = buffer.readUInt16LE(start + 14);
      } else if (id === "data") {
        dataBytes = length;
      }
      offset = start + length + (length % 2);
    }

    if (!channels || !bits || !sampleRate || !blockAlign) return null;
    const frames = Math.floor(dataBytes / blockAlign);
    return {
      channels,
      bits,
      sampleRate,
      durationSeconds: frames / sampleRate,
    };
  } finally {
    await handle.close();
  }
}

function fixtureFromGenerated(file: {
  name: string;
  path: string;
  bytes: number;
  sha256: string;
  format: FixtureFormat;
}): BenchmarkFixture {
  return {
    name: file.name,
    path: file.path,
    bytes: file.bytes,
    sha256: file.sha256,
    format: file.format,
  };
}

async function loadFixturesFromDir(dir: string): Promise<LoadedFixtures> {
  const resolved = path.resolve(dir);
  const entries = await readdir(resolved, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".wav"))
    .map((entry) => entry.name)
    .sort();

  if (names.length === 0) {
    throw new Error(`No .wav fixtures found in ${resolved}`);
  }

  const knownFixtureSet =
    names.length === KNOWN_FIXTURE_FILES.length &&
    KNOWN_FIXTURE_FILES.every((name) => names.includes(name));
  const ordered = knownFixtureSet ? [...KNOWN_FIXTURE_FILES] : names;

  const files: BenchmarkFixture[] = [];
  for (const name of ordered) {
    const filePath = path.join(resolved, name);
    const info = await stat(filePath);
    files.push({
      name,
      path: filePath,
      bytes: info.size,
      sha256: await hashFile(filePath),
      format: await inspectWav(filePath),
    });
  }

  return {
    dir: resolved,
    files,
    knownFixtureSet,
    generated: false,
    cleanup: async () => {},
  };
}

async function prepareFixtures(options: CliOptions): Promise<LoadedFixtures> {
  if (options.fixtures) return loadFixturesFromDir(options.fixtures);

  const generated = await makeFixtures();
  return {
    dir: generated.dir,
    files: generated.files.map(fixtureFromGenerated),
    knownFixtureSet: false,
    generated: true,
    cleanup: generated.cleanup,
  };
}

/** f32 little-endian sha256 of every peak, files in the given order. */
function hashPeaks(peakSets: number[][]): string {
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(4);
  for (const peaks of peakSets) {
    for (const peak of peaks) {
      buffer.writeFloatLE(peak);
      hash.update(buffer);
    }
  }
  return `sha256:${hash.digest("hex")}`;
}

function comparePeakSets(
  name: string,
  node: WaveformPeaks,
  native: WaveformPeaks,
  diffs: string[],
): void {
  if (node.supported !== native.supported) {
    diffs.push(`${name}: supported ${node.supported} != ${native.supported}`);
  }
  if (
    node.peaks.length !== WAVEFORM_PEAK_COUNT ||
    native.peaks.length !== WAVEFORM_PEAK_COUNT
  ) {
    diffs.push(
      `${name}: peak counts ${node.peaks.length} and ${native.peaks.length} (expected ${WAVEFORM_PEAK_COUNT})`,
    );
    return;
  }

  let mismatches = 0;
  for (let index = 0; index < WAVEFORM_PEAK_COUNT; index += 1) {
    if (!Object.is(node.peaks[index], native.peaks[index])) {
      if (mismatches < 5) {
        diffs.push(
          `${name}: peak[${index}] node=${node.peaks[index]} native=${native.peaks[index]}`,
        );
      }
      mismatches += 1;
    }
  }
  if (mismatches > 5) {
    diffs.push(`${name}: ${mismatches - 5} more peak mismatches`);
  }
}

async function runParity(
  files: BenchmarkFixture[],
  binaryPath: string,
  knownFixtureSet: boolean,
): Promise<ParityReport> {
  const diffs: string[] = [];
  const nodeResults: WaveformPeaks[] = [];
  const nativeResults: WaveformPeaks[] = [];
  const client = createNativePeaksClient({ binaryPath });

  try {
    for (const file of files) {
      const node = await generateWaveformNode(file.path);
      nodeResults.push(node);

      let native: WaveformPeaks;
      try {
        native = await client.request(file.path);
      } catch (error) {
        diffs.push(`${file.name}: native request failed: ${describeError(error)}`);
        break;
      }

      nativeResults.push(native);
      comparePeakSets(file.name, node, native, diffs);
    }
  } finally {
    client.close();
  }

  const complete = nodeResults.length === files.length;
  const nativeComplete = nativeResults.length === files.length;
  const nodeHash = complete
    ? hashPeaks(nodeResults.map((result) => result.peaks))
    : null;
  const nativeHash = nativeComplete
    ? hashPeaks(nativeResults.map((result) => result.peaks))
    : null;

  let knownHashes: ParityReport["knownHashes"] = null;
  if (knownFixtureSet) {
    knownHashes = { expected: KNOWN_FIXTURE_HASH, node: nodeHash, native: nativeHash };
    if (nodeHash !== KNOWN_FIXTURE_HASH) {
      diffs.push(
        `known fixture Node hash ${nodeHash ?? "missing"} != ${KNOWN_FIXTURE_HASH}`,
      );
    }
    if (nativeHash !== KNOWN_FIXTURE_HASH) {
      diffs.push(
        `known fixture native hash ${nativeHash ?? "missing"} != ${KNOWN_FIXTURE_HASH}`,
      );
    }
  }

  return {
    ok: diffs.length === 0,
    diffs,
    knownFixtureSet,
    knownHashes,
    nodeHash,
    nativeHash,
  };
}

function stats(values: number[]): Stats {
  if (values.length === 0) throw new Error("Cannot compute stats for zero runs");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  // p95 as specified: sorted[ceil(0.95 * n) - 1].
  const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
  return {
    runsMs: values,
    medianMs: median,
    p95Ms: p95,
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
  };
}

function summarize(
  name: string,
  files: BenchmarkFixture[],
  samples: RunSample[],
): ImplementationSummary {
  const hashes = new Set(samples.map((sample) => sample.outputHash));
  return {
    name,
    files: files.map((file, index) => ({
      name: file.name,
      ...stats(samples.map((sample) => sample.perFileMs[index])),
    })),
    total: stats(samples.map((sample) => sample.totalMs)),
    outputHash: samples[0]?.outputHash ?? null,
    outputHashStable: hashes.size === 1,
  };
}

async function measureSequential(
  name: string,
  files: BenchmarkFixture[],
  warmup: number,
  runs: number,
  runOne: (file: BenchmarkFixture) => Promise<WaveformPeaks>,
): Promise<ImplementationSummary> {
  for (let pass = 0; pass < warmup; pass += 1) {
    for (const file of files) await runOne(file);
  }

  const samples: RunSample[] = [];
  for (let run = 0; run < runs; run += 1) {
    const perFileMs: number[] = [];
    const peaksPerFile: number[][] = [];

    for (const file of files) {
      const started = performance.now();
      const result = await runOne(file);
      perFileMs.push(performance.now() - started);
      peaksPerFile.push(result.peaks);
    }

    samples.push({
      perFileMs,
      totalMs: perFileMs.reduce((sum, value) => sum + value, 0),
      outputHash: hashPeaks(peaksPerFile),
    });
  }

  return summarize(name, files, samples);
}

type NativeStartup = {
  fixture: string;
  coldStartMs: number;
  estimatedSpawnMs: number | null;
};

async function runTimings(
  files: BenchmarkFixture[],
  binaryPath: string,
  warmup: number,
  runs: number,
): Promise<{
  node: ImplementationSummary;
  native: ImplementationSummary;
  nativeStartup: NativeStartup;
}> {
  // Production Node path first: one process, one file at a time.
  const node = await measureSequential("node", files, warmup, runs, (file) =>
    generateWaveformNode(file.path),
  );

  // Fresh native client so the spawn cost is measured, not inherited from parity.
  const client = createNativePeaksClient({ binaryPath });
  try {
    const warmFile = files.reduce((smallest, file) =>
      file.bytes <= smallest.bytes ? file : smallest,
    );

    const started = performance.now();
    await client.request(warmFile.path);
    const coldStartMs = performance.now() - started;

    const native = await measureSequential("native", files, warmup, runs, (file) =>
      client.request(file.path),
    );

    const warmStats = native.files.find((file) => file.name === warmFile.name);
    return {
      node,
      native,
      nativeStartup: {
        fixture: warmFile.name,
        coldStartMs,
        estimatedSpawnMs: warmStats
          ? Math.max(0, coldStartMs - warmStats.medianMs)
          : null,
      },
    };
  } finally {
    client.close();
  }
}

function collectEnvironment() {
  const cpus = os.cpus();
  return {
    node: process.version,
    bun: (process.versions as Record<string, string | undefined>).bun ?? null,
    platform: process.platform,
    arch: process.arch,
    os: `${os.type()} ${os.release()}`,
    cpu: cpus[0]?.model?.trim() || "unknown",
    cpuCount: cpus.length,
  };
}

function formatMs(value: number): string {
  return `${value.toFixed(2)}ms`;
}

function printStats(label: string, values: Stats): void {
  console.log(
    `  ${label.padEnd(26)} median ${formatMs(values.medianMs).padStart(11)}  ` +
      `p95 ${formatMs(values.p95Ms).padStart(11)}  ` +
      `min ${formatMs(values.minMs).padStart(11)}  ` +
      `max ${formatMs(values.maxMs).padStart(11)}`,
  );
}

function printTimingSummary(
  implementation: ImplementationSummary,
  runs: number,
): void {
  console.log(`\n${implementation.name} (${runs} sequential runs)`);
  for (const file of implementation.files) printStats(file.name, file);
  printStats("total", implementation.total);
  console.log(
    `  output ${implementation.outputHash ?? "missing"} stable=${implementation.outputHashStable}`,
  );
}

function printParity(report: ParityReport): void {
  console.log(`Parity: ${report.ok ? "OK" : "FAILED"}`);
  if (report.knownFixtureSet && report.knownHashes) {
    console.log(`  known fixture hash expected ${report.knownHashes.expected}`);
    console.log(`  known fixture hash node     ${report.knownHashes.node ?? "missing"}`);
    console.log(`  known fixture hash native   ${report.knownHashes.native ?? "missing"}`);
  } else {
    console.log(`  output hash node   ${report.nodeHash ?? "missing"}`);
    console.log(`  output hash native ${report.nativeHash ?? "missing"}`);
  }
  if (!report.ok) {
    console.error("");
    console.error(`PARITY FAILED (${report.diffs.length} differences reported)`);
    for (const diff of report.diffs) console.error(`  - ${diff}`);
  }
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }
  if (!options.parityOnly) validateTimingOptions(options);

  const binaryPath = resolveBinary(options.binary);

  console.log("Foleyard native peaks benchmark");
  console.log(`  binary    ${binaryPath}`);

  const binary = await describeBinary(binaryPath);
  console.log(
    `  build     ${binary.version ?? "unknown"}` +
      (binary.buildId ? ` (build ${binary.buildId})` : "") +
      (binary.versionError ? ` [${binary.versionError}]` : ""),
  );

  let fixtures: LoadedFixtures | null = null;
  try {
    fixtures = await prepareFixtures(options);
    console.log(
      `  fixtures  ${fixtures.dir} (${fixtures.files.length} WAVs${
        fixtures.generated ? ", generated" : ""
      })`,
    );

    const parity = await runParity(
      fixtures.files,
      binaryPath,
      fixtures.knownFixtureSet,
    );
    printParity(parity);
    if (!parity.ok) {
      console.error("\nTiming skipped: parity must pass first.");
      return 1;
    }

    if (options.parityOnly) {
      console.log("\nParity-only mode: timing skipped.");
      return 0;
    }

    const startedAt = new Date().toISOString();
    const timing = await runTimings(
      fixtures.files,
      binaryPath,
      options.warmup,
      options.runs,
    );

    printTimingSummary(timing.node, options.runs);
    printTimingSummary(timing.native, options.runs);
    console.log(
      `\nNative cold start (${timing.nativeStartup.fixture}): ` +
        `${formatMs(timing.nativeStartup.coldStartMs)}` +
        (timing.nativeStartup.estimatedSpawnMs !== null
          ? `, estimated spawn ${formatMs(timing.nativeStartup.estimatedSpawnMs)}`
          : ""),
    );

    const nodeMedian = timing.node.total.medianMs;
    const nativeMedian = timing.native.total.medianMs;
    if (nativeMedian > 0) {
      console.log(`Total median speedup: ${(nodeMedian / nativeMedian).toFixed(2)}x`);
    }

    const report = {
      generatedAt: startedAt,
      implementations: ["node", "native"],
      environment: collectEnvironment(),
      binary,
      fixtures: fixtures.files.map((file) => ({
        name: file.name,
        path: file.path,
        bytes: file.bytes,
        sha256: file.sha256,
        format: file.format,
      })),
      knownFixtureSet: fixtures.knownFixtureSet,
      parityOk: parity.ok,
      warmup: options.warmup,
      runs: options.runs,
      nativeStartup: timing.nativeStartup,
      timing: {
        node: timing.node,
        native: timing.native,
      },
    };

    const jsonPath = path.resolve(options.json);
    await mkdir(path.dirname(jsonPath), { recursive: true });
    await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`\nJSON written to ${jsonPath}`);

    return timing.node.outputHashStable && timing.native.outputHashStable ? 0 : 1;
  } finally {
    if (fixtures?.generated && !options.keepFixtures) {
      await fixtures.cleanup();
    }
  }
}

void main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(describeError(error));
    process.exitCode = 1;
  });
