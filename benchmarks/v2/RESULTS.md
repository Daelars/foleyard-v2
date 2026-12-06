# v2 benchmark results

Final quiet pass, 2026-12-05. AMD Ryzen 7 5700X (8C/16T), Windows 11 x64,
Node v24.14.0. All seven benchmarks ran sequentially in one process tree, with
no other benchmark or dashboard process running.

```sh
npm run bench:all -- --runs 3
```

One warmup plus three measured runs per available arm. p50 is `medianMs`, p95
is `p95Ms`. Speedup is `baseline p50 / arm p50`. Parity is the shared
`outputHash` contract: a candidate must produce the same bytes, ids or ranked
scores as the baseline before its timing is trusted.

The raw result files are local and gitignored, in the existing convention:

```
benchmarks/results/<arm>/<benchmark>.json
```

The dashboard under `benchmarks/ui` reads those files. They describe this
machine at this time; they are not checked in.

## Summary

| Benchmark | Arm | Role | p50 ms | p95 ms | Speedup | Parity |
|---|---|---|---:|---:|---:|---|
| duration-fallback | baseline | baseline | 3,500.8 | 3,568.0 | — | — |
| duration-fallback | optimized-scan | candidate | 6.6 | 11.1 | 529.14× | pass |
| duration-fallback | ffprobe | candidate | 260.2 | 281.4 | 13.45× | **fail** |
| rescan-100k | production | baseline | 6,078.6 | 6,146.4 | — | — |
| rescan-100k | node-narrow | candidate | 5,085.6 | 5,340.9 | 1.20× | pass |
| rescan-100k | native-walk | candidate | 2,286.3 | 2,381.7 | 2.66× | pass |
| audio-ai-batch | serial | baseline | 1,606.4 | 1,681.1 | — | — |
| audio-ai-batch | batched | candidate | 1,808.6 | 1,829.4 | 0.888× | **fail** |
| audio-ai-batch | workers-8 | candidate | 1,863.7 | 1,970.1 | 0.862× | pass |
| audio-ai-batch | native-ort | unavailable | — | — | — | unavailable |
| watch-incremental | full-rescan | baseline | 49,217.3 | 57,609.2 | — | — |
| watch-incremental | incremental-watch | candidate | 649.1 | 788.0 | 75.83× | pass |
| search-typeahead | production-fts | baseline | 80.8 | 83.8 | — | — |
| search-typeahead | prefix-index | candidate | 3.0 | 3.1 | 27.27× | pass |
| search-typeahead | hybrid | candidate | 3.0 | 3.4 | 26.56× | pass |
| find-similar | baseline | baseline | 103.0 | 108.0 | — | — |
| find-similar | cached-matrix | candidate | 13.7 | 16.0 | 7.50× | pass |
| find-similar | int8 | candidate | 20.9 | 22.2 | 4.92× | **fail** |
| collection-counts | production-join | baseline | 54.6 | 56.5 | — | — |
| collection-counts | covering-index | candidate | 26.5 | 28.0 | 2.06× | pass |
| collection-counts | maintained-counter | candidate | 0.1 | 0.1 | 780.70× | pass |

## What each result means

- **duration-fallback** — six deterministic fixtures (5 min and 30 s raw AAC,
  M4A with `moov` at the end, VBR no-Xing MP3). The production full-file parse
  takes 3.5 s for the set; exact ADTS frame counting plus MP4 `mdhd`/`moov`
  box scanning and MPEG frame counting takes 6.6 ms with identical output.
  `ffprobe` is faster than the production fallback but disagrees on duration
  (VBR MP3 estimate, AAC priming, M4A timescale), so parity is recorded as
  failed rather than hidden.
- **rescan-100k** — unchanged 100k-file rescan. The production walk + 32-way
  stat + repository reconcile takes 6.08 s. One narrow read and one UPDATE
  (`node-narrow`) is 1.20×; replacing the Node walk/stat with a stdlib Go
  sidecar (`native-walk`) reaches 2.66×. The Go child's CPU/RSS are not part
  of the Node process numbers.
- **audio-ai-batch** — 20 CLAP clips (1/5/10 s) with the local quantized model.
  The quiet run does **not** show a wall-clock win: serial 1.61 s, batched
  1.81 s, 8 workers 1.86 s. Batching cuts total CPU from ~13.4 s to ~10.4 s
  but fails the ≥0.999 cosine parity threshold (min 0.998244, ONNX batched
  reduction order). Workers preserve exact parity but use ~26 s CPU and
  4–5 GiB RSS. `native-ort` is unavailable because `onnxruntime-node` is not
  installed.
- **watch-incremental** — one add + modify + delete at 100k files. Three full
  rescans take 49.2 s; a recursive `fs.watch` with a 50 ms debounce and one
  production upsert/mark-removed per path takes 649 ms (75.8×). The final DB
  state matches a full rescan by hash.
- **search-typeahead** — five type-ahead queries over 100k rows. The shipped
  FTS5/LIKE handler takes 80.8 ms for the set; an ordered prefix range over
  `idx_files_active_filename_id` takes 3.0 ms (27.3×) with identical ids. The
  hybrid arm falls back to production for queries that are not safe prefixes.
- **find-similar** — top-20 over 20k × 512-d vectors. The shipped path re-reads
  all blobs and re-checks liveness every call (103 ms). A cached contiguous
  Float32 matrix is 13.7 ms (7.5×) with identical ranked ids/scores. Int8 has
  the same id set but rounded scores differ, so parity is failed.
- **collection-counts** — 25 collections / 50k memberships / 100k files. The
  shipped grouped join takes 54.6 ms. Covering indexes take 26.5 ms (2.06×).
  A trigger-maintained counter reads in 0.1 ms (780.7×); maintenance cost is
  not included in this read benchmark.

## Real vs unavailable

Every timed arm above is a real measurement (`mock: false`). The only
unavailable arm is `audio-ai-batch/native-ort`, written with
`role: "unavailable"` and the reason recorded in its JSON. Nothing was
downloaded or installed for this pass.

## Known parity failures

- `duration-fallback/ffprobe`: different duration semantics, max delta
  21,507.5 ms on the VBR no-Xing MP3.
- `audio-ai-batch/batched`: min cosine 0.998244 versus the 0.999 threshold.
- `find-similar/int8`: identical top-20 ids, max score delta 0.000694, but the
  rounded score hash differs.

These are reported as failures by the dashboard; they are not silently
promoted to passes.
