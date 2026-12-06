/**
 * watch-incremental: one add + one modify + one delete at 100k files.
 *
 * baseline `full-rescan`          production walk/stat/repository rescan after
 *                                 each change (3 full rescans per iteration)
 * candidate `incremental-watch`   recursive fs.watch + 50 ms debounce + one
 *                                 production upsert/mark-removed per path
 *
 * Both arms must end with the same parity hash as an untimed full rescan of
 * the final tree.
 */
import { performance } from "node:perf_hooks";
import path from "node:path";
import { unlink, utimes, writeFile } from "node:fs/promises";

import {
  compareToBaseline,
  numberFlag,
  parseArgs,
  round,
  runMeasured,
  stringFlag,
  summaryLine,
  unavailableResult,
  writeResults,
  type BenchResult,
} from "../lib/harness";
import { openProductionDb, resultsRoot } from "../lib/production";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import {
  ADDED_MTIME_MS,
  MODIFIED_MTIME_MS,
  NOW,
  REMOVED_AT,
  applyScenarioChanges,
  assertRowState,
  checksum,
  ensureFixture,
  parityHash,
  resetToSeed,
  type ExpectedRowState,
  type FixturePaths,
} from "./fixture";
import { fullRescan } from "./full-rescan";
import {
  DEBOUNCE_MS,
  IncrementalWatcher,
  WatcherUnavailableError,
} from "./watcher";

const BENCHMARK = "watch-incremental";
const SUBJECT = "one add + modify + delete at 100k";

type Connection = ReturnType<typeof openProductionDb>;

interface PhaseSample {
  warmup: boolean;
  add: number;
  modify: number;
  delete: number;
  total: number;
  prepare: number;
  watcherSetup: number;
  watcherClose: number;
  hash: number;
  dbClose: number;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return round(value, 3);
}

function closeConnection(connection: Connection): void {
  try {
    connection.sqlite.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    connection.sqlite.close();
  }
}

function fixtureInfo(fx: FixturePaths) {
  return { path: fx.root, files: fx.files, bytes: 0 };
}

function baseNotes(fx: FixturePaths, extra: string[]): string[] {
  return [`fixture:files=${fx.files}`, `fixture:bytes=0`, ...extra];
}

function measuredNotes(samples: readonly PhaseSample[]): string[] {
  const measured = samples.filter((sample) => !sample.warmup);
  return [
    `phase:add=${medianOf(measured.map((sample) => sample.add))}ms`,
    `phase:modify=${medianOf(measured.map((sample) => sample.modify))}ms`,
    `phase:delete=${medianOf(measured.map((sample) => sample.delete))}ms`,
  ];
}

async function timedPhase(mutate: () => Promise<void>, makeQueryable: () => Promise<void>): Promise<number> {
  const started = performance.now();
  await mutate();
  await makeQueryable();
  return performance.now() - started;
}

/**
 * Untimed expected-final-state hash: apply the same three changes to the tree
 * once, run one full production rescan against the seed database, then restore
 * seed state. Both arms assert every measured run ends at this hash.
 */
async function computeExpectedHash(fx: FixturePaths): Promise<string> {
  await resetToSeed(fx);
  await applyScenarioChanges(fx);
  const connection = openProductionDb(fx.workDb);
  try {
    const repo = new SqliteAudioFileRepository(connection.sqlite);
    await fullRescan(fx.root, repo, NOW, REMOVED_AT);
    return parityHash(connection.sqlite);
  } finally {
    closeConnection(connection);
    await resetToSeed(fx);
  }
}

async function measureCandidate(
  fx: FixturePaths,
  expectedHash: string,
  options: { runs: number; warmup: number },
): Promise<BenchResult> {
  const samples: PhaseSample[] = [];
  const events: number[] = [];
  const flushes: number[] = [];

  const result = await runMeasured(
    {
      benchmark: BENCHMARK,
      language: "incremental-watch",
      implementation:
        "fs.watch recursive + 50ms debounce; stat one path; production batchUpsertFiles / batchMarkRemoved",
      fixture: fixtureInfo(fx),
      warmup: options.warmup,
      runs: options.runs,
      role: "candidate",
      baseline: "full-rescan",
      subject: SUBJECT,
      notes: baseNotes(fx, [`watch:debounce=${DEBOUNCE_MS}ms`, "watch:no-tree-rescan"]),
    },
    async (_iteration, warmup) => {
      const prepareStarted = performance.now();
      await resetToSeed(fx);
      const connection = openProductionDb(fx.workDb);
      const repo = new SqliteAudioFileRepository(connection.sqlite);
      const prepare = performance.now() - prepareStarted;

      const setupStarted = performance.now();
      const watcher = new IncrementalWatcher(fx.root, repo, connection.sqlite);
      watcher.start();
      await new Promise<void>((resolve) => setImmediate(resolve));
      const watcherSetup = performance.now() - setupStarted;
      let watcherClosed = false;
      let connectionClosed = false;

      try {
        const add = await timedPhase(
          async () => {
            await writeFile(fx.added.path, Buffer.alloc(0));
            await utimes(fx.added.path, new Date(ADDED_MTIME_MS), new Date(ADDED_MTIME_MS));
          },
          async () => {
            await watcher.waitFor(fx.added.path, {
              removed: false,
              fileSize: 0,
              mtimeMs: ADDED_MTIME_MS,
            });
            watcher.assertRow(fx.added.path, {
              removed: false,
              fileSize: 0,
              mtimeMs: ADDED_MTIME_MS,
            });
          },
        );

        const modify = await timedPhase(
          async () => {
            await writeFile(fx.modified.path, Buffer.from([0x2a]));
            await utimes(
              fx.modified.path,
              new Date(MODIFIED_MTIME_MS),
              new Date(MODIFIED_MTIME_MS),
            );
          },
          async () => {
            await watcher.waitFor(fx.modified.path, {
              removed: false,
              fileSize: 1,
              mtimeMs: MODIFIED_MTIME_MS,
            });
            watcher.assertRow(fx.modified.path, {
              removed: false,
              fileSize: 1,
              mtimeMs: MODIFIED_MTIME_MS,
            });
          },
        );

        const remove = await timedPhase(
          async () => {
            await unlink(fx.deleted.path);
          },
          async () => {
            await watcher.waitFor(fx.deleted.path, { removed: true });
            watcher.assertRow(fx.deleted.path, { removed: true });
          },
        );

        await watcher.drain();
        const hashStarted = performance.now();
        const hash = parityHash(connection.sqlite);
        const hashMs = performance.now() - hashStarted;
        const closeStarted = performance.now();
        await watcher.close();
        watcherClosed = true;
        const watcherClose = performance.now() - closeStarted;
        if (hash !== expectedHash) {
          throw new Error(`incremental parity mismatch: ${hash} != ${expectedHash}`);
        }
        const dbCloseStarted = performance.now();
        closeConnection(connection);
        connectionClosed = true;
        const dbClose = performance.now() - dbCloseStarted;
        samples.push({
          warmup,
          add,
          modify,
          delete: remove,
          total: add + modify + remove,
          prepare,
          watcherSetup,
          watcherClose,
          hash: hashMs,
          dbClose,
        });
        events.push(watcher.stats.events);
        flushes.push(watcher.stats.flushes);
        return {
          outputHash: hash,
          checksum: checksum(fx.files),
        };
      } finally {
        if (!watcherClosed) await watcher.close();
        if (!connectionClosed) closeConnection(connection);
      }
    },
  );

  const measured = samples.filter((sample) => !sample.warmup);
  const unaccounted = measured.map((sample, index) => {
    const sampled = result.runs[index]?.ms ?? 0;
    return (
      sampled -
      (sample.prepare +
        sample.watcherSetup +
        sample.total +
        sample.hash +
        sample.watcherClose +
        sample.dbClose)
    );
  });
  result.notes.push(
    ...measuredNotes(measured),
    `phase:total=${medianOf(measured.map((sample) => sample.total))}ms`,
    `phase:watcherSetup=${medianOf(measured.map((sample) => sample.watcherSetup))}ms`,
    `phase:watcherClose=${medianOf(measured.map((sample) => sample.watcherClose))}ms`,
    `phase:prepare=${medianOf(measured.map((sample) => sample.prepare))}ms (reset tree + seed copy + open)`,
    `phase:hash=${medianOf(measured.map((sample) => sample.hash))}ms`,
    `phase:dbClose=${medianOf(measured.map((sample) => sample.dbClose))}ms`,
    `phase:unaccounted=${medianOf(unaccounted)}ms (harness sample minus the phases above)`,
    "phase:fullRescan=0ms (none; parity rescan is untimed)",
    `watch:events=${medianOf(events)}`,
    `watch:flushes=${medianOf(flushes)}`,
    "note: medianMs includes prepare + watcher setup/teardown + parity hash, not just the 3 changes",
    `parity:expected=${expectedHash}`,
  );
  return result;
}

async function measureBaseline(
  fx: FixturePaths,
  expectedHash: string,
  options: { runs: number; warmup: number },
): Promise<BenchResult> {
  const samples: PhaseSample[] = [];

  const result = await runMeasured(
    {
      benchmark: BENCHMARK,
      language: "full-rescan",
      implementation:
        "productionWalk + statAll + getFilesByPaths(500) + cleanup diff + batchTouchActiveFiles / batchUpsertFiles / batchMarkRemoved, after each change",
      fixture: fixtureInfo(fx),
      warmup: options.warmup,
      runs: options.runs,
      role: "baseline",
      baseline: null,
      subject: SUBJECT,
      notes: baseNotes(fx, [
        "scan:3-full-rescans-per-iteration",
        `scan:readChunk=500`,
      ]),
    },
    async (_iteration, warmup) => {
      const prepareStarted = performance.now();
      await resetToSeed(fx);
      const connection = openProductionDb(fx.workDb);
      const repo = new SqliteAudioFileRepository(connection.sqlite);
      const prepare = performance.now() - prepareStarted;

      const rescanAndAssert = async (states: Array<{ path: string; expected: ExpectedRowState }>) => {
        await fullRescan(fx.root, repo, NOW, REMOVED_AT);
        for (const state of states) assertRowState(connection.sqlite, state.path, state.expected);
      };
      let connectionClosed = false;

      try {
        const add = await timedPhase(
          async () => {
            await writeFile(fx.added.path, Buffer.alloc(0));
            await utimes(fx.added.path, new Date(ADDED_MTIME_MS), new Date(ADDED_MTIME_MS));
          },
          () =>
            rescanAndAssert([
              { path: fx.added.path, expected: { removed: false, fileSize: 0, mtimeMs: ADDED_MTIME_MS } },
            ]),
        );

        const modify = await timedPhase(
          async () => {
            await writeFile(fx.modified.path, Buffer.from([0x2a]));
            await utimes(
              fx.modified.path,
              new Date(MODIFIED_MTIME_MS),
              new Date(MODIFIED_MTIME_MS),
            );
          },
          () =>
            rescanAndAssert([
              { path: fx.modified.path, expected: { removed: false, fileSize: 1, mtimeMs: MODIFIED_MTIME_MS } },
            ]),
        );

        const remove = await timedPhase(
          async () => {
            await unlink(fx.deleted.path);
          },
          () => rescanAndAssert([{ path: fx.deleted.path, expected: { removed: true } }]),
        );

        const hashStarted = performance.now();
        const hash = parityHash(connection.sqlite);
        const hashMs = performance.now() - hashStarted;
        if (hash !== expectedHash) {
          throw new Error(`full-rescan parity mismatch: ${hash} != ${expectedHash}`);
        }
        const dbCloseStarted = performance.now();
        closeConnection(connection);
        connectionClosed = true;
        const dbClose = performance.now() - dbCloseStarted;
        samples.push({
          warmup,
          add,
          modify,
          delete: remove,
          total: add + modify + remove,
          prepare,
          watcherSetup: 0,
          watcherClose: 0,
          hash: hashMs,
          dbClose,
        });
        return {
          outputHash: hash,
          checksum: checksum(fx.files),
          notes: ["scan:rescans=3"],
        };
      } finally {
        if (!connectionClosed) closeConnection(connection);
      }
    },
  );

  const measured = samples.filter((sample) => !sample.warmup);
  const unaccounted = measured.map((sample, index) => {
    const sampled = result.runs[index]?.ms ?? 0;
    return sampled - (sample.prepare + sample.total + sample.hash + sample.dbClose);
  });
  result.notes.push(
    ...measuredNotes(measured),
    `phase:fullRescan=${medianOf(measured.map((sample) => sample.total))}ms`,
    `phase:watcherSetup=0ms`,
    `phase:watcherClose=0ms`,
    `phase:debounce=0ms`,
    `phase:prepare=${medianOf(measured.map((sample) => sample.prepare))}ms (reset tree + seed copy + open)`,
    `phase:hash=${medianOf(measured.map((sample) => sample.hash))}ms`,
    `phase:dbClose=${medianOf(measured.map((sample) => sample.dbClose))}ms`,
    `phase:unaccounted=${medianOf(unaccounted)}ms (harness sample minus the phases above)`,
    `parity:expected=${expectedHash}`,
  );
  return result;
}

async function main(): Promise<void> {
  const args = parseArgs();
  const runs = numberFlag(args, "runs", 3);
  const warmup = numberFlag(args, "warmup", 1);
  const files = numberFlag(args, "files", 100_000);
  const out = stringFlag(args, "out", resultsRoot());
  const arm = stringFlag(args, "arm", "both");
  if (!["both", "full-rescan", "incremental-watch"].includes(arm)) {
    throw new Error(`--arm must be both, full-rescan or incremental-watch (got ${arm})`);
  }
  if (files !== 100_000) {
    console.warn(
      `warning: developing with --files ${files}; the shipped benchmark default is 100000`,
    );
  }

  console.log(`[${BENCHMARK}] ensuring fixture (${files} files, 100 dirs)...`);
  const fx = await ensureFixture(files);
  console.log(`[${BENCHMARK}] fixture ready at ${fx.root}`);

  console.log(`[${BENCHMARK}] computing expected final hash with one untimed full rescan...`);
  const expectedHash = await computeExpectedHash(fx);
  console.log(`[${BENCHMARK}] expected hash ${expectedHash}`);

  let candidate: BenchResult | null = null;
  if (arm !== "full-rescan") {
    console.log(`[${BENCHMARK}] measuring incremental-watch (${warmup} warmup, ${runs} runs)...`);
    try {
      candidate = await measureCandidate(fx, expectedHash, { runs, warmup });
    } catch (error) {
      if (!(error instanceof WatcherUnavailableError)) throw error;
      console.warn(`[${BENCHMARK}] incremental-watch unavailable: ${error.message}`);
      candidate = unavailableResult({
        benchmark: BENCHMARK,
        language: "incremental-watch",
        implementation:
          "fs.watch recursive + 50ms debounce; stat one path; production batchUpsertFiles / batchMarkRemoved",
        fixture: fixtureInfo(fx),
        reason: error.message,
        role: "unavailable",
        baseline: "full-rescan",
        subject: SUBJECT,
        notes: baseNotes(fx, [`watch:debounce=${DEBOUNCE_MS}ms`, "watch:no-tree-rescan"]),
      });
    }
  }

  let baseline: BenchResult | null = null;
  if (arm !== "incremental-watch") {
    console.log(`[${BENCHMARK}] measuring full-rescan (${warmup} warmup, ${runs} runs)...`);
    baseline = await measureBaseline(fx, expectedHash, { runs, warmup });
  }

  const compared =
    candidate === null
      ? null
      : candidate.role === "unavailable" || baseline === null
        ? candidate
        : compareToBaseline(candidate, baseline);
  if (compared !== null) {
    compared.baseline = baseline === null ? null : "full-rescan";
    if (baseline === null && compared.role !== "unavailable") {
      compared.parity = compared.outputHash === expectedHash ? "pass" : "fail";
    }
  }

  const results = [baseline, compared].filter((result): result is BenchResult => result !== null);
  const filesWritten = await writeResults(out, results);

  for (const result of results) console.log(summaryLine(result));
  for (const file of filesWritten) console.log(`wrote ${path.relative(process.cwd(), file)}`);
  if (baseline !== null && baseline.outputHash !== expectedHash) {
    throw new Error("baseline output hash does not match the expected final-state hash");
  }
  if (compared !== null && compared.role !== "unavailable" && compared.parity !== "pass") {
    throw new Error(`parity failed: ${compared.parity}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
