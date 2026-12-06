import os from "node:os";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

import { extractMetadata } from "@/lib/metadata";

import type {
  MetadataExtractOptions,
  MetadataJob,
  MetadataResult,
  MetadataWorkerReply,
  MetadataWorkerRequest,
} from "@/lib/metadata-worker";
import type { MetadataSeam } from "./types";

/**
 * Worker-thread pool behind `MetadataSeam.extract`.
 *
 * The scanner's metadata queue already bounds *started* jobs (concurrency 16,
 * admission capacity 500), so this pool does not add another unbounded queue:
 * a worker receives a batch only when it is free, and anything that does not
 * fit is either held in a small fixed-size waiting list or served in-process.
 *
 * Cancellation is the queue's concern: a cancelled scan stops submitting, and
 * the results of jobs already inside the pool are dropped by the queue. The
 * pool therefore never holds more than `workers × maxInFlightPerWorker` jobs
 * plus a small waiting list, so a cancelled scan cannot leave work piling up.
 *
 * Lifecycle:
 * - lazy: nothing starts until the first `extract()`;
 * - idle: workers are terminated after `idleTimeoutMs` without work, so an
 *   idle app holds no extra threads or memory;
 * - crash: a worker that dies fails only the jobs it was holding (the scan
 *   counts them as extraction errors) and is replaced, up to a restart cap;
 * - fallback: when a worker cannot be started at all (missing chunk in a
 *   build, unsupported runtime) extraction runs in-process instead, so a scan
 *   never fails for that reason.
 */

const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
const DEFAULT_BATCH_SIZE = 4;
const DEFAULT_MAX_IN_FLIGHT_PER_WORKER = 4;
const DEFAULT_MAX_RESTARTS = 4;
const WORKER_READY_TIMEOUT_MS = 10_000;
/** Waiting jobs held per worker before overflow is served in-process. */
const MAX_QUEUED_PER_WORKER = 8;
const WORKERS_ENV = "FOLEYARD_METADATA_WORKERS";
const WORKER_PATH_ENV = "FOLEYARD_METADATA_WORKER_PATH";

export type MetadataPoolMode = "unstarted" | "workers" | "in-process";

export interface MetadataPoolStats {
  mode: MetadataPoolMode;
  /** Live worker threads. Zero while idle or after a fallback. */
  workers: number;
  /** Jobs waiting for a free worker. */
  queued: number;
  /** Jobs posted to a worker whose result has not arrived yet. */
  inFlight: number;
  completed: number;
  failed: number;
  /** Worker replacements after a crash. */
  restarts: number;
  /** Jobs served in-process because no worker was available. */
  fallbackJobs: number;
}

export interface MetadataPool extends MetadataSeam {
  getStats(): MetadataPoolStats;
  /** Terminate workers and reject outstanding jobs. Later calls run in-process. */
  close(): Promise<void>;
}

type Metadata = MetadataResult;

/** The slice of `node:worker_threads.Worker` the pool uses (also the test seam). */
export interface MetadataWorkerHandle {
  postMessage(message: MetadataWorkerRequest): void;
  terminate(): Promise<number> | number;
  unref?: () => void;
  on(event: "message", listener: (message: MetadataWorkerReply) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
}

export interface MetadataPoolOptions {
  /** Defaults to `FOLEYARD_METADATA_WORKERS`, then clamp(cores - 2, 2, 4). */
  workerCount?: number;
  batchSize?: number;
  maxInFlightPerWorker?: number;
  idleTimeoutMs?: number;
  maxRestarts?: number;
  /** Test/benchmark seam; defaults to the bundler-resolved worker entry. */
  createWorker?: () => MetadataWorkerHandle;
  fallbackExtractor?: MetadataSeam;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

type Job = {
  id: number;
  filePath: string;
  options?: MetadataExtractOptions;
  resolve: (metadata: Metadata) => void;
  reject: (error: Error) => void;
};

type Slot = {
  id: number;
  worker: MetadataWorkerHandle;
  ready: boolean;
  dead: boolean;
  outstanding: number;
  jobs: Map<number, Job>;
  readyPromise: Promise<boolean>;
  settleReady: (ready: boolean) => void;
};

function parseWorkerCount(value: string | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
}

/**
 * Number of worker threads: the environment override wins (0 disables the
 * pool and extracts in-process, which is how the benchmark runs the control
 * arm), otherwise two fewer than the machine's usable cores, clamped to 2..4.
 *
 * The cap is 4, not 8: on the 16-thread reference machine (Ryzen 7 5700X) 4
 * workers had the best 15,877-file cold-scan wall time and were within 5 % of
 * the best 10,000-file local-disk wall time, at the lowest CPU and memory of
 * any count above 3. Each extra worker costs ~20 MB of RSS, and 6 or 8 bought
 * only 0-9 % wall. The measured table is in
 * `scripts/performance/scan/BASELINE.md`; `bun run bench:scan -- --workers N`
 * reproduces it. Machines with fewer cores still get at least 2.
 */
export function defaultMetadataWorkerCount(
  env: Record<string, string | undefined> = process.env,
  availableParallelism: number = os.availableParallelism(),
): number {
  const override = parseWorkerCount(env[WORKERS_ENV]);
  if (override != null) return override;
  return Math.min(Math.max(availableParallelism - 2, 2), 4);
}

/**
 * Bundler-resolved worker entry.
 *
 * The static form `new Worker("src/lib/metadata-worker.ts")` is what Turbopack
 * (Next 16.2.6) understands: it emits the module as its own worker chunk and
 * loads that chunk, so the same source works under `next dev`, `next start`
 * and the packaged server without a separate build step.
 *
 * The entry is written project-root-relative because Turbopack 16.2.6
 * resolves a worker entry against the Next.js project directory rather than
 * the importing module, so the more idiomatic
 * `new Worker(new URL("./metadata-worker.ts", import.meta.url))` form does not
 * resolve from `src/lib/scanner/` (vercel/next.js#93427). Renaming or moving
 * the entry means renaming this string.
 *
 * `FOLEYARD_METADATA_WORKER_PATH` overrides the entry with a prebuilt bundle.
 * The scan benchmark uses it because it runs the pool outside Next (see
 * `scripts/performance/scan/build.mjs`).
 */
function spawnBundledWorker(): MetadataWorkerHandle {
  const override = process.env[WORKER_PATH_ENV];
  if (override) {
    return new Worker(pathToFileURL(override));
  }
  return new Worker("src/lib/metadata-worker.ts");
}

function toError(payload: { name: string; message: string }): Error {
  const error = new Error(payload.message);
  error.name = payload.name || "Error";
  return error;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function createMetadataPool(options: MetadataPoolOptions = {}): MetadataPool {
  const fallback: MetadataSeam = options.fallbackExtractor ?? { extract: extractMetadata };
  const logger = options.logger ?? console;
  const workerCount = Math.max(0, options.workerCount ?? defaultMetadataWorkerCount());
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const batchSize = Math.max(1, options.batchSize ?? DEFAULT_BATCH_SIZE);
  const maxInFlightPerWorker = Math.max(1, options.maxInFlightPerWorker ?? DEFAULT_MAX_IN_FLIGHT_PER_WORKER);
  const maxRestarts = Math.max(0, options.maxRestarts ?? DEFAULT_MAX_RESTARTS);
  const createWorker = options.createWorker ?? spawnBundledWorker;
  const maxQueued = Math.max(workerCount, 1) * MAX_QUEUED_PER_WORKER;

  let mode: MetadataPoolMode = "unstarted";
  let slots: Slot[] = [];
  const queued: Job[] = [];
  let nextJobId = 1;
  let nextSlotId = 1;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let starting: Promise<boolean> | null = null;
  let restartBudget = maxRestarts;
  let restarts = 0;
  let completed = 0;
  let failed = 0;
  let fallbackJobs = 0;
  let closed = false;
  let startLogged = false;
  let fallbackLogged = false;

  function logStart() {
    if (startLogged) return;
    startLogged = true;
    logger.info(`[metadata-pool] extracting metadata in ${slots.length} worker thread(s)`);
  }

  function fallBackToInProcess(reason: string) {
    mode = "in-process";
    if (!fallbackLogged) {
      fallbackLogged = true;
      logger.warn(`[metadata-pool] Falling back to in-process metadata extraction: ${reason}`);
    }
    // Idle workers have no work left to finish, so they can go now. A busy one
    // finishes (and retires) the jobs it already holds; failing those would
    // turn a startup problem into a pile of scan errors.
    for (const slot of [...slots]) {
      if (slot.outstanding === 0) retireSlot(slot);
    }
  }

  function clearIdleTimer() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function totalInFlight() {
    let total = 0;
    for (const slot of slots) total += slot.outstanding;
    return total;
  }

  function retireSlot(slot: Slot) {
    if (slot.dead) return;
    slot.dead = true;
    slot.settleReady(false);
    removeSlot(slot);
    void slot.worker.terminate();
  }

  function terminateAllSlots() {
    for (const slot of [...slots]) retireSlot(slot);
    slots = [];
  }

  function scheduleIdleCheck() {
    if (mode !== "workers" || closed || idleTimeoutMs <= 0) return;
    if (idleTimer || queued.length > 0 || totalInFlight() > 0) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (mode === "workers" && queued.length === 0 && totalInFlight() === 0) {
        stopWorkers();
      }
    }, idleTimeoutMs);
    // An idle pool must not be the thing keeping a script or the app alive.
    idleTimer.unref?.();
  }

  function stopWorkers() {
    terminateAllSlots();
    // The next extract starts a fresh pool with a fresh restart budget.
    mode = "unstarted";
    starting = null;
    restartBudget = maxRestarts;
  }

  function attachSlot(): Slot {
    let settleReady!: (ready: boolean) => void;
    const readyPromise = new Promise<boolean>((resolve) => {
      settleReady = resolve;
    });
    const slot: Slot = {
      id: nextSlotId++,
      worker: createWorker(),
      ready: false,
      dead: false,
      outstanding: 0,
      jobs: new Map(),
      readyPromise,
      settleReady,
    };

    slot.worker.on("message", (message) => onMessage(slot, message));
    slot.worker.on("error", (error) => onWorkerError(slot, error));
    slot.worker.on("exit", (code) => onWorkerExit(slot, code));
    slot.worker.unref?.();
    return slot;
  }

  function removeSlot(slot: Slot) {
    slots = slots.filter((candidate) => candidate !== slot);
  }

  function failSlotJobs(slot: Slot, error: Error) {
    let count = 0;
    for (const job of slot.jobs.values()) {
      failed += 1;
      count += 1;
      job.reject(error);
    }
    slot.jobs.clear();
    slot.outstanding = 0;
    return count;
  }

  function onMessage(slot: Slot, message: MetadataWorkerReply) {
    if (message?.type === "ready") {
      slot.ready = true;
      slot.settleReady(true);
      pump();
      return;
    }
    if (message?.type !== "result") return;

    const job = slot.jobs.get(message.id);
    if (!job) return;
    slot.jobs.delete(message.id);
    slot.outstanding = Math.max(0, slot.outstanding - 1);

    if (message.error) {
      failed += 1;
      job.reject(toError(message.error));
    } else if (message.metadata) {
      completed += 1;
      job.resolve(message.metadata);
    } else {
      failed += 1;
      job.reject(new Error("Metadata worker returned no result"));
    }

    if (slot.outstanding > 0) return;

    // After a fallback there is no new work for this worker; let it go.
    if (mode === "in-process") {
      retireSlot(slot);
      return;
    }

    pump();
    if (queued.length === 0 && totalInFlight() === 0) {
      scheduleIdleCheck();
    }
  }

  function onWorkerError(slot: Slot, error: Error) {
    if (slot.dead) return;
    // A load failure emits "error" and then "exit"; stop the worker here so the
    // exit handler owns recovery and in-flight job failure.
    if (!slot.ready) {
      slot.settleReady(false);
    }
    logger.warn(`[metadata-pool] Metadata worker error: ${describeError(error)}`);
    void slot.worker.terminate();
  }

  function onWorkerExit(slot: Slot, code: number) {
    if (slot.dead) return;
    retireSlot(slot);
    const failedJobs = failSlotJobs(
      slot,
      new Error(`Metadata worker exited before returning a result (code ${code})`),
    );

    if (closed) return;

    // A worker that died holding work is replaced while restarts remain.
    // Exhausting the cap falls back to in-process extraction instead of
    // failing the scan.
    if (failedJobs > 0) {
      if (restartBudget > 0) {
        restartBudget -= 1;
        restarts += 1;
        try {
          slots.push(attachSlot());
        } catch (error) {
          fallBackToInProcess(`could not restart a crashed worker: ${describeError(error)}`);
          drainInProcess();
        }
        return;
      }
      if (slots.length === 0) {
        fallBackToInProcess("metadata worker crash limit reached");
      }
      drainInProcess();
      return;
    }

    // An idle worker died on its own. With none left, let the next extract
    // start a fresh pool rather than restarting threads the app may never use.
    if (slots.length === 0) {
      mode = "unstarted";
      starting = null;
      restartBudget = maxRestarts;
    }
  }

  function drainInProcess() {
    const pending = queued.splice(0);
    for (const job of pending) {
      fallbackJobs += 1;
      void fallback.extract(job.filePath, job.options).then(job.resolve, job.reject);
    }
  }

  function pump() {
    if (mode !== "workers" || closed) return;
    for (const slot of slots) {
      while (
        !slot.dead &&
        slot.ready &&
        queued.length > 0 &&
        slot.outstanding < maxInFlightPerWorker
      ) {
        const capacity = Math.min(batchSize, maxInFlightPerWorker - slot.outstanding, queued.length);
        const batch = queued.splice(0, capacity);
        slot.outstanding += batch.length;
        const payload: MetadataJob[] = batch.map((job) => ({
          id: job.id,
          filePath: job.filePath,
          options: job.options,
        }));
        for (const job of batch) slot.jobs.set(job.id, job);
        clearIdleTimer();
        try {
          slot.worker.postMessage({ type: "extract", jobs: payload });
        } catch (error) {
          failSlotJobs(
            slot,
            new Error(`Could not post a metadata job to the worker: ${describeError(error)}`),
          );
          void slot.worker.terminate();
          break;
        }
      }
    }
    if (queued.length === 0 && totalInFlight() === 0) {
      scheduleIdleCheck();
    }
  }

  async function waitForSlot(slot: Slot): Promise<boolean> {
    if (slot.dead) return false;
    if (slot.ready) return true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), WORKER_READY_TIMEOUT_MS);
      timer.unref?.();
    });
    const ready = await Promise.race([slot.readyPromise, timeout]);
    if (timer) clearTimeout(timer);
    return ready && !slot.dead;
  }

  async function startWorkers(): Promise<boolean> {
    if (closed) return false;
    if (workerCount <= 0) {
      fallBackToInProcess(`${WORKERS_ENV}=0`);
      return false;
    }

    const created: Slot[] = [];
    try {
      for (let index = 0; index < workerCount; index += 1) {
        created.push(attachSlot());
      }
    } catch (error) {
      for (const slot of created) retireSlot(slot);
      fallBackToInProcess(`could not start a metadata worker: ${describeError(error)}`);
      return false;
    }

    slots = created;
    let ready: boolean[];
    try {
      ready = await Promise.all(created.map(waitForSlot));
    } catch (error) {
      terminateAllSlots();
      fallBackToInProcess(`could not start a metadata worker: ${describeError(error)}`);
      return false;
    }

    if (closed) return false;
    if (!ready.every(Boolean)) {
      terminateAllSlots();
      fallBackToInProcess("a metadata worker did not start");
      return false;
    }

    mode = "workers";
    logStart();
    pump();
    return true;
  }

  async function ensureWorkers(): Promise<boolean> {
    if (closed) return false;
    if (mode === "in-process") return false;
    if (mode === "workers" && slots.some((slot) => !slot.dead)) return true;
    if (starting) return starting;
    const attempt = startWorkers().finally(() => {
      if (starting === attempt) starting = null;
    });
    starting = attempt;
    return attempt;
  }

  return {
    async extract(filePath, extractOptions) {
      const usable = await ensureWorkers();
      if (!usable) {
        fallbackJobs += 1;
        return fallback.extract(filePath, extractOptions);
      }

      // The scanner's own admission bound keeps this unreachable in practice.
      // Serving overflow in-process keeps memory bounded without turning a
      // burst into extraction errors.
      if (queued.length >= maxQueued) {
        fallbackJobs += 1;
        return fallback.extract(filePath, extractOptions);
      }

      return new Promise<Metadata>((resolve, reject) => {
        queued.push({ id: nextJobId++, filePath, options: extractOptions, resolve, reject });
        pump();
      });
    },

    getStats() {
      return {
        mode,
        workers: slots.length,
        queued: queued.length,
        inFlight: totalInFlight(),
        completed,
        failed,
        restarts,
        fallbackJobs,
      };
    },

    async close() {
      if (closed) return;
      closed = true;
      clearIdleTimer();
      const pending = queued.splice(0);
      const reason = new Error("Metadata pool closed");
      for (const job of pending) job.reject(reason);
      for (const slot of slots) {
        failSlotJobs(slot, reason);
      }
      terminateAllSlots();
      mode = "in-process";
    },
  };
}

let defaultPool: MetadataPool | null = null;

/**
 * Process-wide pool used by the scan runner. Creating it is cheap; the first
 * extraction starts the threads.
 */
export function getMetadataPool(): MetadataPool {
  if (!defaultPool) {
    defaultPool = createMetadataPool();
  }
  return defaultPool;
}
