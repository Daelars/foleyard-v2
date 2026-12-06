/**
 * Scan/index benchmark driver. One process = one scenario run.
 *
 * run.mjs bundles this file with `bun build --target=node` (see build.mjs) and
 * starts it with `node --expose-gc`, so `@/` imports and the production
 * TypeScript modules run under Node without tsx. The scan itself goes through
 * the production wiring in `src/lib/scanner/run-scan.ts` (`startScan` /
 * `getScanStatus`), so later scanner changes (worker threads, new repository
 * calls) are measured automatically. `@/lib/db` is rewritten by the bundler to
 * `db-instrumented.ts`, which adds per-stage timers without touching product
 * code; end-to-end numbers never depend on those timers.
 *
 * Every database path must be a throwaway copy: the driver refuses the
 * desktop database under %APPDATA%\Foleyard, the checkout database and the
 * source database.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";

import { AUTO_TAG_V2_ID, MAX_TAG_FILES } from "@foleyard/auto-tag-v2";
import * as mm from "music-metadata";

import { sqlite } from "@/lib/db";
import { __benchDb, type BenchDbTimer } from "./db-instrumented";
import { getAppV2Host, getV2Registry, setV2ExtensionEnabled } from "@/lib/extensions-v2/host";
import { setV2Approval } from "@/lib/extensions-v2/policy";
import { defaultMetadataWorkerCount, getMetadataPool } from "@/lib/scanner/metadata-pool";
import { getScanStatus, saveLibraryRoot, startScan } from "@/lib/scanner/run-scan";

type Scenario = "cold" | "nochange" | "touch50" | "flat10k" | "autotag";

type CliOptions = {
  scenario: Scenario;
  dbPath: string;
  root: string;
  seed: number;
  verify: number;
  autoTag: boolean;
};

type CpuSnapshot = { user: number; system: number };

type PhaseTiming = { phase: string; wallMs: number; cpuMs: number };

/**
 * What the scan metadata pool (`src/lib/scanner/metadata-pool.ts`) did during
 * this scan. The deltas are taken around the scan so a rescan that extracts
 * nothing reports zeros instead of the process-wide totals.
 */
type PoolMeasurement = {
  /** Workers the pool was asked to start: FOLEYARD_METADATA_WORKERS or the default. */
  requestedWorkers: number;
  /** Live worker threads when the scan ended. */
  workers: number;
  /** Pool mode when the scan ended: "workers", "in-process" or "unstarted". */
  mode: string;
  /** Jobs this scan's workers completed or failed. */
  workerJobs: number;
  /** Jobs this scan served in-process (no worker available, or a fallback). */
  inProcessJobs: number;
  /** Jobs a worker reported as failed. */
  failedJobs: number;
  /** Worker replacements during this scan. */
  restarts: number;
};

type ScanMeasurement = {
  label: string;
  wallMs: number;
  observedWallMs: number;
  endSource: string;
  cpuUserMs: number;
  cpuSysMs: number;
  cpuMs: number;
  filesPerSec: number;
  rssStartMb: number;
  peakRssMb: number;
  maxRssMb: number;
  heapAfterGcMb: number;
  eventLoop: { p50: number; p99: number; max: number };
  pool: PoolMeasurement;
  dbBytesBefore: number;
  dbBytesAfter: number;
  walBytesBefore: number;
  walBytesAfter: number;
  /** Highest WAL size sampled during the run; checkpoints can shrink the WAL after the last commit. */
  walPeakBytes: number;
  walGrowthBytes: number;
  walPeakGrowthBytes: number;
  dbGrowthBytes: number;
  status: {
    phase: string;
    discovered: number;
    indexed: number;
    skipped: number;
    metadataProcessed: number;
    added: number;
    updated: number;
    removed: number;
    failed: number;
    errors: number;
  };
  /** Files the runner hands to onComplete / Auto Tag (= added + updated). */
  arrivals: number;
  phases: PhaseTiming[];
  dbCalls: Record<string, BenchDbTimer>;
};

type ScanRun = { measurement: ScanMeasurement; endAt: number; endCpu: CpuSnapshot };

type AutoTagMeasurement = {
  wallMs: number;
  cpuUserMs: number;
  cpuSysMs: number;
  peakRssMb: number;
  eventLoop: { p50: number; p99: number; max: number };
  expectedJobs: number;
  submittedJobs: number;
  submittedFiles: number;
  jobStates: Record<string, number>;
  settled: boolean;
  arrivals: number;
};

type VerifyFileResult = { path: string; stored: number | null; actual: number | null; deltaPct: number };

type VerifyResult = {
  checked: number;
  durationOff: number;
  sampleRateMismatch: number;
  channelsMismatch: number;
  errors: number;
  worst: VerifyFileResult[];
  designedKick: {
    count: number;
    /** Sample rate stored for the Designed Kick loops; must be 96000. */
    sampleRates: number[];
    storedDurations: number[];
    actualDurations: number[];
    aboutEightSeconds: boolean;
    matchesActual: boolean;
  };
};

type DriverOutput = {
  scenario: Scenario;
  startedAt: string;
  finishedAt: string;
  options: Omit<CliOptions, "dbPath"> & { dbPath: string };
  scans: ScanMeasurement[];
  warmups: ScanMeasurement[];
  autoTag: AutoTagMeasurement | null;
  verify: VerifyResult | null;
  metadataExtractionVersion: number | null;
  notes: string[];
};

const POLL_MS = 250;
const RSS_SAMPLE_MS = 10;
const AUTO_TAG_TIMEOUT_MS = 15 * 60 * 1000;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function fail(message: string): never {
  throw new Error(message);
}

function parseArgs(argv: string[]): CliOptions {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (!arg.startsWith("--")) continue;
    const [key, inline] = arg.slice(2).split("=", 2);
    values.set(key!, inline ?? argv[++index] ?? "");
  }

  const scenario = (values.get("scenario") ?? "cold") as Scenario;
  if (!["cold", "nochange", "touch50", "flat10k", "autotag"].includes(scenario)) {
    fail(`unknown --scenario ${scenario}`);
  }
  const dbPath = values.get("db");
  if (!dbPath) fail("--db is required (a throwaway database path)");
  const root = values.get("root");
  if (!root) fail("--root is required");

  return {
    scenario,
    dbPath: path.resolve(dbPath),
    root: path.resolve(root),
    seed: Number(values.get("seed") ?? 20261103),
    verify: Number(values.get("verify") ?? 0),
    autoTag: values.get("autotag") === "on",
  };
}

/**
 * A benchmark must never open the user's library index: scans write settings,
 * row metadata and WAL. Only a scratch copy is acceptable.
 */
function assertSafeDatabasePath(dbPath: string) {
  const resolved = path.resolve(dbPath).toLowerCase();
  const appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
  const desktopDir = path.resolve(appData, "Foleyard").toLowerCase();
  if (resolved === desktopDir || resolved.startsWith(`${desktopDir}${path.sep}`)) {
    fail(`refusing to use the desktop database ${dbPath}; point at a copy instead`);
  }

  const checkoutDb = path.resolve(process.cwd(), "foleyard.sqlite").toLowerCase();
  if (resolved === checkoutDb) {
    fail(`refusing to use the checkout database ${dbPath}; point at a copy instead`);
  }

  const sourceDb = process.env.FOLEYARD_BENCH_SOURCE_DB;
  if (sourceDb && resolved === path.resolve(sourceDb).toLowerCase()) {
    fail(`refusing to scan the source database in place (${sourceDb}); copy it first`);
  }
}

function fileBytes(file: string) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function cpuMsBetween(after: CpuSnapshot, before: CpuSnapshot) {
  return {
    user: (after.user - before.user) / 1000,
    system: (after.system - before.system) / 1000,
  };
}

function cpuTotal(cpu: CpuSnapshot) {
  return (cpu.user + cpu.system) / 1000;
}

/** Seeded PRNG, identical to fixtures.mjs, so row/file choices are reproducible. */
function mulberry32(seed: number) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round(value: number, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Pool state at a point in time. `getMetadataPool()` is the same singleton
 * `run-scan.ts` wires into the scanner, so these are the production counters.
 */
function poolSnapshot() {
  return getMetadataPool().getStats();
}

function diffPool(before: ReturnType<typeof poolSnapshot>, after: ReturnType<typeof poolSnapshot>): PoolMeasurement {
  return {
    requestedWorkers: defaultMetadataWorkerCount(),
    workers: after.workers,
    mode: after.mode,
    workerJobs: after.completed + after.failed - (before.completed + before.failed),
    inProcessJobs: after.fallbackJobs - before.fallbackJobs,
    failedJobs: after.failed - before.failed,
    restarts: after.restarts - before.restarts,
  };
}

async function measureScan(label: string): Promise<ScanRun> {
  const walFile = `${options.dbPath}-wal`;
  // Start from an empty WAL so the run's WAL volume is attributable to the
  // scan, not to the setup scan this process ran before it.
  try {
    sqlite.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // A blocked checkpoint still leaves a valid measurement.
  }
  const dbBytesBefore = fileBytes(options.dbPath);
  const walBytesBefore = fileBytes(walFile);

  __benchDb.reset();

  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();
  let peakRss = process.memoryUsage().rss;
  let peakWalBytes = walBytesBefore;
  const sampler = setInterval(() => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    peakWalBytes = Math.max(peakWalBytes, fileBytes(walFile));
  }, RSS_SAMPLE_MS);

  // Stop sampling from inside the scan's final repository call. Polling can
  // only observe completion later, and in the autotag scenario the post-scan
  // jobs block the event loop before the poll timer can run.
  __benchDb.onScanEnd(() => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    peakWalBytes = Math.max(peakWalBytes, fileBytes(walFile));
    clearInterval(sampler);
    histogram.disable();
  });

  const cpuStart = process.cpuUsage();
  const rssStart = process.memoryUsage().rss;
  const poolBefore = poolSnapshot();
  const startedAt = performance.now();

  const started = startScan();
  if (!started.started) {
    clearInterval(sampler);
    histogram.disable();
    fail(`scan did not start: ${started.reason ?? "unknown"}`);
  }

  const phaseEvents: Array<{ phase: string; at: number; cpu: CpuSnapshot }> = [
    { phase: started.status.phase, at: startedAt, cpu: cpuStart },
  ];
  let status = started.status;
  let observedAt = startedAt;

  while (true) {
    await delay(POLL_MS);
    status = getScanStatus();
    observedAt = performance.now();
    const last = phaseEvents[phaseEvents.length - 1]!;
    if (status.phase !== last.phase) {
      phaseEvents.push({ phase: status.phase, at: observedAt, cpu: process.cpuUsage() });
    }
    if (!status.running) break;
  }

  // The last repository call of a run is a precise completion marker; polling
  // at POLL_MS can only be late, never early. Fall back to the poll if the
  // scanner ever stops making those calls.
  const marker = __benchDb.scanEnd();
  const useMarker = marker !== null && marker.at >= startedAt && marker.at <= observedAt + POLL_MS;
  const endAt = useMarker ? marker!.at : observedAt;
  const endCpu = useMarker ? marker!.cpu : process.cpuUsage();
  __benchDb.onScanEnd(null);

  clearInterval(sampler);
  histogram.disable();

  const pool = diffPool(poolBefore, poolSnapshot());

  const cpu = cpuMsBetween(endCpu, cpuStart);
  const wallMs = endAt - startedAt;
  const dbBytesAfter = fileBytes(options.dbPath);
  const walBytesAfter = fileBytes(walFile);

  const phases: PhaseTiming[] = [];
  for (let index = 0; index < phaseEvents.length; index += 1) {
    const event = phaseEvents[index]!;
    const next = phaseEvents[index + 1] ?? { at: endAt, cpu: endCpu };
    const startAt = Math.min(event.at, endAt);
    const stopAt = Math.min(next.at, endAt);
    if (stopAt <= startAt) continue;
    // A phase observed after the scan's real end (the last poll can only see
    // "complete" too late) is dropped; the remaining CPU delta is clamped to
    // the end marker's snapshot.
    const nextCpu = stopAt === endAt ? endCpu : next.cpu;
    phases.push({
      phase: event.phase,
      wallMs: round(stopAt - startAt),
      cpuMs: round(cpuTotal(cpuMsBetween(nextCpu, event.cpu))),
    });
  }

  if (typeof globalThis.gc === "function") globalThis.gc();
  const heapAfterGcMb = process.memoryUsage().heapUsed / 2 ** 20;

  const measurement: ScanMeasurement = {
    label,
    wallMs: round(wallMs),
    observedWallMs: round(observedAt - startedAt),
    endSource: useMarker ? marker!.source : "poll",
    cpuUserMs: round(cpu.user),
    cpuSysMs: round(cpu.system),
    cpuMs: round(cpu.user + cpu.system),
    filesPerSec: wallMs > 0 ? round((status.discovered / wallMs) * 1000) : 0,
    rssStartMb: round(rssStart / 2 ** 20),
    peakRssMb: round(peakRss / 2 ** 20),
    maxRssMb: round(process.resourceUsage().maxRSS / 1024),
    heapAfterGcMb: round(heapAfterGcMb),
    eventLoop: {
      p50: round(histogram.percentile(50) / 1e6),
      p99: round(histogram.percentile(99) / 1e6),
      max: round(histogram.max / 1e6),
    },
    pool,
    dbBytesBefore,
    dbBytesAfter,
    walBytesBefore,
    walBytesAfter,
    walPeakBytes: peakWalBytes,
    walGrowthBytes: walBytesAfter - walBytesBefore,
    walPeakGrowthBytes: peakWalBytes - walBytesBefore,
    dbGrowthBytes: dbBytesAfter - dbBytesBefore,
    status: {
      phase: status.phase,
      discovered: status.discovered,
      indexed: status.indexed,
      skipped: status.skippedUnchanged,
      metadataProcessed: status.metadataProcessed,
      added: status.added,
      updated: status.updated,
      removed: status.removed,
      failed: status.failed,
      errors: status.errors,
    },
    // run-scan hands `arrivals` (one id per added/updated row) to onComplete.
    arrivals: status.added + status.updated,
    phases,
    // Snapshot from the marker, so a post-scan Auto Tag job (autotag
    // scenario) never leaks its calls into the scan's per-call timers.
    dbCalls: (useMarker && marker!.dbCalls) || __benchDb.snapshot(),
  };

  console.error(
    `[scan-bench] ${label}: ${measurement.wallMs.toFixed(0)} ms, ` +
      `${measurement.cpuMs.toFixed(0)} ms CPU, ${measurement.filesPerSec.toFixed(0)} files/s, ` +
      `${measurement.status.discovered} discovered, ${measurement.arrivals} arrivals, ` +
      `phase ${measurement.status.phase}, ` +
      `pool ${pool.mode} ${pool.workers}w ${pool.workerJobs} worker jobs ` +
      `${pool.inProcessJobs} in-process`,
  );

  return { measurement, endAt, endCpu };
}

/** Give the 50 touched rows a different mtime without touching the library drive. */
function touchRandomRows(count: number, seed: number) {
  const rows = sqlite
    .prepare("select id from files where removed_at is null order by id")
    .all() as Array<{ id: string }>;
  if (rows.length === 0) fail("no active rows to touch; run the setup scan first");

  const rng = mulberry32(seed);
  for (let index = 0; index < Math.min(count, rows.length); index += 1) {
    const swap = index + Math.floor(rng() * (rows.length - index));
    const tmp = rows[index]!;
    rows[index] = rows[swap]!;
    rows[swap] = tmp;
  }

  const update = sqlite.prepare("update files set mtime_ms = mtime_ms + 5000 where id = ?");
  const touched = rows.slice(0, count);
  sqlite.transaction(() => {
    for (const row of touched) update.run(row.id);
  })();
  return touched.length;
}

function isActiveJob(state: string) {
  return state === "queued" || state === "running" || state === "cancellation-requested";
}

async function measureAutoTag(scan: ScanRun, counters: { jobs: number; files: number }): Promise<AutoTagMeasurement> {
  const expectedJobs = Math.ceil(scan.measurement.arrivals / MAX_TAG_FILES);
  const host = getAppV2Host();
  const deadline = performance.now() + AUTO_TAG_TIMEOUT_MS;

  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();
  let peakRss = process.memoryUsage().rss;
  const sampler = setInterval(() => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  }, RSS_SAMPLE_MS);

  // The trigger is fire-and-forget after onComplete; wait for every chunk to be
  // submitted before judging idleness, or the first idle poll would end early.
  while (counters.jobs < expectedJobs && performance.now() < deadline) {
    await delay(25);
  }

  let idleStreak = 0;
  let settled = false;
  while (performance.now() < deadline) {
    const jobs = host.jobs.listJobs(null, 500).jobs;
    const active = jobs.filter((job) => isActiveJob(job.state)).length;
    if (active === 0) {
      idleStreak += 1;
      if (idleStreak >= 3) {
        settled = true;
        break;
      }
    } else {
      idleStreak = 0;
    }
    await delay(50);
  }

  const endAt = performance.now();
  clearInterval(sampler);
  histogram.disable();

  const cpu = cpuMsBetween(process.cpuUsage(), scan.endCpu);
  const jobStates: Record<string, number> = {};
  for (const job of host.jobs.listJobs(null, 500).jobs) {
    jobStates[job.state] = (jobStates[job.state] ?? 0) + 1;
  }

  const measurement: AutoTagMeasurement = {
    wallMs: round(endAt - scan.endAt),
    cpuUserMs: round(cpu.user),
    cpuSysMs: round(cpu.system),
    peakRssMb: round(peakRss / 2 ** 20),
    eventLoop: {
      p50: round(histogram.percentile(50) / 1e6),
      p99: round(histogram.percentile(99) / 1e6),
      max: round(histogram.max / 1e6),
    },
    expectedJobs,
    submittedJobs: counters.jobs,
    submittedFiles: counters.files,
    jobStates,
    settled,
    arrivals: scan.measurement.arrivals,
  };

  console.error(
    `[scan-bench] autotag: ${measurement.wallMs.toFixed(0)} ms, ` +
      `${(measurement.cpuUserMs + measurement.cpuSysMs).toFixed(0)} ms CPU, ` +
      `${measurement.submittedJobs}/${measurement.expectedJobs} jobs, ` +
      `${measurement.submittedFiles} files, settled=${measurement.settled}`,
  );
  return measurement;
}

async function verifyDurations(count: number, seed: number): Promise<VerifyResult> {
  const rows = sqlite
    .prepare(
      "select path, duration, sample_rate as sampleRate, channels from files where removed_at is null order by path",
    )
    .all() as Array<{ path: string; duration: number | null; sampleRate: number | null; channels: number | null }>;

  const rng = mulberry32(seed);
  const order = rows.map((_, index) => index);
  for (let index = 0; index < Math.min(count, rows.length); index += 1) {
    const swap = index + Math.floor(rng() * (rows.length - index));
    const tmp = order[index]!;
    order[index] = order[swap]!;
    order[swap] = tmp;
  }
  const sample = order.slice(0, Math.min(count, rows.length)).map((index) => rows[index]!);

  let durationOff = 0;
  let sampleRateMismatch = 0;
  let channelsMismatch = 0;
  let errors = 0;
  const worst: VerifyFileResult[] = [];

  for (const row of sample) {
    try {
      const parsed = await mm.parseFile(row.path, { duration: true, skipCovers: true });
      const actual = parsed.format.duration ?? null;
      const actualRate = parsed.format.sampleRate ?? null;
      const actualChannels = parsed.format.numberOfChannels ?? null;

      if (row.sampleRate !== actualRate) sampleRateMismatch += 1;
      if (row.channels !== actualChannels) channelsMismatch += 1;

      let deltaPct = 0;
      if (actual == null || row.duration == null) {
        if (actual !== row.duration) {
          durationOff += 1;
          deltaPct = 100;
        }
      } else {
        deltaPct = (Math.abs(row.duration - actual) / Math.max(actual, 1e-9)) * 100;
        if (deltaPct > 1) durationOff += 1;
      }

      if (deltaPct > 0) {
        worst.push({
          path: row.path,
          stored: row.duration,
          actual,
          deltaPct: round(deltaPct, 2),
        });
      }
    } catch {
      errors += 1;
    }
  }

  worst.sort((a, b) => b.deltaPct - a.deltaPct);

  const kickRows = sqlite
    .prepare(
      "select path, duration, sample_rate as sampleRate from files " +
        "where removed_at is null and path like '%Designed%Kick%' order by path",
    )
    .all() as Array<{ path: string; duration: number | null; sampleRate: number | null }>;
  const kickStored: number[] = [];
  const kickActual: number[] = [];
  let kickMatches = true;
  let kickAboutEight = kickRows.length > 0;
  for (const row of kickRows) {
    if (row.duration !== null) kickStored.push(round(row.duration, 4));
    if (row.sampleRate !== 96000) kickMatches = false;
    try {
      const parsed = await mm.parseFile(row.path, { duration: true, skipCovers: true });
      const actual = parsed.format.duration ?? null;
      if (actual !== null) kickActual.push(round(actual, 4));
      if (actual === null || row.duration === null) kickMatches = false;
      else if (Math.abs(row.duration - actual) / Math.max(actual, 1e-9) > 0.01) kickMatches = false;
    } catch {
      kickMatches = false;
    }
    if (row.duration === null || Math.abs(row.duration - 8) > 0.2) kickAboutEight = false;
  }

  return {
    checked: sample.length,
    durationOff,
    sampleRateMismatch,
    channelsMismatch,
    errors,
    worst: worst.slice(0, 5),
    designedKick: {
      count: kickRows.length,
      sampleRates: [...new Set(kickRows.map((row) => row.sampleRate))].filter(
        (rate): rate is number => rate !== null,
      ),
      storedDurations: [...new Set(kickStored)],
      actualDurations: [...new Set(kickActual)],
      aboutEightSeconds: kickAboutEight,
      matchesActual: kickMatches,
    },
  };
}

async function configureAutoTag(enabled: boolean) {
  if (!enabled) {
    // Suppress the post-scan trigger so a non-autotag scenario measures only
    // the scan. Arrivals are still reported (added + updated, exactly the ids
    // onComplete would hand over).
    await setV2ExtensionEnabled(AUTO_TAG_V2_ID, false);
    return;
  }

  const declared = getV2Registry().get(AUTO_TAG_V2_ID)?.permissions ?? [];
  setV2Approval(AUTO_TAG_V2_ID, declared);
  await setV2ExtensionEnabled(AUTO_TAG_V2_ID, true);
}

async function main(opts: CliOptions) {
  assertSafeDatabasePath(opts.dbPath);
  if (!fs.existsSync(opts.root) || !fs.statSync(opts.root).isDirectory()) {
    fail(`library root does not exist: ${opts.root}`);
  }

  const freshScenario = opts.scenario === "cold" || opts.scenario === "flat10k" || opts.scenario === "autotag";
  if (freshScenario && fs.existsSync(opts.dbPath)) {
    fail(`${opts.scenario} needs a fresh database, but ${opts.dbPath} already exists`);
  }
  if (!freshScenario && !fs.existsSync(opts.dbPath)) {
    fail(`${opts.scenario} needs a prepared database copy at ${opts.dbPath}`);
  }

  saveLibraryRoot(opts.root);
  await configureAutoTag(opts.autoTag);

  const submitCounters = { jobs: 0, files: 0 };
  if (opts.autoTag) {
    const host = getAppV2Host();
    const submit = host.submitJob.bind(host);
    host.submitJob = (request) => {
      const input = request.input as { fileIds?: unknown } | undefined;
      if (Array.isArray(input?.fileIds)) {
        submitCounters.jobs += 1;
        submitCounters.files += input.fileIds.length;
      }
      return submit(request);
    };
  }

  const output: DriverOutput = {
    scenario: opts.scenario,
    startedAt: new Date().toISOString(),
    finishedAt: "",
    options: { ...opts },
    scans: [],
    warmups: [],
    autoTag: null,
    verify: null,
    metadataExtractionVersion: null,
    notes: [
      "CPU is process-wide (process.cpuUsage()) and includes metadata worker-thread time; event-loop delay is the main thread's.",
      "pool.workers/inProcessJobs come from the scanner's metadata pool getStats(), differenced across the scan.",
    ],
  };

  if (opts.scenario === "cold") {
    output.scans.push((await measureScan("cold")).measurement);
  }

  if (opts.scenario === "nochange" || opts.scenario === "touch50") {
    // The source copy was written by an older extractor, so the first scan
    // also performs the one-time metadata refresh. Measure only the second
    // scan, against the state that scan leaves behind.
    output.warmups.push((await measureScan(`${opts.scenario}.setup`)).measurement);
    if (opts.scenario === "touch50") {
      output.notes.push(`touched ${touchRandomRows(50, opts.seed)} rows' mtime_ms in the database`);
    }
    output.scans.push((await measureScan(opts.scenario)).measurement);
  }

  if (opts.scenario === "flat10k") {
    output.scans.push((await measureScan("flat10k.cold")).measurement);
    output.scans.push((await measureScan("flat10k.rescan")).measurement);
  }

  if (opts.scenario === "autotag") {
    const scan = await measureScan("autotag.scan");
    output.scans.push(scan.measurement);
    output.autoTag = await measureAutoTag(scan, submitCounters);
  }

  try {
    const version = sqlite
      .prepare("select value from settings where key = 'metadata_extraction_version'")
      .get() as { value?: string } | undefined;
    output.metadataExtractionVersion = version?.value ? Number(version.value) : null;
  } catch {
    output.metadataExtractionVersion = null;
  }

  if (opts.verify > 0) {
    output.verify = await verifyDurations(opts.verify, opts.seed);
    console.error(
      `[scan-bench] verify: ${output.verify.durationOff}/${output.verify.checked} durations off >1%, ` +
        `${output.verify.sampleRateMismatch} rate, ${output.verify.channelsMismatch} channel, ` +
        `${output.verify.errors} errors; Designed Kick (${output.verify.designedKick.sampleRates.join("/")} Hz) ` +
        `stored ${output.verify.designedKick.storedDurations.join(", ")} s`,
    );
  }

  output.finishedAt = new Date().toISOString();
  process.stdout.write(`__BENCH_JSON__${JSON.stringify(output)}\n`);
}

// `options` is read by measureScan; one process handles one scenario run.
const options = parseArgs(process.argv.slice(2));

void main(options)
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exit(1);
  });
