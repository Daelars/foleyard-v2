#!/usr/bin/env node
// Scan/index benchmark. Run from the repo root:
//
//   bun run bench:scan -- --scenario all --runs 3
//
// The driver is TypeScript under scripts/performance/scan/, bundled with Bun
// (so `@/` aliases resolve without tsx) and executed by Node with
// `--expose-gc`. This launcher prepares throwaway databases and fixture
// libraries, runs each scenario N times in its own process, then prints a
// compact table and writes the raw JSON results.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ensureFlatFixtures } from "./fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const SCENARIOS = ["cold", "nochange", "touch50", "flat10k", "autotag"];
const SCENARIO_HELP =
  "cold (empty DB, full scan), nochange (bring a copy current, then rescan), " +
  "touch50 (change 50 rows' mtime in the DB, then rescan), " +
  "flat10k (10k generated WAVs: cold + rescan), autotag (cold scan + post-scan Auto Tag jobs)";

// The performance review's copy of the real 15,877-file index (root
// P:\SoundLibary). Pass --source-db or FOLEYARD_BENCH_SOURCE_DB for your own.
const REVIEW_SOURCE_DB =
  "C:\\Users\\doddg\\AppData\\Local\\Temp\\claude\\C--Users-doddg-Documents-code-projects-foleyard-v2\\f4928599-d2f3-4f79-a90c-be092c08095c\\scratchpad\\db\\base.sqlite";

const BENCH_ROOT = path.join(ROOT, "benchmarks", "scan");
const FIXTURE_DIR = path.join(BENCH_ROOT, "fixtures", "flat10k");
const GENERATED_DIR = path.join(BENCH_ROOT, "generated");

const USAGE = `Scan/index benchmark

Usage: bun run bench:scan -- [options]

Scenarios (--scenario, default "all"):
  ${SCENARIO_HELP}

Options:
  --scenario <name|all>     scenario to run (default: all)
  --runs <n>                measured runs per scenario (default: 3)
  --root <path>             library root for cold/nochange/touch50/autotag
                            (default: P:\\SoundLibary)
  --source-db <path>        database copy used by nochange/touch50
                            (default: $FOLEYARD_BENCH_SOURCE_DB or the review copy)
  --verify-durations <n>    random files checked against music-metadata (default: 200, 0 disables)
  --workers <n>             metadata worker threads: sets FOLEYARD_METADATA_WORKERS
                            (default: the pool's own default; 0 extracts in-process)
  --out <path>              JSON results path
                            (default: benchmarks/scan/results/<timestamp>.json)
  --seed <n>                RNG seed for row/file choices (default: 20261103)
  --keep                    keep the per-run work directories
  --timeout <minutes>       per-run process timeout (default: 45)
  --help                    show this message

The benchmark only ever opens a throwaway database copy under
benchmarks/scan/. It refuses %APPDATA%\\Foleyard, the checkout database and
the source database, and never writes to the library root.

Metadata extraction runs in the scanner's worker-thread pool. The launcher
bundles src/lib/metadata-worker.ts and points the pool at it
(FOLEYARD_METADATA_WORKER_PATH), so these numbers include worker startup and
thread CPU. Every run records the worker count actually used and the jobs
served in-process; if workers were requested and the pool fell back to
in-process extraction, the benchmark exits non-zero instead of reporting a
worker-less number.
`;

function parseArgs(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) continue;
    const [key, inline] = arg.slice(2).split("=");
    if (key === "help") {
      values.set("help", "true");
      continue;
    }
    if (key === "keep") {
      values.set("keep", "true");
      continue;
    }
    values.set(key, inline ?? argv[(index += 1)] ?? "");
  }

  const runs = Number(values.get("runs") ?? 3);
  if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs must be a positive integer");

  const verify = Number(values.get("verify-durations") ?? 200);
  if (!Number.isInteger(verify) || verify < 0) {
    throw new Error("--verify-durations must be a non-negative integer");
  }

  // null means "let the pool choose"; 0 is the in-process control arm.
  let workers = null;
  if (values.has("workers")) {
    const parsed = Number(values.get("workers"));
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error("--workers must be a non-negative integer (0 extracts in-process)");
    }
    workers = parsed;
  }

  const scenario = values.get("scenario") ?? "all";
  if (scenario !== "all" && !SCENARIOS.includes(scenario)) {
    throw new Error(`unknown --scenario ${scenario}; expected ${SCENARIOS.join(", ")} or all`);
  }

  const sourceDb = path.resolve(
    values.get("source-db") ?? process.env.FOLEYARD_BENCH_SOURCE_DB ?? REVIEW_SOURCE_DB,
  );
  const timeoutMinutes = Number(values.get("timeout") ?? 45);
  if (!Number.isFinite(timeoutMinutes) || timeoutMinutes <= 0) {
    throw new Error("--timeout must be a positive number of minutes");
  }

  return {
    scenarios: scenario === "all" ? SCENARIOS : [scenario],
    runs,
    root: path.resolve(values.get("root") ?? "P:\\SoundLibary"),
    sourceDb,
    verify,
    workers,
    seed: Number(values.get("seed") ?? 20261103),
    keep: values.get("keep") === "true",
    timeoutMs: timeoutMinutes * 60 * 1000,
    out: values.get("out") ? path.resolve(values.get("out")) : null,
    help: values.get("help") === "true",
  };
}

function resolveBun() {
  const candidates = [
    process.env.BUN_BINARY,
    process.env.BUN,
    process.platform === "win32"
      ? path.join(process.env.APPDATA ?? "", "npm", "node_modules", "bun", "bin", "bun.exe")
      : null,
    path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "bun.exe" : "bun"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return "bun";
}

function buildDriver() {
  fs.rmSync(GENERATED_DIR, { recursive: true, force: true });
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const build = spawnSync(resolveBun(), [path.join(HERE, "build.mjs")], {
    cwd: ROOT,
    encoding: "utf8",
    windowsHide: true,
  });
  if (build.status !== 0) {
    throw new Error(`bun build failed:\n${build.error ?? ""}${build.stderr ?? ""}${build.stdout ?? ""}`);
  }
  const driver = path.join(GENERATED_DIR, "driver.mjs");
  if (!fs.existsSync(driver)) throw new Error(`bun build produced no ${driver}`);
  const worker = path.join(GENERATED_DIR, "metadata-worker.mjs");
  if (!fs.existsSync(worker)) {
    throw new Error(`bun build produced no ${worker}; the pool would fall back in-process`);
  }
  return { driver, worker };
}

function assertSourceDatabase(sourceDb) {
  if (!fs.existsSync(sourceDb)) {
    throw new Error(
      `source database not found: ${sourceDb}\n` +
        "Pass --source-db <path> or set FOLEYARD_BENCH_SOURCE_DB.",
    );
  }
  const appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
  const desktopDir = path.resolve(appData, "Foleyard").toLowerCase();
  const resolved = path.resolve(sourceDb).toLowerCase();
  if (resolved === desktopDir || resolved.startsWith(`${desktopDir}${path.sep}`)) {
    throw new Error(
      `refusing to read the live desktop database ${sourceDb}; use a copy taken with ` +
        "`sqlite3 <live> \".backup '<copy>'\"`",
    );
  }
  if (path.resolve(sourceDb) === path.resolve(ROOT, "foleyard.sqlite")) {
    throw new Error("refusing to use the checkout database; pass a copy with --source-db");
  }
  if (fs.existsSync(`${sourceDb}-wal`) && fs.statSync(`${sourceDb}-wal`).size > 0) {
    console.warn(
      `[scan-bench] warning: ${sourceDb} has a non-empty -wal file; the copy may be inconsistent. ` +
        "Take a backup with the SQLite backup API instead.",
    );
  }
}

function copyDatabase(sourceDb, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(sourceDb, target);
  for (const suffix of ["-wal", "-shm"]) {
    if (fs.existsSync(`${sourceDb}${suffix}`)) {
      fs.copyFileSync(`${sourceDb}${suffix}`, `${target}${suffix}`);
    }
  }
}

/**
 * The point of this benchmark is to measure the shipped worker pool. A pool
 * that could not start silently extracts in-process and would report a
 * worker-less number as if it were the pool's, so a requested pool that did
 * not run is a hard failure, not a warning.
 */
function assertPoolUsage(output, opts) {
  for (const scan of output.scans ?? []) {
    const pool = scan.pool;
    if (!pool) {
      throw new Error(`${scan.label} recorded no metadata pool statistics; rebuild the driver`);
    }
    const didWork = pool.workerJobs > 0 || pool.inProcessJobs > 0;
    if (pool.requestedWorkers > 0 && didWork && pool.mode !== "workers") {
      throw new Error(
        `metadata pool fell back for ${scan.label}: mode=${pool.mode}, ` +
          `${pool.inProcessJobs} in-process job(s), ${pool.workerJobs} worker job(s). ` +
          "The worker bundle is built by scripts/performance/scan/build.mjs and passed through " +
          "FOLEYARD_METADATA_WORKER_PATH; check its stderr for the pool warning.",
      );
    }
    if (opts.workers !== null && pool.requestedWorkers !== opts.workers) {
      throw new Error(
        `${scan.label}: pool requested ${pool.requestedWorkers} worker(s), benchmark asked for ${opts.workers}`,
      );
    }
  }
}

function spawnDriver({ driver, worker, workers, args, dbPath, sourceDb, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      FOLEYARD_DATABASE_PATH: dbPath,
      FOLEYARD_BENCH_SOURCE_DB: sourceDb,
      // Point the pool at the bundle this launcher just built; without it the
      // driver has no Turbopack step and would extract in-process.
      FOLEYARD_METADATA_WORKER_PATH: worker,
    };
    if (workers !== null) env.FOLEYARD_METADATA_WORKERS = String(workers);
    else delete env.FOLEYARD_METADATA_WORKERS;
    delete env.FOLEYARD_DESKTOP;
    delete env.SOUNDSLOP_DESKTOP;

    const child = spawn(process.execPath, ["--expose-gc", driver, ...args], {
      cwd: ROOT,
      env,
      stdio: ["ignore", "pipe", "inherit"],
      windowsHide: true,
    });

    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("driver timed out"));
    }, timeoutMs);

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`driver exited with code ${code}`));
        return;
      }
      const line = stdout.split(/\r?\n/).find((entry) => entry.startsWith("__BENCH_JSON__"));
      if (!line) {
        reject(new Error("driver produced no result line"));
        return;
      }
      try {
        resolve(JSON.parse(line.slice("__BENCH_JSON__".length)));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function medianOf(runs, read) {
  return median(runs.map(read));
}

function summarizeScan(scans) {
  return {
    wallMs: medianOf(scans, (scan) => scan.wallMs),
    cpuUserMs: medianOf(scans, (scan) => scan.cpuUserMs),
    cpuSysMs: medianOf(scans, (scan) => scan.cpuSysMs),
    filesPerSec: medianOf(scans, (scan) => scan.filesPerSec),
    peakRssMb: medianOf(scans, (scan) => scan.peakRssMb),
    maxRssMb: medianOf(scans, (scan) => scan.maxRssMb),
    eventLoop: {
      p50: medianOf(scans, (scan) => scan.eventLoop.p50),
      p99: medianOf(scans, (scan) => scan.eventLoop.p99),
      max: medianOf(scans, (scan) => scan.eventLoop.max),
    },
    pool: {
      requestedWorkers: scans[0].pool.requestedWorkers,
      workers: medianOf(scans, (scan) => scan.pool.workers),
      mode: scans.every((scan) => scan.pool.mode === scans[0].pool.mode)
        ? scans[0].pool.mode
        : scans.map((scan) => scan.pool.mode).join("/"),
      workerJobs: medianOf(scans, (scan) => scan.pool.workerJobs),
      inProcessJobs: medianOf(scans, (scan) => scan.pool.inProcessJobs),
      failedJobs: medianOf(scans, (scan) => scan.pool.failedJobs),
      restarts: medianOf(scans, (scan) => scan.pool.restarts),
    },
    walGrowthBytes: medianOf(scans, (scan) => scan.walGrowthBytes),
    walPeakGrowthBytes: medianOf(scans, (scan) => scan.walPeakGrowthBytes),
    dbGrowthBytes: medianOf(scans, (scan) => scan.dbGrowthBytes),
    status: Object.fromEntries(
      Object.keys(scans[0].status).map((key) => [key, medianOf(scans, (scan) => scan.status[key])]),
    ),
    arrivals: medianOf(scans, (scan) => scan.arrivals),
  };
}

function summarizeAutoTag(tags) {
  return {
    wallMs: medianOf(tags, (tag) => tag.wallMs),
    cpuUserMs: medianOf(tags, (tag) => tag.cpuUserMs),
    cpuSysMs: medianOf(tags, (tag) => tag.cpuSysMs),
    peakRssMb: medianOf(tags, (tag) => tag.peakRssMb),
    eventLoop: {
      p50: medianOf(tags, (tag) => tag.eventLoop.p50),
      p99: medianOf(tags, (tag) => tag.eventLoop.p99),
      max: medianOf(tags, (tag) => tag.eventLoop.max),
    },
    submittedJobs: medianOf(tags, (tag) => tag.submittedJobs),
    submittedFiles: medianOf(tags, (tag) => tag.submittedFiles),
    settled: tags.every((tag) => tag.settled),
  };
}

function format(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return value.toFixed(digits);
}

function table(rows) {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => String(row[column]).length)));
  return rows
    .map((row) => row.map((cell, column) => String(cell).padEnd(widths[column])).join("  "))
    .join("\n");
}

function printTimingTable(entries) {
  const rows = [
    ["scenario", "run", "wall ms", "cpu user", "cpu sys", "files/s", "peak RSS MB", "maxRSS MB", "el p50", "el p99", "el max", "workers", "worker jobs", "in-proc jobs", "jobs"],
  ];
  for (const entry of entries) {
    rows.push([
      entry.label,
      entry.run,
      format(entry.wallMs),
      format(entry.cpuUserMs),
      format(entry.cpuSysMs),
      format(entry.filesPerSec),
      format(entry.peakRssMb),
      format(entry.maxRssMb),
      format(entry.eventLoop.p50),
      format(entry.eventLoop.p99),
      format(entry.eventLoop.max),
      entry.pool ? format(entry.pool.workers) : "-",
      entry.pool ? format(entry.pool.workerJobs) : "-",
      entry.pool ? format(entry.pool.inProcessJobs) : "-",
      format(entry.jobs),
    ]);
  }
  console.log(table(rows));
}

function printWorkTable(entries) {
  const rows = [
    ["scenario", "run", "discovered", "indexed", "skipped", "metadata", "added", "updated", "removed", "failed", "arrivals", "wal peak +KB", "db +MB"],
  ];
  for (const entry of entries) {
    rows.push([
      entry.label,
      entry.run,
      format(entry.status.discovered),
      format(entry.status.indexed),
      format(entry.status.skipped),
      format(entry.status.metadataProcessed),
      format(entry.status.added),
      format(entry.status.updated),
      format(entry.status.removed),
      format(entry.status.failed),
      format(entry.arrivals),
      format((entry.walPeakGrowthBytes ?? entry.walGrowthBytes) / 1024),
      format(entry.dbGrowthBytes / 2 ** 20, 1),
    ]);
  }
  console.log(table(rows));
}

function printVerifyTable(rows) {
  const header = ["scenario", "run", "checked", "dur off >1%", "rate", "channels", "errors", "Designed Kick (96 kHz) s", "DK ok"];
  console.log(
    table([
      header,
      ...rows.map((row) => [
        row.label,
        row.run,
        format(row.verify.checked),
        format(row.verify.durationOff),
        format(row.verify.sampleRateMismatch),
        format(row.verify.channelsMismatch),
        format(row.verify.errors),
        row.verify.designedKick.storedDurations.join(",") || "-",
        row.verify.designedKick.count === 0
          ? "n/a"
          : row.verify.designedKick.matchesActual && row.verify.designedKick.aboutEightSeconds
            ? "yes"
            : "NO",
      ]),
    ]),
  );
  const worst = rows.flatMap((row) => row.verify.worst.map((file) => ({ ...file, label: row.label })));
  if (worst.length > 0) {
    console.log("\nWorst duration deltas:");
    for (const file of worst.sort((a, b) => b.deltaPct - a.deltaPct).slice(0, 5)) {
      console.log(
        `  ${file.label}: ${file.deltaPct.toFixed(2)}%  stored ${format(file.stored, 4)}s  actual ${format(file.actual, 4)}s  ${file.path}`,
      );
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  if (!fs.existsSync(opts.root)) throw new Error(`library root not found: ${opts.root}`);
  if (opts.scenarios.some((scenario) => scenario === "nochange" || scenario === "touch50")) {
    assertSourceDatabase(opts.sourceDb);
  }

  console.log(`[scan-bench] building driver and metadata worker with ${resolveBun()}`);
  const built = buildDriver();
  console.log(
    `[scan-bench] metadata workers: ${opts.workers === null ? "pool default (clamp(cores - 2, 2, 4))" : `${opts.workers}${opts.workers === 0 ? " (in-process control)" : ""}`}`,
  );
  console.log(`[scan-bench] metadata worker bundle: ${built.worker}`);

  let fixtures = null;
  if (opts.scenarios.includes("flat10k")) {
    console.log(`[scan-bench] preparing flat fixture library in ${FIXTURE_DIR}`);
    fixtures = ensureFlatFixtures(FIXTURE_DIR, opts.seed);
    console.log(
      `[scan-bench] flat fixtures ${fixtures.generated ? "generated" : "reused"}: ${fixtures.seeds.count} WAVs`,
    );
  }

  const sessionStamp = new Date().toISOString().replace(/[:.]/g, "-");
  const sessionDir = path.join(BENCH_ROOT, "work", sessionStamp);
  fs.mkdirSync(sessionDir, { recursive: true });

  const results = {
    generatedAt: new Date().toISOString(),
    command: process.argv.join(" "),
    machine: {
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      cpu: os.cpus()[0]?.model ?? "unknown",
      logicalCpus: os.cpus().length,
      totalMemoryGb: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
      node: process.version,
    },
    options: { ...opts, sourceDb: opts.sourceDb },
    metadataPool: {
      /** null = the pool's own default (clamp(cores - 2, 2, 4)). */
      requestedWorkers: opts.workers,
      workerBundle: built.worker,
      env: { FOLEYARD_METADATA_WORKER_PATH: built.worker, FOLEYARD_METADATA_WORKERS: opts.workers },
    },
    fixtures: fixtures?.seeds ?? null,
    scenarios: {},
    notes: [
      "Scans run through src/lib/scanner/run-scan.ts (startScan/getScanStatus).",
      "Metadata extraction runs in the scanner's worker-thread pool, loaded from the metadata-worker.mjs bundle built next to the driver.",
      "Every run uses a throwaway database under benchmarks/scan/; the library root is read-only.",
      "Peak RSS is sampled every 10 ms and includes the ~285 MB Drizzle module baseline.",
      "Wall time uses the scanner's last repository call as the end marker; observedWallMs is the 100 ms poll observation.",
      "CPU is process-wide (process.cpuUsage()) and includes worker-thread time; event-loop delay is measured on the main thread.",
      "workers/worker jobs/in-proc jobs are the pool's getStats() differenced across each scan; in-proc jobs mean extraction happened on the main thread.",
      "Non-autotag scenarios disable the Auto Tag extension so no post-scan jobs run; arrivals are added + updated.",
      "OS caches are not flushed: cold means an empty database, not cold physical storage.",
    ],
  };

  const timingEntries = [];
  const workEntries = [];
  const verifyRows = [];

  for (const scenario of opts.scenarios) {
    const fixtureRoot = scenario === "flat10k" ? FIXTURE_DIR : opts.root;
    const runs = [];

    for (let run = 1; run <= opts.runs; run += 1) {
      const workDir = path.join(sessionDir, `${scenario}-${run}`);
      fs.rmSync(workDir, { recursive: true, force: true });
      fs.mkdirSync(workDir, { recursive: true });
      const dbPath = path.join(workDir, `${scenario}.sqlite`);
      if (scenario === "nochange" || scenario === "touch50") {
        copyDatabase(opts.sourceDb, dbPath);
      }

      console.log(`\n[scan-bench] ${scenario} run ${run}/${opts.runs} (db ${dbPath})`);
      const output = await spawnDriver({
        driver: built.driver,
        worker: built.worker,
        workers: opts.workers,
        dbPath,
        sourceDb: opts.sourceDb,
        timeoutMs: opts.timeoutMs,
        args: [
          "--scenario",
          scenario,
          "--db",
          dbPath,
          "--root",
          fixtureRoot,
          "--seed",
          String(opts.seed),
          "--verify",
          String(opts.verify),
          "--autotag",
          scenario === "autotag" ? "on" : "off",
        ],
      });
      assertPoolUsage(output, opts);
      runs.push(output);

      const scanEntries = output.scans.map((scan) => ({ ...scan, run }));
      const autoTagEntries = output.autoTag
        ? [
            {
              ...output.autoTag,
              label: "autotag.jobs",
              run,
              filesPerSec: null,
              status: {},
              arrivals: output.autoTag.arrivals,
              walGrowthBytes: null,
              walPeakGrowthBytes: null,
              dbGrowthBytes: null,
              jobs: output.autoTag.submittedJobs,
            },
          ]
        : [];
      timingEntries.push(...scanEntries, ...autoTagEntries);
      workEntries.push(...scanEntries, ...autoTagEntries);
      if (output.verify) verifyRows.push({ label: scenario, run, verify: output.verify });

      if (!opts.keep) fs.rmSync(workDir, { recursive: true, force: true });
    }

    results.scenarios[scenario] = {
      runs,
      medians: {
        scans: Object.fromEntries(
          [...new Set(runs.flatMap((run) => run.scans.map((scan) => scan.label)))].map((label) => [
            label,
            summarizeScan(
              runs.flatMap((run) => run.scans.filter((scan) => scan.label === label)),
            ),
          ]),
        ),
        autoTag: runs[0]?.autoTag ? summarizeAutoTag(runs.map((run) => run.autoTag)) : null,
        verify: runs[0]?.verify
          ? {
              durationOff: median(runs.map((run) => run.verify.durationOff)),
              checked: median(runs.map((run) => run.verify.checked)),
            }
          : null,
      },
    };

    // Median rows are printed after every run so each scenario stays readable.
    for (const [label, summary] of Object.entries(results.scenarios[scenario].medians.scans)) {
      timingEntries.push({ ...summary, label: `${label}`, run: "median", jobs: null });
      workEntries.push({ ...summary, label: `${label}`, run: "median" });
    }
    if (results.scenarios[scenario].medians.autoTag) {
      const summary = results.scenarios[scenario].medians.autoTag;
      timingEntries.push({ ...summary, label: "autotag.jobs", run: "median", jobs: summary.submittedJobs });
      workEntries.push({
        ...summary,
        label: "autotag.jobs",
        run: "median",
        status: {},
        arrivals: summary.submittedFiles,
        walGrowthBytes: null,
        walPeakGrowthBytes: null,
        dbGrowthBytes: null,
      });
    }
  }

  console.log("\nTiming");
  printTimingTable(timingEntries);
  console.log("\nScan status and I/O");
  printWorkTable(workEntries);
  if (verifyRows.length > 0) {
    console.log("\nDuration verification (music-metadata parseFile, duration: true)");
    printVerifyTable(verifyRows);
  }

  const outPath = opts.out ?? path.join(BENCH_ROOT, "results", `${sessionStamp}.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`);
  const latestPath = path.join(BENCH_ROOT, "results", "latest.json");
  fs.mkdirSync(path.dirname(latestPath), { recursive: true });
  fs.writeFileSync(latestPath, `${JSON.stringify(results, null, 2)}\n`);
  console.log(`\n[scan-bench] wrote ${outPath}`);
  if (!opts.keep) {
    fs.rmSync(sessionDir, { recursive: true, force: true });
  } else {
    console.log(`[scan-bench] kept work databases in ${sessionDir}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
