/**
 * One CLAP worker. Each worker owns its own shipped backend (the runtime has
 * no cross-thread session sharing), so model load is paid once per worker and
 * reported separately from the measured processing time.
 */
import { parentPort, workerData } from "node:worker_threads";

import { createClapBackend } from "../../../src/lib/audio-analysis/clap-backend";

import { CLAP_SAMPLE_RATE, loadClipSamples } from "./samples";

type WorkerInput = { modelDir: string; files: string[] };
type RunMessage = { type: "run"; runId: number };
type CloseMessage = { type: "close" };

const { modelDir, files } = workerData as WorkerInput;

const port = parentPort;
if (!port) throw new Error("worker.ts must run inside a worker_threads Worker");

async function main(): Promise<void> {
  const started = performance.now();
  const backend = await createClapBackend(modelDir);
  const loadMs = performance.now() - started;
  port!.postMessage({ type: "ready", loadMs });

  port!.on("message", (message: RunMessage | CloseMessage) => {
    if (message.type === "close") {
      port!.close();
      return;
    }
    if (message.type !== "run") return;
    void (async () => {
      try {
        const embeddings: Float32Array[] = [];
        let decodeMs = 0;
        let inferenceMs = 0;
        for (const file of files) {
          const decodeStart = performance.now();
          const samples = await loadClipSamples(file);
          decodeMs += performance.now() - decodeStart;

          const inferenceStart = performance.now();
          const embedding = await backend.embedAudio(samples, CLAP_SAMPLE_RATE);
          inferenceMs += performance.now() - inferenceStart;
          embeddings.push(embedding);
        }
        const transfer = embeddings
          .map((embedding) => embedding.buffer)
          .filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
        port!.postMessage(
          { type: "result", runId: message.runId, embeddings, decodeMs, inferenceMs },
          transfer,
        );
      } catch (error) {
        port!.postMessage({ type: "error", runId: message.runId, error: (error as Error).message });
      }
    })();
  });
}

main().catch((error) => {
  port!.postMessage({ type: "fatal", error: (error as Error).message });
});
