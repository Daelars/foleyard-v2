// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { MetadataJob, MetadataWorkerReply, MetadataWorkerRequest } from "@/lib/metadata-worker";

import {
  createMetadataPool,
  defaultMetadataWorkerCount,
  type MetadataWorkerHandle,
  type MetadataPool,
} from "./metadata-pool";
import type { MetadataSeam } from "./types";

// The pool is exercised with a fake worker: Node cannot load the real worker
// entry from source (it is a TypeScript module with extensionless imports),
// and the bundled entry is what `next dev` / `next build` emit. The real
// worker's results are compared against in-process extraction by the scan
// benchmark (docs/scanning.md), which runs the shipped pool.

function resultFor(job: MetadataJob) {
  return {
    filename: job.filePath,
    format: "wav",
    codec: "pcm_s16le",
    duration: 1,
    sampleRate: 48_000,
    bitDepth: 16,
    channels: 1,
    fileSize: 4_844,
  };
}

type Handler = (worker: FakeWorker, jobs: MetadataJob[]) => void;

class FakeWorker implements MetadataWorkerHandle {
  readonly receivedBatches: MetadataJob[][] = [];
  /** Highest number of jobs this worker held at once. */
  peakHeldJobs = 0;
  terminated = false;
  private readonly batches = new Map<number, MetadataJob[]>();
  private readonly listeners = {
    message: [] as Array<(message: MetadataWorkerReply) => void>,
    error: [] as Array<(error: Error) => void>,
    exit: [] as Array<(code: number) => void>,
  };

  constructor(private readonly handler: Handler) {}

  on(event: "message", listener: (message: MetadataWorkerReply) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  on(
    event: "message" | "error" | "exit",
    listener: ((message: MetadataWorkerReply) => void) | ((error: Error) => void) | ((code: number) => void),
  ): unknown {
    if (event === "message") this.listeners.message.push(listener as (message: MetadataWorkerReply) => void);
    if (event === "error") this.listeners.error.push(listener as (error: Error) => void);
    if (event === "exit") this.listeners.exit.push(listener as (code: number) => void);
    return this;
  }

  postMessage(message: MetadataWorkerRequest) {
    if (message.type !== "extract") return;
    this.receivedBatches.push(message.jobs);
    this.batches.set(this.receivedBatches.length - 1, message.jobs);
    const heldJobs = [...this.batches.values()].reduce((total, jobs) => total + jobs.length, 0);
    this.peakHeldJobs = Math.max(this.peakHeldJobs, heldJobs);
    this.handler(this, message.jobs);
  }

  terminate() {
    this.terminated = true;
    return Promise.resolve(0);
  }

  unref() {}

  emit(event: "message", payload: MetadataWorkerReply): void;
  emit(event: "error", payload: Error): void;
  emit(event: "exit", payload: number): void;
  emit(event: "message" | "error" | "exit", payload: unknown) {
    if (event === "message") {
      const message = payload as MetadataWorkerReply;
      if (message.type === "result") {
        for (const [index, jobs] of this.batches) {
          if (jobs.some((job) => job.id === message.id)) {
            this.batches.delete(index);
            break;
          }
        }
      }
      for (const listener of this.listeners.message) listener(message);
      return;
    }
    if (event === "error") {
      for (const listener of this.listeners.error) listener(payload as Error);
      return;
    }
    for (const listener of this.listeners.exit) listener(payload as number);
  }

  replyAll() {
    for (const jobs of [...this.batches.values()]) {
      for (const job of jobs) this.emit("message", { type: "result", id: job.id, metadata: resultFor(job) });
    }
  }

  heldCount() {
    return this.batches.size;
  }
}

/** Answers held batches until nothing is outstanding (new batches arrive as workers free up). */
async function drainWorkers(created: FakeWorker[]) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    for (const worker of created) worker.replyAll();
    if (created.every((worker) => worker.heldCount() === 0)) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("workers did not drain");
}

function silentLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

function fakeExtractor(): MetadataSeam & { calls: number } {
  const extractor = {
    calls: 0,
    async extract(filePath: string) {
      extractor.calls += 1;
      return resultFor({ id: 0, filePath });
    },
  };
  return extractor;
}

function poolWith(
  handler: Handler,
  overrides: Partial<Parameters<typeof createMetadataPool>[0]> = {},
) {
  const created: FakeWorker[] = [];
  const logger = silentLogger();
  const pool = createMetadataPool({
    workerCount: 2,
    idleTimeoutMs: 0,
    logger,
    createWorker: () => {
      const worker = new FakeWorker(handler);
      created.push(worker);
      queueMicrotask(() => worker.emit("message", { type: "ready" }));
      return worker;
    },
    ...overrides,
  });
  return { pool, created, logger };
}

async function submit(pool: MetadataPool, count: number, prefix = "file") {
  return Promise.all(
    Array.from({ length: count }, (_, index) =>
      pool.extract(`${prefix}-${index}.wav`, { fileSize: 4_844, filename: `${prefix}-${index}.wav`, format: "wav" }),
    ),
  );
}

describe("defaultMetadataWorkerCount", () => {
  it("clamps two fewer than the cores to 2..4", () => {
    expect(defaultMetadataWorkerCount({}, 16)).toBe(4);
    expect(defaultMetadataWorkerCount({}, 64)).toBe(4);
    expect(defaultMetadataWorkerCount({}, 8)).toBe(4);
    expect(defaultMetadataWorkerCount({}, 6)).toBe(4);
    expect(defaultMetadataWorkerCount({}, 5)).toBe(3);
    expect(defaultMetadataWorkerCount({}, 4)).toBe(2);
    expect(defaultMetadataWorkerCount({}, 2)).toBe(2);
    expect(defaultMetadataWorkerCount({}, 1)).toBe(2);
  });

  it("honours the environment override, including 0 and counts above the default cap", () => {
    expect(defaultMetadataWorkerCount({ FOLEYARD_METADATA_WORKERS: "4" }, 16)).toBe(4);
    expect(defaultMetadataWorkerCount({ FOLEYARD_METADATA_WORKERS: "8" }, 16)).toBe(8);
    expect(defaultMetadataWorkerCount({ FOLEYARD_METADATA_WORKERS: "0" }, 16)).toBe(0);
    expect(defaultMetadataWorkerCount({ FOLEYARD_METADATA_WORKERS: "nope" }, 16)).toBe(4);
    expect(defaultMetadataWorkerCount({ FOLEYARD_METADATA_WORKERS: "-3" }, 16)).toBe(4);
  });
});

describe("createMetadataPool", () => {
  it("starts workers lazily and returns their results", async () => {
    const { pool, created, logger } = poolWith((worker, jobs) => {
      for (const job of jobs) worker.emit("message", { type: "result", id: job.id, metadata: resultFor(job) });
    });

    expect(created).toHaveLength(0);
    expect(pool.getStats().mode).toBe("unstarted");

    const results = await submit(pool, 5);
    expect(results.map((result) => result.filename)).toEqual([
      "file-0.wav",
      "file-1.wav",
      "file-2.wav",
      "file-3.wav",
      "file-4.wav",
    ]);
    expect(created).toHaveLength(2);
    expect(logger.info).toHaveBeenCalledWith("[metadata-pool] extracting metadata in 2 worker thread(s)");

    const stats = pool.getStats();
    expect(stats.mode).toBe("workers");
    expect(stats.workers).toBe(2);
    expect(stats.completed).toBe(5);
    expect(stats.failed).toBe(0);
    await pool.close();
  });

  it("keeps one batch in flight per worker and bounds the waiting list", async () => {
    const created: FakeWorker[] = [];
    const fallback = fakeExtractor();
    const bounded = createMetadataPool({
      workerCount: 2,
      batchSize: 2,
      maxInFlightPerWorker: 2,
      idleTimeoutMs: 0,
      logger: silentLogger(),
      fallbackExtractor: fallback,
      createWorker: () => {
        const worker = new FakeWorker(() => {});
        created.push(worker);
        queueMicrotask(() => worker.emit("message", { type: "ready" }));
        return worker;
      },
    });

    const pending = Array.from({ length: 40 }, (_, index) =>
      bounded.extract(`burst-${index}.wav`, { fileSize: 1, filename: `burst-${index}.wav`, format: "wav" }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    const stats = bounded.getStats();
    // Two workers × one batch each are active; the rest wait or overflow.
    expect(stats.inFlight).toBe(4);
    expect(stats.queued).toBeLessThanOrEqual(16);
    expect(fallback.calls).toBeGreaterThan(0);

    await drainWorkers(created);
    const results = await Promise.allSettled(pending);
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect(created.every((worker) => worker.peakHeldJobs <= 2)).toBe(true);
    await bounded.close();
  });

  it("rejects with the worker's error and keeps serving the rest", async () => {
    const { pool } = poolWith((worker, jobs) => {
      for (const job of jobs) {
        if (job.filePath === "bad.wav") {
          worker.emit("message", { type: "result", id: job.id, error: { name: "Error", message: "boom" } });
        } else {
          worker.emit("message", { type: "result", id: job.id, metadata: resultFor(job) });
        }
      }
    });

    await expect(pool.extract("bad.wav", { fileSize: 1, filename: "bad.wav", format: "wav" })).rejects.toThrow("boom");
    const good = await pool.extract("good.wav", { fileSize: 1, filename: "good.wav", format: "wav" });
    expect(good.filename).toBe("good.wav");
    expect(pool.getStats().failed).toBe(1);
    await pool.close();
  });

  it("falls back in-process when a worker cannot be constructed", async () => {
    const fallback = fakeExtractor();
    const logger = silentLogger();
    const pool = createMetadataPool({
      workerCount: 2,
      idleTimeoutMs: 0,
      logger,
      fallbackExtractor: fallback,
      createWorker: () => {
        throw new Error("worker chunk missing");
      },
    });

    const results = await submit(pool, 3);
    expect(results.map((result) => result.filename)).toEqual(["file-0.wav", "file-1.wav", "file-2.wav"]);
    expect(pool.getStats().mode).toBe("in-process");
    expect(pool.getStats().fallbackJobs).toBe(3);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn.mock.calls[0]?.[0]).toContain("worker chunk missing");
    await pool.close();
  });

  it("falls back when a worker fails before it reports ready", async () => {
    const fallback = fakeExtractor();
    const logger = silentLogger();
    const pool = createMetadataPool({
      workerCount: 1,
      idleTimeoutMs: 0,
      logger,
      fallbackExtractor: fallback,
      createWorker: () => {
        const worker = new FakeWorker(() => {});
        queueMicrotask(() => {
          worker.emit("error", new Error("Cannot find module metadata-worker"));
          worker.emit("exit", 1);
        });
        return worker;
      },
    });

    const results = await submit(pool, 2);
    expect(results).toHaveLength(2);
    expect(pool.getStats().mode).toBe("in-process");
    const fallbackLogs = logger.warn.mock.calls.filter((call) => String(call[0]).includes("Falling back"));
    expect(fallbackLogs).toHaveLength(1);
    await pool.close();
  });

  it("restarts a crashed worker, failing only its in-flight jobs", async () => {
    let crashNext = true;
    const { pool, created } = poolWith((worker, jobs) => {
      if (crashNext) {
        crashNext = false;
        worker.emit("exit", 1);
        return;
      }
      for (const job of jobs) worker.emit("message", { type: "result", id: job.id, metadata: resultFor(job) });
    });

    await expect(pool.extract("crash.wav", { fileSize: 1, filename: "crash.wav", format: "wav" })).rejects.toThrow(
      /exited before returning a result/,
    );
    const result = await pool.extract("after.wav", { fileSize: 1, filename: "after.wav", format: "wav" });
    expect(result.filename).toBe("after.wav");
    expect(created).toHaveLength(3);
    expect(pool.getStats().restarts).toBe(1);
    expect(pool.getStats().failed).toBe(1);
    await pool.close();
  });

  it("caps restarts and serves further jobs in-process", async () => {
    const fallback = fakeExtractor();
    const logger = silentLogger();
    let created = 0;
    const pool = createMetadataPool({
      workerCount: 1,
      idleTimeoutMs: 0,
      maxRestarts: 1,
      logger,
      fallbackExtractor: fallback,
      createWorker: () => {
        created += 1;
        const worker = new FakeWorker((held) => held.emit("exit", 1));
        queueMicrotask(() => worker.emit("message", { type: "ready" }));
        return worker;
      },
    });

    for (let index = 0; index < 4; index += 1) {
      await pool.extract(`f${index}.wav`, { fileSize: 1, filename: `f${index}.wav`, format: "wav" }).catch(() => {});
    }

    const stats = pool.getStats();
    expect(stats.restarts).toBe(1);
    expect(created).toBe(2);
    expect(stats.mode).toBe("in-process");
    expect(stats.fallbackJobs).toBeGreaterThan(0);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(fallback.calls).toBeGreaterThan(0);
    await pool.close();
  });

  it("terminates idle workers and starts them again on demand", async () => {
    const { pool, created } = poolWith(
      (worker, jobs) => {
        for (const job of jobs) worker.emit("message", { type: "result", id: job.id, metadata: resultFor(job) });
      },
      { workerCount: 2, idleTimeoutMs: 25 },
    );

    await submit(pool, 2);
    expect(pool.getStats().workers).toBe(2);

    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(pool.getStats().workers).toBe(0);
    expect(pool.getStats().mode).toBe("unstarted");
    expect(created.every((worker) => worker.terminated)).toBe(true);

    await submit(pool, 1, "again");
    expect(pool.getStats().workers).toBe(2);
    await pool.close();
  });

  it("rejects outstanding work when the pool is closed", async () => {
    const { pool } = poolWith(() => {});
    const pending = pool.extract("held.wav", { fileSize: 1, filename: "held.wav", format: "wav" });
    // Let the worker start and take the job.
    await new Promise((resolve) => setTimeout(resolve, 10));
    await pool.close();
    await expect(pending).rejects.toThrow("closed");
  });
});
