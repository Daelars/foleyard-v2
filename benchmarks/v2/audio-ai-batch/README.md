# audio-ai-batch — CLAP tagging throughput

Measures how fast the shipped CLAP audio tower can embed a folder of clips,
and whether batching, a Node worker pool, or native ONNX Runtime beats the
shipped serial path.

## Run

```sh
# fast validation (4 clips, 1 measured run)
npx tsx benchmarks/v2/audio-ai-batch/run.ts --clips 4 --runs 1

# final numbers (defaults are `--runs 3 --warmup 1`; this host wanted more
# warmup/runs because background load moved wall time by ~15%)
npx tsx benchmarks/v2/audio-ai-batch/run.ts --clips 20 --runs 7 --warmup 3
```

Flags: `--clips N` (default 20), `--runs N` (default 3), `--warmup N`
(default 1), `--batch N` (default 8), `--workers N` (default 8), `--out <dir>`.

## What runs

The baseline is the shipped code, imported directly:

- `src/lib/audio-analysis/clap-backend.ts` → `createClapBackend(modelDir)`
  (quantized audio + text towers through `@huggingface/transformers`)
- `src/lib/audio-analysis/decode.ts` → `decodeToMono48k(filePath)` for the
  MP3 fixtures; the WAV fixtures are read straight from their PCM16 headers
  because they are already mono 48 kHz and ffmpeg would be a no-op.

| Arm | What it does |
|---|---|
| `serial` (baseline) | Load the shipped backend once, then decode + `embedAudio` one clip at a time. |
| `batched` (candidate) | Preprocess each clip, stack `input_features` into one tensor, run the audio tower once per batch (default 8), normalize each row. |
| `workers-N` (candidate) | N `worker_threads`, each with its own shipped backend, each decoding and embedding a contiguous slice. Model load is reported separately. |
| `native-ort` (candidate) | Only implemented if `onnxruntime-node` is importable. It is not a declared dependency here, so this arm is written as `unavailable` with that reason. Nothing is installed. |

No downloads. The model must already exist at
`<repo>/foleyard-models/clap-htsat-unfused` (or `FOLEYARD_MODELS_DIR`); if it
is missing every arm is written as `unavailable` and no fetch is attempted.

## Fixtures

Deterministic, generated under `benchmarks/v2/fixtures/audio-ai-batch/` with
`writePcm16Wav` (seeded sines). `N` clips cycle 1 s / 5 s / 10 s. Every fourth
clip whose duration is below 10 s is encoded to MP3 with `runFfmpeg` and
deleted as WAV, so the directory always contains exactly `N` files and the MP3
path is exercised through the production decoder. 10 s clips stay WAV on
purpose: an MP3 can decode a few samples past the CLAP window, and CLAP then
picks a *random* crop, which would make hashes unstable.

## Parity contract

Every available arm must produce one embedding per clip. Each candidate is
compared to the `serial` embeddings with cosine similarity, per clip, and must
score **≥ 0.999** for every clip. The minimum is recorded in
`checksum` (`clips=N,batch=...,minCosine=...`) and in
`notes parity:minCosine`. `outputHash` is a stable hash of the embeddings
rounded to 5 dp; it is intentionally *not* used for cross-arm equality because
batch kernels differ in the last bits.

### Reference run

AMD Ryzen 7 5700X (16 logical CPUs), Node v24.14.0, 20 clips, 7 runs, 3 warmups:

| Arm | p50 | p95 | clips/min | CPU | Model load | Parity |
|---|---|---|---|---|---|---|
| `serial` | 2259.9 ms | 2376.2 ms | 531.0 | ~15.6 s | 2.6 s | pass (self) |
| `batched` (8) | 2249.5 ms | 2491.2 ms | 533.5 | ~11.5 s | 2.8 s | **fail**, min cosine 0.998244 |
| `workers-8` | 1900.4 ms | 1997.9 ms | 631.4 | ~23.7 s | 5.9 s | pass, min cosine 1.0 |
| `native-ort` | — | — | — | — | — | unavailable |

The host was not isolated: repeated invocations moved arm p50 by up to ~20% and
flipped which arm looked fastest (workers ranged ~0.95–1.19×, batching
~0.99–1.21×). Treat the wall-clock deltas as noise-limited; the CPU and parity
columns are stable. The JSON is from the last run.

What the measurements show:

- `serial`: the ORT WASM backend already uses the machine's cores, so CPU time
  is ~7× wall time.
- `batched`: batch = 1 is bit-identical to serial, but batch > 1 drifts to a
  minimum cosine around 0.998–0.999 versus the serial q8 path. The arm therefore
  reports `parity: "fail"` at the required threshold; the drift comes from ONNX
  reduction order, not from preprocessing or fixture decoding. Batching does
  consistently cut total CPU (~26% less), which is the real efficiency gain.
- `workers-8`: parity is exact (each worker runs the same serial code). Total
  CPU is ~50% higher and pool load is ~2× the single-backend load, so the
  wall-clock result is not a robust win; process-wide CPU and RSS include the
  worker threads. Per-worker decode/inference sums are in the notes.
- `native-ort`: `unavailable` — `onnxruntime-node` is not installed.

## Result

One file per arm at `benchmarks/results/<arm>/audio-ai-batch.json`, in the
shared harness shape. `language` is the arm id, `role` is
`baseline`/`candidate`/`unavailable`, and `subject` is
`CLAP tagging, N clips (1/5/10 s)`. Notes include:

- `phase:modelLoad=<ms>` — model load, measured outside the timed work.
- `phase:decode=<ms>` — median per-iteration decode total.
- `phase:inference=<ms>` — median per-iteration inference total.
- `clipsPerMinute=<n>` — derived from the median.
