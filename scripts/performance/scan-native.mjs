#!/usr/bin/env node
// End-to-end discovery benchmark through the production ScanRunner.
//
//   node scripts/performance/scan-native.mjs            # full report
//   node scripts/performance/scan-native.mjs --quick    # smoke only
//
// Variants: Node walker (flag off) and native sidecar (flag on). Both use the
// real SqliteAudioFileRepository, createDatabaseConnection and extractMetadata,
// the same 500-record discovery batch and the same metadata queue settings.
//
// This is a warm-cache benchmark: OS caches are not flushed between runs. It is
// NOT a cold-cache measurement. Timed runs must be globally serialized by the
// orchestrator; this script itself runs every scan sequentially, never two
// variants at once.
//
// Raw JSON is written to perf/native-discover/raw/scan-e2e.json (quick runs go
// to scan-e2e-quick.json so a smoke run cannot overwrite the report).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const MAKE_FIXTURE = path.join(REPO_ROOT, "scripts", "native-discover", "make-fixture.mjs");
const DEFAULT_FIXTURES_ROOT = path.join(REPO_ROOT, "benchmarks", "native-discover");
const DEFAULT_OUT = path.join(REPO_ROOT, "perf", "native-discover", "raw", "scan-e2e.json");
const QUICK_OUT = path.join(REPO_ROOT, "perf", "native-discover", "raw", "scan-e2e-quick.json");
const DISCOVERY_BATCH_SIZE = 500;
const METADATA_CONCURRENCY = 16;
const METADATA_CAPACITY = 500;

function usage() {
  return `Usage: node scripts/performance/scan-native.mjs [options]

Options:
  --quick               Smoke run (small fixtures, 1 warmup + 1 measured)
  --runs <n>            Measured runs per variant (default: 5; quick: 1)
  --binary <path>       Sidecar binary (default: env or native/bin/win32-x64)
  --fixtures-root <dir> Fixture root (default: benchmarks/native-discover)
  --out <file>          Raw JSON output (default: ${DEFAULT_OUT})
  --keep-dbs            Keep per-run SQLite files
  --help                Show this message

Full fixtures: sharded 20,000 files (40% WAV) and flat 10,000 files.
Scenarios: new index (empty database) and unchanged rescan (Node-seeded baseline
copied for every run). The full run is serialized: never start another timed
process while it runs.
`;
}

function parseArgs(argv) {
  const options = {
    quick: false,
    runs: null,
    binary: null,
    fixturesRoot: DEFAULT_FIXTURES_ROOT,
    out: null,
    keepDbs: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[index];
    };
    switch (arg) {
      case "--quick": options.quick = true; break;
      case "--runs": options.runs = Number(value()); break;
      case "--binary": options.binary = value(); break;
      case "--fixtures-root": options.fixturesRoot = value(); break;
      case "--out": options.out = value(); break;
      case "--keep-dbs": options.keepDbs = true; break;
      case "--help": case "-h": options.help = true; break;
      default: throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (options.help) return options;
  if (options.runs !== null && (!Number.isInteger(options.runs) || options.runs < 1)) {
    throw new Error("--runs must be a positive integer");
  }
  options.fixturesRoot = path.resolve(options.fixturesRoot);
  options.out = path.resolve(options.out ?? (options.quick ? QUICK_OUT : DEFAULT_OUT));
  return options;
}

function resolveBinary(explicit) {
  const candidates = [
    explicit,
    process.env.FOLEYARD_NATIVE_DISCOVER_PATH,
    path.join(REPO_ROOT, "native", "bin", "win32-x64", "foleyard-discover.exe"),
    path.join(REPO_ROOT, "native", "foleyard-discover", "target", "release", "foleyard-discover.exe"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) return resolved;
  }
  throw new Error(
    `Sidecar binary not found. Looked in:\n  ${candidates.join("\n  ")}\n` +
      "Build it with `node scripts/native-discover/build.cjs` or set FOLEYARD_NATIVE_DISCOVER_PATH.",
  );
}

function bunExecutable() {
  if (process.platform === "win32") {
    const candidate = path.join(process.env.APPDATA ?? "", "npm", "node_modules", "bun", "bin", "bun.exe");
    if (fs.existsSync(candidate)) return candidate;
  }
  return "bun";
}

async function buildGeneratedEntry() {
  const generatedDir = path.join(DEFAULT_FIXTURES_ROOT, "scan-native-generated");
  await fsp.mkdir(generatedDir, { recursive: true });
  const entry = path.join(generatedDir, "entry.ts");
  const output = path.join(generatedDir, "production.mjs");
  await fsp.writeFile(
    entry,
    `// Generated by scripts/performance/scan-native.mjs.
export { ScanRunner } from ${JSON.stringify(path.relative(generatedDir, path.join(REPO_ROOT, "src/lib/scanner/scan-runner.ts")).replaceAll("\\", "/"))};
export { RealFileSystemSeam } from ${JSON.stringify(path.relative(generatedDir, path.join(REPO_ROOT, "src/lib/scanner/filesystem.ts")).replaceAll("\\", "/"))};
export { extractMetadata } from ${JSON.stringify(path.relative(generatedDir, path.join(REPO_ROOT, "src/lib/metadata.ts")).replaceAll("\\", "/"))};
export { createDatabaseConnection } from ${JSON.stringify(path.relative(generatedDir, path.join(REPO_ROOT, "src/lib/database/connection.ts")).replaceAll("\\", "/"))};
export { SqliteAudioFileRepository } from ${JSON.stringify(path.relative(generatedDir, path.join(REPO_ROOT, "src/lib/database/file-repository.ts")).replaceAll("\\", "/"))};
export { createNativeDiscoverController, createNativeDiscoverSource } from ${JSON.stringify(path.relative(generatedDir, path.join(REPO_ROOT, "src/lib/scanner/native-discover.ts")).replaceAll("\\", "/"))};
`,
    "utf8",
  );
  const build = spawnSync(
    bunExecutable(),
    [
      "build",
      entry,
      "--target=node",
      "--external=better-sqlite3",
      "--external=drizzle-orm",
      "--external=music-metadata",
      "--external=ffmpeg-static",
      "--external=uuid",
      `--outfile=${output}`,
    ],
    { encoding: "utf8", windowsHide: true, cwd: REPO_ROOT },
  );
  if (build.status !== 0) {
    throw new Error(`bun build failed: ${(build.error ?? build.stderr ?? build.stdout ?? "").toString()}`);
  }
  return pathToFileURL(output).href;
}

function median(samples) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// The report convention is p95 = max of the measured samples (five runs).
function p95(samples) {
  if (samples.length === 0) return null;
  return Math.max(...samples);
}

function round(value, digits = 2) {
  return value === null || value === undefined ? null : Number(value.toFixed(digits));
}

function summarizeSamples(samples) {
  return {
    median: round(median(samples)),
    p95: round(p95(samples)),
    min: round(samples.length ? Math.min(...samples) : null),
    max: round(samples.length ? Math.max(...samples) : null),
    samples: samples.map((value) => round(value)),
  };
}

function ensureFixture(root, options) {
  const manifestPath = path.join(root, "fixture.json");
  const expected = {
    requestedFiles: options.files,
    layout: options.layout,
    audioRatio: options.audioRatio,
    seed: options.seed,
    edgeCases: false,
  };
  if (fs.existsSync(manifestPath)) {
    const existing = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (
      existing.requestedFiles === expected.requestedFiles &&
      existing.layout === expected.layout &&
      existing.audioRatio === expected.audioRatio &&
      existing.seed === expected.seed &&
      existing.edgeCases === false &&
      fs.existsSync(existing.root)
    ) {
      return existing;
    }
  }

  console.log(`Generating fixture ${root} (${options.files} files, ${options.layout})...`);
  const result = spawnSync(
    process.execPath,
    [
      MAKE_FIXTURE,
      "--out", root,
      "--files", String(options.files),
      "--layout", options.layout,
      "--audio-ratio", String(options.audioRatio),
      "--seed", String(options.seed),
      "--no-edge-cases",
      "--force",
      "--quiet",
    ],
    { encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0) {
    throw new Error(`make-fixture failed: ${(result.stderr || result.stdout || "").trim()}`);
  }
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

function copyDatabase(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  for (const suffix of ["", "-wal", "-shm"]) {
    const source = `${from}${suffix}`;
    const target = `${to}${suffix}`;
    if (fs.existsSync(target)) fs.rmSync(target, { force: true });
    if (fs.existsSync(source)) fs.copyFileSync(source, target);
  }
}

function removeDatabase(dbPath) {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    } catch {
      // Best effort; the scratch directory is disposable.
    }
  }
}

function databaseChecksum(sqlite) {
  const rows = sqlite
    .prepare("SELECT path, file_size, mtime_ms FROM files WHERE removed_at IS NULL")
    .all();
  rows.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const hash = createHash("sha256");
  for (const row of rows) {
    hash.update(`${row.path}\t${row.file_size ?? 0}\t${row.mtime_ms ?? 0}\n`);
  }
  const counts = sqlite
    .prepare(
      "SELECT COUNT(*) AS total, " +
        "SUM(CASE WHEN removed_at IS NULL THEN 1 ELSE 0 END) AS active, " +
        "SUM(CASE WHEN removed_at IS NOT NULL THEN 1 ELSE 0 END) AS removed, " +
        "SUM(CASE WHEN removed_at IS NULL THEN file_size ELSE 0 END) AS activeBytes " +
        "FROM files",
    )
    .get();
  return {
    checksum: hash.digest("hex"),
    rows: rows.length,
    counts: {
      total: Number(counts.total ?? 0),
      active: Number(counts.active ?? 0),
      removed: Number(counts.removed ?? 0),
      activeBytes: Number(counts.activeBytes ?? 0),
    },
  };
}

function instrumentRepository(repository) {
  const repoMs = {};
  const calls = {};
  const instrumented = new Proxy(repository, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== "function") return value;
      return (...args) => {
        const started = performance.now();
        calls[String(key)] = (calls[String(key)] ?? 0) + 1;
        const result = value.apply(target, args);
        repoMs[String(key)] = (repoMs[String(key)] ?? 0) + (performance.now() - started);
        return result;
      };
    },
  });
  return { instrumented, repoMs, calls };
}

function progressRecorder(startedAt) {
  const phases = {};
  const state = {
    lastPhase: null,
    lastAt: startedAt,
    firstDiscoverMs: null,
    firstIndexMs: null,
    phases,
    maxRssMiB: process.memoryUsage().rss / 2 ** 20,
    maxIndexed: 0,
  };
  const observe = (status) => {
    const now = performance.now();
    if (status.phase !== state.lastPhase) {
      if (state.lastPhase) {
        phases[state.lastPhase] = (phases[state.lastPhase] ?? 0) + (now - state.lastAt);
      }
      state.lastPhase = status.phase;
      state.lastAt = now;
    }
    if (state.firstDiscoverMs === null && status.discovered > 0) {
      state.firstDiscoverMs = now - startedAt;
    }
    if (state.firstIndexMs === null && status.indexed > 0) {
      state.firstIndexMs = now - startedAt;
    }
    state.maxIndexed = Math.max(state.maxIndexed, status.indexed);
    state.maxRssMiB = Math.max(state.maxRssMiB, process.memoryUsage().rss / 2 ** 20);
  };
  const finish = (status) => {
    const now = performance.now();
    if (state.lastPhase) {
      phases[state.lastPhase] = (phases[state.lastPhase] ?? 0) + (now - state.lastAt);
    }
    state.lastAt = now;
    return {
      phases: Object.fromEntries(Object.entries(phases).map(([key, value]) => [key, round(value)])),
      firstDiscoverMs: round(state.firstDiscoverMs),
      firstIndexMs: round(state.firstIndexMs),
      maxRssMiB: round(state.maxRssMiB),
      finalPhase: status.phase,
    };
  };
  return { observe, finish };
}

async function performScan(production, options, { variant, root, dbPath, audioCount, expectUnchanged }) {
  const { createDatabaseConnection, SqliteAudioFileRepository, ScanRunner, RealFileSystemSeam, extractMetadata, createNativeDiscoverController, createNativeDiscoverSource } = production;
  const binary = options.binaryPath;
  const nativeLogs = [];
  let controller;
  if (variant === "node") {
    controller = createNativeDiscoverController({
      env: { ...process.env, FOLEYARD_NATIVE_DISCOVER: "0" },
      log: () => {},
    });
  } else {
    const source = createNativeDiscoverSource({
      resolveBinary: () => ({ path: binary, source: "env" }),
      log: (line) => nativeLogs.push(line),
    });
    controller = createNativeDiscoverController({
      env: { ...process.env, FOLEYARD_NATIVE_DISCOVER: "1" },
      source,
      log: (line) => nativeLogs.push(line),
    });
    if (!controller.available) throw new Error("native source is unavailable");
    if (!controller.enabledFor(root)) {
      throw new Error(`native is not enabled for ${root} (mode=${controller.mode}, reason=${controller.disabledReason ?? "unknown"})`);
    }
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const { sqlite } = createDatabaseConnection(dbPath);
  const repository = new SqliteAudioFileRepository(sqlite);
  const { instrumented, repoMs, calls } = instrumentRepository(repository);

  let metadataActive = 0;
  let metadataPeak = 0;
  let metadataCalls = 0;
  let metadataMs = 0;
  const metadataExtractor = {
    extract: async (filePath, extractOptions) => {
      metadataActive += 1;
      metadataPeak = Math.max(metadataPeak, metadataActive);
      metadataCalls += 1;
      const started = performance.now();
      try {
        return await extractMetadata(filePath, extractOptions);
      } finally {
        metadataMs += performance.now() - started;
        metadataActive -= 1;
      }
    },
  };

  let resolveComplete;
  const complete = new Promise((resolve) => { resolveComplete = resolve; });
  const startedAt = performance.now();
  const recorder = progressRecorder(startedAt);
  const delay = monitorEventLoopDelay({ resolution: 1 });
  delay.enable();
  const cpu = process.cpuUsage();
  const rssBeforeMiB = process.memoryUsage().rss / 2 ** 20;

  const runner = new ScanRunner({
    fileRepo: instrumented,
    settingsRepo: {},
    getLibraryRoots: () => [root],
    fs: new RealFileSystemSeam(),
    metadataExtractor,
    nativeDiscover: controller,
    onProgress: (status) => recorder.observe(status),
    onComplete: () => resolveComplete(),
  });

  try {
    const start = runner.startScan();
    if (!start.started) throw new Error(`scan did not start: ${start.reason ?? "unknown"}`);
    await complete;
    const totalMs = performance.now() - startedAt;
    const status = runner.getStatus();
    const progress = recorder.finish(status);
    delay.disable();
    const used = process.cpuUsage(cpu);
    const rssAfterMiB = process.memoryUsage().rss / 2 ** 20;
    const db = databaseChecksum(sqlite);

    if (status.phase !== "complete") throw new Error(`scan phase ${status.phase}: ${status.error ?? ""}`);
    if (status.errors !== 0) throw new Error(`scan reported ${status.errors} errors`);
    if (status.discovered !== audioCount) throw new Error(`discovered ${status.discovered}, expected ${audioCount}`);
    if (status.removed !== 0) throw new Error(`scan removed ${status.removed} files unexpectedly`);
    if (expectUnchanged) {
      if (status.metadataProcessed !== 0) throw new Error(`unchanged rescan parsed ${status.metadataProcessed} metadata rows`);
      if (status.added !== 0 || status.updated !== 0) throw new Error("unchanged rescan wrote rows");
    } else if (status.added !== audioCount) {
      throw new Error(`new index added ${status.added}, expected ${audioCount}`);
    }
    if (variant === "native") {
      if (controller.disabledReason !== null) {
        throw new Error(`native was disabled mid-run: ${controller.disabledReason}\n${nativeLogs.join("\n")}`);
      }
      if (!nativeLogs.some((line) => line.includes("outcome=used"))) {
        throw new Error(`native was not used\n${nativeLogs.join("\n")}`);
      }
    }

    return {
      totalMs: round(totalMs),
      phaseMs: progress.phases,
      firstDiscoverMs: progress.firstDiscoverMs,
      firstIndexMs: progress.firstIndexMs,
      eventLoop: {
        p50Ms: round(delay.percentile(50) / 1e6),
        p95Ms: round(delay.percentile(95) / 1e6),
        maxMs: round(delay.max / 1e6),
      },
      cpuMs: round((used.user + used.system) / 1000),
      rssBeforeMiB: round(rssBeforeMiB),
      rssAfterMiB: round(rssAfterMiB),
      maxRssMiB: progress.maxRssMiB,
      metadata: {
        calls: metadataCalls,
        peak: metadataPeak,
        serviceMs: round(metadataMs),
      },
      repository: {
        totalMs: round(Object.values(repoMs).reduce((sum, value) => sum + value, 0)),
        byMethodMs: Object.fromEntries(Object.entries(repoMs).map(([key, value]) => [key, round(value)])),
        calls,
      },
      status: {
        discovered: status.discovered,
        indexed: status.indexed,
        skippedUnchanged: status.skippedUnchanged,
        metadataProcessed: status.metadataProcessed,
        added: status.added,
        updated: status.updated,
        removed: status.removed,
        errors: status.errors,
      },
      db,
      nativeLogs: variant === "native" ? nativeLogs : undefined,
    };
  } finally {
    delay.disable();
    sqlite.close();
  }
}

function aggregateRuns(runs, phaseNames) {
  const totals = runs.map((run) => run.totalMs);
  const phases = {};
  for (const phase of phaseNames) {
    phases[phase] = summarizeSamples(runs.map((run) => run.phaseMs[phase] ?? 0));
  }
  return {
    runs: runs.length,
    totalMs: summarizeSamples(totals),
    phases,
    firstDiscoverMs: summarizeSamples(runs.map((run) => run.firstDiscoverMs ?? 0)),
    firstIndexMs: summarizeSamples(runs.map((run) => run.firstIndexMs ?? 0)),
    eventLoopP50Ms: summarizeSamples(runs.map((run) => run.eventLoop.p50Ms ?? 0)),
    eventLoopP95Ms: summarizeSamples(runs.map((run) => run.eventLoop.p95Ms ?? 0)),
    eventLoopMaxMs: summarizeSamples(runs.map((run) => run.eventLoop.maxMs ?? 0)),
    cpuMs: summarizeSamples(runs.map((run) => run.cpuMs ?? 0)),
    rssBeforeMiB: summarizeSamples(runs.map((run) => run.rssBeforeMiB ?? 0)),
    rssAfterMiB: summarizeSamples(runs.map((run) => run.rssAfterMiB ?? 0)),
    maxRssMiB: summarizeSamples(runs.map((run) => run.maxRssMiB ?? 0)),
    metadataCalls: summarizeSamples(runs.map((run) => run.metadata.calls)),
    metadataPeak: summarizeSamples(runs.map((run) => run.metadata.peak)),
    metadataServiceMs: summarizeSamples(runs.map((run) => run.metadata.serviceMs)),
    repositoryMs: summarizeSamples(runs.map((run) => run.repository.totalMs)),
    checksum: runs[0]?.db.checksum ?? null,
    rows: runs[0]?.db.rows ?? null,
    counts: runs[0]?.db.counts ?? null,
  };
}

function phaseSpeedups(nodeAggregate, nativeAggregate, phaseNames) {
  const speedup = (left, right) => (right === null || right === undefined || right === 0 ? null : round(left / right, 3));
  const phases = {};
  for (const phase of phaseNames) {
    phases[phase] = speedup(nodeAggregate.phases[phase].median, nativeAggregate.phases[phase].median);
  }
  return {
    total: speedup(nodeAggregate.totalMs.median, nativeAggregate.totalMs.median),
    phases,
  };
}

async function seedBaseline(production, options, fixture, dbPath) {
  const audioCount = fixture.manifest.regular.audioFiles;
  // A previous harness run may have left a seeded baseline behind. Start from
  // an empty database so "new index" is actually new.
  removeDatabase(dbPath);
  console.log(`  Seeding baseline with a Node scan (${audioCount} audio files)...`);
  const result = await performScan(production, options, {
    variant: "node",
    root: fixture.manifest.root,
    dbPath,
    audioCount,
    expectUnchanged: false,
  });
  const { sqlite } = production.createDatabaseConnection(dbPath);
  sqlite.pragma("wal_checkpoint(TRUNCATE)");
  sqlite.close();
  return result.db;
}

async function runScenario(production, options, scenario, fixtureKey, fixture) {
  const { root, audioCount } = fixture;
  const expectUnchanged = scenario === "unchanged";
  const baselinePath = path.join(options.scratchDir, `${fixtureKey}-baseline.sqlite`);
  const baseline = expectUnchanged
    ? await seedBaseline(production, options, fixture, baselinePath)
    : null;

  const runs = [];
  const measured = { node: [], native: [] };
  const measuredCount = options.measuredRuns;

  const runVariant = async (variant, iteration, warmup) => {
    const dbPath = path.join(
      options.scratchDir,
      `${fixtureKey}-${scenario}-${variant}-${warmup ? "warmup" : `run-${iteration}`}.sqlite`,
    );
    if (expectUnchanged) {
      copyDatabase(baselinePath, dbPath);
    } else {
      removeDatabase(dbPath);
    }
    let result;
    try {
      result = await performScan(production, options, {
        variant,
        root,
        dbPath,
        audioCount,
        expectUnchanged,
      });
    } finally {
      if (!options.keepDbs) removeDatabase(dbPath);
    }
    if (!warmup) {
      measured[variant].push(result);
      runs.push({
        fixture: fixtureKey,
        scenario,
        variant,
        iteration,
        ...result,
      });
    }
  };

  // Warm once per variant, then alternate ABBA order across measured runs.
  await runVariant("node", -1, true);
  await runVariant("native", -1, true);
  for (let iteration = 0; iteration < measuredCount; iteration += 1) {
    const order = iteration % 2 === 0 ? ["node", "native"] : ["native", "node"];
    for (const variant of order) await runVariant(variant, iteration, false);
  }

  const phaseNames = ["validating", "discovering", "indexing", "metadata", "cleaning"];
  const nodeAggregate = aggregateRuns(measured.node, phaseNames);
  const nativeAggregate = aggregateRuns(measured.native, phaseNames);
  const checksums = new Set([...measured.node, ...measured.native].map((run) => run.db.checksum));
  const checksumEqual = checksums.size === 1;
  const baselineChecksumEqual = baseline === null || measured.node.every((run) => run.db.checksum === baseline.checksum);

  if (!checksumEqual) throw new Error(`DB checksum mismatch for ${fixtureKey}/${scenario}`);
  if (!baselineChecksumEqual) throw new Error(`unchanged rescan diverged from the Node baseline for ${fixtureKey}/${scenario}`);

  return {
    fixture: fixtureKey,
    scenario,
    node: nodeAggregate,
    native: nativeAggregate,
    checksumEqual,
    baselineChecksum: baseline?.checksum ?? null,
    speedup: phaseSpeedups(nodeAggregate, nativeAggregate, phaseNames),
    runs,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }

  options.measuredRuns = options.runs ?? (options.quick ? 1 : 5);
  options.binaryPath = resolveBinary(options.binary);
  options.fixturesRoot = options.quick ? path.join(options.fixturesRoot, "quick") : options.fixturesRoot;
  options.scratchDir = path.join(options.fixturesRoot, "scan-native-runs");
  fs.mkdirSync(options.scratchDir, { recursive: true });
  fs.mkdirSync(path.dirname(options.out), { recursive: true });

  const fixtureSpecs = options.quick
    ? [
        { key: "sharded", files: 400, layout: "sharded", audioRatio: 0.4, seed: 41 },
        { key: "flat", files: 200, layout: "flat", audioRatio: 0.4, seed: 42 },
      ]
    : [
        { key: "sharded", files: 20_000, layout: "sharded", audioRatio: 0.4, seed: 23 },
        { key: "flat", files: 10_000, layout: "flat", audioRatio: 0.4, seed: 24 },
      ];

  const fixtures = {};
  for (const spec of fixtureSpecs) {
    const root = path.join(options.fixturesRoot, `scan-native-${spec.key}`);
    const manifest = ensureFixture(root, {
      files: spec.files,
      layout: spec.layout,
      audioRatio: spec.audioRatio,
      seed: spec.seed,
    });
    fixtures[spec.key] = {
      manifest,
      root: manifest.root,
      audioCount: manifest.regular.audioFiles,
    };
    console.log(`Fixture ${spec.key}: ${manifest.regular.audioFiles} audio / ${manifest.counts.files} files at ${manifest.root}`);
  }

  console.log("Building the real TypeScript entry with Bun...");
  const generatedUrl = await buildGeneratedEntry();
  const production = await import(generatedUrl);

  const report = {
    generatedAt: new Date().toISOString(),
    benchmark: "native-discover-e2e",
    mode: options.quick ? "quick" : "report",
    warning:
      "Warm OS cache only. Not a cold-cache benchmark; do not compare with cold-disk numbers.",
    machine: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      electron: process.versions.electron ?? null,
      execPath: process.execPath,
      cpu: os.cpus()[0]?.model ?? "unknown",
      logicalCpus: os.cpus().length,
      totalMemMiB: Math.round(os.totalmem() / 2 ** 20),
      release: os.release(),
    },
    settings: {
      discoveryBatchSize: DISCOVERY_BATCH_SIZE,
      metadataConcurrency: METADATA_CONCURRENCY,
      metadataCapacity: METADATA_CAPACITY,
      warmups: 1,
      measuredRuns: options.measuredRuns,
      order: "alternating ABBA per measured iteration; always sequential",
    },
    binary: options.binaryPath,
    fixtures: Object.fromEntries(
      Object.entries(fixtures).map(([key, fixture]) => [
        key,
        {
          root: fixture.root,
          requestedFiles: fixture.manifest.requestedFiles,
          audioFiles: fixture.audioCount,
          totalFiles: fixture.manifest.counts.files,
          layout: fixture.manifest.layout,
        },
      ]),
    ),
    scenarios: {},
  };

  for (const [fixtureKey, fixture] of Object.entries(fixtures)) {
    for (const scenario of ["new-index", "unchanged"]) {
      console.log(`Running ${fixtureKey}/${scenario} (Node and native, sequential)...`);
      const result = await runScenario(production, options, scenario, fixtureKey, fixture);
      report.scenarios[`${fixtureKey}/${scenario}`] = {
        fixture: fixtureKey,
        scenario,
        node: result.node,
        native: result.native,
        checksumEqual: result.checksumEqual,
        baselineChecksum: result.baselineChecksum,
        speedup: result.speedup,
      };
      report.runs = [...(report.runs ?? []), ...result.runs];
      await fsp.writeFile(options.out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      console.log(
        `  ${fixtureKey}/${scenario}: node ${result.node.totalMs.median} ms, native ${result.native.totalMs.median} ms, ` +
          `speedup ${result.speedup.total ?? "n/a"}x, checksum ${result.checksumEqual ? "equal" : "MISMATCH"}`,
      );
    }
  }

  await fsp.writeFile(options.out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
  console.log(`\nRaw JSON: ${options.out}`);
  console.log("Reminder: warm OS cache, not a cold-cache benchmark; timed runs must stay globally serialized.");
  return 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((error) => {
    console.error(error instanceof Error ? error.stack || error.message : String(error));
    process.exitCode = 1;
  });
