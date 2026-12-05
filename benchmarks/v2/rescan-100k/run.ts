/**
 * Unchanged 100k-file rescan.
 *
 * All arms run against a fresh copy of the same seeded production database and
 * the same deterministic 100k tree. The only differences are how files are
 * discovered/stat'ed and how the reconcile is expressed:
 *
 *   production    shipped walk + shipped 32-way stat + shipped repository calls
 *   node-narrow   same walk/stat, one narrow SQL read + one touch statement
 *   native-walk   Go sidecar walk/stat, then the same narrow storage path
 *
 * Usage: npx tsx benchmarks/v2/rescan-100k/run.ts [--runs 3] [--warmup 1] [--out DIR]
 */
import { execFile, spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ensureDir } from "../lib/fixtures";

import {
  compareToBaseline,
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
  type WorkOutput,
} from "../lib/harness";
import { openProductionDb, resultsRoot, type ProductionConnection } from "../lib/production";
import {
  copySeedDatabase,
  ensureRescanFixture,
  type RescanFixture,
} from "./fixture";
import {
  runNativeWalkArm,
  runNodeNarrowArm,
  runProductionArm,
  type ArmContext,
  type ArmOutput,
  type StatEntry,
} from "./arms";

const BENCHMARK = "rescan-100k";
const SUBJECT = "unchanged 100k rescan";
const here = path.dirname(fileURLToPath(import.meta.url));

type Arm = "production" | "node-narrow" | "native-walk";

interface Slot {
  dbPath: string;
  connection: ProductionConnection;
}

interface WalkerState {
  ok: boolean;
  exe?: string;
  reason?: string;
}

function ensureWalker(fixture: RescanFixture): WalkerState {
  const source = path.join(here, "walker.go");
  const exe = path.join(fixture.root, "walker.exe");

  const goVersion = spawnSync("go", ["version"], { encoding: "utf8", windowsHide: true });
  if (goVersion.error || goVersion.status !== 0) {
    return {
      ok: false,
      reason: `go toolchain unavailable: ${goVersion.error?.message ?? goVersion.stderr ?? "unknown"}`,
    };
  }

  let needsBuild = true;
  try {
    needsBuild = statSync(exe).mtimeMs < statSync(source).mtimeMs;
  } catch {
    needsBuild = true;
  }
  if (needsBuild) {
    const build = spawnSync("go", ["build", "-o", exe, source], {
      cwd: here,
      encoding: "utf8",
      windowsHide: true,
    });
    if (build.error || build.status !== 0) {
      return {
        ok: false,
        reason: `go build failed: ${build.error?.message ?? (build.stderr || build.stdout)?.trim() ?? "unknown"}`,
      };
    }
  }
  return { ok: true, exe, reason: goVersion.stdout.trim() };
}

function runWalker(exe: string, root: string): Promise<{ stats: StatEntry[]; ms: number }> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    execFile(
      exe,
      [root],
      { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`go walker failed: ${error.message}${stderr ? ` (${stderr.trim()})` : ""}`));
          return;
        }
        const ms = performance.now() - started;
        const stats: StatEntry[] = [];
        for (const line of stdout.split("\n")) {
          if (!line) continue;
          const parsed = JSON.parse(line) as StatEntry;
          stats.push({ path: parsed.path, size: parsed.size, mtimeMs: parsed.mtimeMs });
        }
        resolve({ stats, ms });
      },
    );
  });
}

async function copySlots(fixture: RescanFixture, arm: Arm, count: number): Promise<string[]> {
  // Copying the ~110 MB seed is done for every arm/iteration before any
  // measurement starts, so this I/O (and the AV scan it triggers) cannot leak
  // into another arm's measured window. Working copies live in the OS temp
  // directory, not in the worktree.
  const workRoot = path.join(os.tmpdir(), "opencode", "foleyard-rescan-100k");
  await ensureDir(workRoot);
  const paths: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const dbPath = path.join(workRoot, `work-${arm}-${process.pid}-${index}.sqlite`);
    await copySeedDatabase(fixture.seedDb, dbPath);
    paths.push(dbPath);
  }
  return paths;
}

function openSlots(paths: readonly string[]): Slot[] {
  return paths.map((dbPath) => ({ dbPath, connection: openProductionDb(dbPath) }));
}

async function disposeSlots(slots: readonly Slot[]): Promise<void> {
  for (const slot of slots) {
    try {
      slot.connection.sqlite.close();
    } catch {
      // Already closed.
    }
    await rm(slot.dbPath, { force: true });
    await rm(`${slot.dbPath}-wal`, { force: true });
    await rm(`${slot.dbPath}-shm`, { force: true });
  }
}

function phaseNotes(samples: Record<string, number[]>): string[] {
  return Object.keys(samples)
    .sort()
    .map((name) => `phase:${name}=${round(median(samples[name]!) ?? 0, 1)}`);
}

async function main(): Promise<void> {
  const args = parseArgs();
  const runs = numberFlag(args, "runs", 3);
  const warmup = numberFlag(args, "warmup", 1);
  const out = stringFlag(args, "out", resultsRoot());

  if (runs < 1) throw new Error("--runs must be at least 1");
  if (warmup < 0) throw new Error("--warmup must be >= 0");

  const fixture = await ensureRescanFixture();
  console.log(
    `fixture: ${fixture.files} files, ${fixture.bytes} bytes, ${fixture.changed} changed (${fixture.generated ? "generated" : "reused"})`,
  );
  console.log(`fixture: ${fixture.libraryRoot}`);
  const walker = ensureWalker(fixture);
  if (walker.ok) console.log(`walker: built at ${walker.exe}`);
  else console.log(`walker: unavailable (${walker.reason})`);

  const fixtureInfo = {
    path: fixture.libraryRoot,
    files: fixture.files,
    bytes: fixture.bytes,
  };
  const fixtureNotes = [
    `fixture:generated=${fixture.generated}`,
    "fixture:zero-byte wav files across 100 directories",
    "changed:disk mtime of every 100th file is seed mtime + 60000ms",
    "excluded:seed database copy and connection open happen before the measured window",
    "excluded:working database copies live in the OS temp directory",
    "included:parity hash read (phase:hash) runs inside the measured window",
  ];

  async function runArm(
    arm: Arm,
    options: MeasureOptions,
    slotPaths: readonly string[],
  ): Promise<BenchResult> {
    const slots = openSlots(slotPaths);
    const samples: Record<string, number[]> = {};
    let slotIndex = 0;
    try {
      return await runMeasured(options, async (iteration, isWarmup): Promise<WorkOutput> => {
        const slot = slots[slotIndex];
        slotIndex += 1;
        if (!slot) throw new Error("ran out of fixture database copies");
        const context: ArmContext = {
          libraryRoot: fixture.libraryRoot,
          connection: slot.connection,
        };

        let output: ArmOutput;
        if (arm === "production") {
          output = await runProductionArm(context);
        } else if (arm === "node-narrow") {
          output = await runNodeNarrowArm(context);
        } else {
          const walked = await runWalker(walker.exe!, fixture.libraryRoot);
          if (walked.stats.length !== fixture.files) {
            throw new Error(
              `go walker found ${walked.stats.length} files, expected ${fixture.files}`,
            );
          }
          output = await runNativeWalkArm(context, walked.stats, walked.ms);
        }

        let notes: string[] = [];
        if (!isWarmup) {
          for (const [name, value] of Object.entries(output.phases)) {
            (samples[name] ??= []).push(value);
          }
          if (iteration === runs - 1) notes = phaseNotes(samples);
        }

        return {
          outputHash: output.outputHash,
          checksum: `files=${output.counts.files},removed=${output.counts.removed},changed=${output.counts.changed}`,
          notes,
        };
      });
    } finally {
      await disposeSlots(slots);
    }
  }

  const baseOptions = {
    benchmark: BENCHMARK,
    fixture: fixtureInfo,
    warmup,
    runs,
    subject: SUBJECT,
  };

  const slotsPerArm = warmup + runs;
  console.log(`fixture: copying ${slotsPerArm} seed databases per arm (before measuring)`);
  const productionSlots = await copySlots(fixture, "production", slotsPerArm);
  const nodeNarrowSlots = await copySlots(fixture, "node-narrow", slotsPerArm);
  const nativeWalkSlots = walker.ok ? await copySlots(fixture, "native-walk", slotsPerArm) : [];

  console.log(`\n=== production (baseline) ===`);
  const production = await runArm(
    "production",
    {
      ...baseOptions,
      language: "production",
      implementation: "production walk + 32-way stat + repository reconcile calls",
      role: "baseline",
      notes: [
        ...fixtureNotes,
        "calls: productionWalk, statAll(32), getFilesByPaths(500), getScanCleanupRows, batchTouchActiveFiles, batchUpsertFiles",
        "removed:production cleanup projection + JS Set diff (0 removed)",
      ],
    },
    productionSlots,
  );
  console.log(summaryLine(production));

  console.log(`\n=== node-narrow (candidate) ===`);
  const nodeNarrow = compareToBaseline(
    await runArm(
      "node-narrow",
      {
        ...baseOptions,
        language: "node-narrow",
        implementation: "production walk + 32-way stat + narrow SQL read/touch",
        role: "candidate",
        baseline: "production",
        notes: [
          ...fixtureNotes,
          "read:SELECT id,path,file_size,mtime_ms,removed_at,directory,library_root FROM files",
          "touch:one UPDATE files SET last_scanned_at,updated_at WHERE removed_at IS NULL (last_scanned_at is read by getFileIdsScannedSince)",
        ],
      },
      nodeNarrowSlots,
    ),
    production,
  );
  console.log(summaryLine(nodeNarrow));

  let nativeWalk: BenchResult;
  if (walker.ok) {
    console.log(`\n=== native-walk (candidate) ===`);
    nativeWalk = compareToBaseline(
      await runArm(
        "native-walk",
        {
          ...baseOptions,
          language: "native-walk",
          implementation: "Go walker (walk + stat, JSONL) + narrow SQL read/touch",
          role: "candidate",
          baseline: "production",
          notes: [
            ...fixtureNotes,
            "sidecar:Go walker enumerates *.wav and prints JSONL {path,size,mtimeMs}",
            "excluded:Go child CPU and RSS are not part of the Node process CPU/RSS",
            "phase:walk includes spawning the Go child, walk, stat and JSONL parse; phase:stat=0",
          ],
        },
        nativeWalkSlots,
      ),
      production,
    );
    console.log(summaryLine(nativeWalk));
  } else {
    nativeWalk = unavailableResult({
      ...baseOptions,
      language: "native-walk",
      implementation: "Go walker (walk + stat, JSONL) + narrow SQL read/touch",
      role: "candidate",
      baseline: "production",
      reason: walker.reason ?? "go walker unavailable",
      notes: fixtureNotes,
    });
    console.log(summaryLine(nativeWalk));
  }

  const results = [production, nodeNarrow, nativeWalk];
  const files = await writeResults(out, results);
  for (const file of files) console.log(`wrote ${file}`);

  const parity = nodeNarrow.parity === "pass" && nativeWalk.parity === "pass";
  console.log(`\nparity: ${parity ? "pass" : nativeWalk.role === "unavailable" ? "production vs node-narrow only" : "FAIL"}`);
  console.log(`checksum: ${production.checksum}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
