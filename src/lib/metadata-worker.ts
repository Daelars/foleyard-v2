import { parentPort } from "node:worker_threads";

import { extractMetadata } from "./metadata";

/**
 * Worker entry for the scan metadata pool (`src/lib/scanner/metadata-pool.ts`).
 *
 * The scanner calls `extractMetadata` once per file. The header probe reads
 * local bytes with synchronous `node:fs`, so on the main thread a 16k-file
 * scan blocks the event loop for a few seconds in ~0.2 ms slices. Running the
 * same function in a worker thread moves that CPU and those syscalls off the
 * request loop; `music-metadata` fallbacks become worker-bound instead of
 * main-thread-bound as well.
 *
 * One job (or a small batch, when the pool has depth) arrives per message and
 * one result goes back per job. Nothing is shared with the parent except
 * structured-cloned plain values, so the results are exactly what
 * `extractMetadata` returns in-process.
 */

export type MetadataExtractOptions = {
  fileSize?: number;
  filename?: string;
  format?: string | null;
  fullParse?: boolean;
};

export type MetadataJob = {
  id: number;
  filePath: string;
  options?: MetadataExtractOptions;
};

export type MetadataResult = {
  filename: string;
  format: string | null;
  codec: string | null;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  fileSize: number | null;
};

export type MetadataWorkerRequest =
  | { type: "extract"; jobs: MetadataJob[] }
  | { type: "shutdown" };

export type MetadataWorkerReply =
  | { type: "ready" }
  | { type: "result"; id: number; metadata?: MetadataResult; error?: { name: string; message: string } };

function serializeError(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  return { name: "Error", message: String(error) };
}

const port = parentPort;

if (!port) {
  throw new Error(
    "metadata-worker must be started as a worker thread (see src/lib/scanner/metadata-pool.ts)",
  );
}

// Jobs are processed one after another: the probe is a synchronous read, so
// interleaving batches would not overlap anything. Chaining also keeps the
// parent's "one batch outstanding per worker" accounting simple.
let chain: Promise<void> = Promise.resolve();

async function runJobs(jobs: MetadataJob[]) {
  for (const job of jobs) {
    try {
      const metadata = await extractMetadata(job.filePath, job.options);
      port!.postMessage({ type: "result", id: job.id, metadata } satisfies MetadataWorkerReply);
    } catch (error) {
      port!.postMessage({ type: "result", id: job.id, error: serializeError(error) } satisfies MetadataWorkerReply);
    }
  }
}

port.on("message", (message: MetadataWorkerRequest) => {
  if (message?.type === "extract") {
    chain = chain.then(() => runJobs(message.jobs));
    return;
  }
  if (message?.type === "shutdown") {
    chain = chain.then(() => port.close());
  }
});

port.postMessage({ type: "ready" } satisfies MetadataWorkerReply);
