# find-similar

Measures `findSimilar(fileId, { model, topN: 20 })` over **20,000 files x
512-d vectors** against a deterministic production-schema fixture:

- `baseline` (shipped) — `createV2EmbeddingOperations(...).findSimilar` with
  ports from `SqliteEmbeddingRepository`. Every call re-reads the target and
  all 20,000 blobs, checks liveness in 998-id chunks, and scores with the
  shipped `cosineSimilarityTyped`.
- `cached-matrix` (candidate) — materializes all vectors once into one
  contiguous `Float32Array`, precomputes per-vector norms, caches a live bit
  set, then scores warm. Same cosine formula as the baseline.
- `int8` (candidate) — quantizes the cached matrix to symmetric per-vector
  int8 (`scale = max|x| / 127`) and uses an integer dot product, normalized by
  the float norms.

## Run

```sh
npx tsx benchmarks/v2/find-similar/run.ts --runs 1   # smoke
npx tsx benchmarks/v2/find-similar/run.ts --runs 5   # final numbers (default)
```

Flags: `--runs N` (default 5), `--warmup N` (default 1), `--out DIR` (default
`benchmarks/results`). One result file per arm is written to
`benchmarks/results/<arm>/find-similar.json`.

The baseline and both candidates use the same fixture. Cache materialization
happens during warmup, so the default `--warmup 1` keeps it outside the measured
window. With `--warmup 0` the first measured run pays the cold cost.

## Fixture

Generated once under `benchmarks/v2/fixtures/find-similar/` (git-ignored) by
`fixture.ts`:

- `find-similar.sqlite` — 20,000 `files` rows and 20,000 `file_embeddings` rows
  for `Xenova/clap-htsat-unfused`, `dim = 512`, built through
  `openProductionDb` in one transaction, then `ANALYZE` once.
- Files are `file-000000` … `file-019999`; every 25th (`file-000000`,
  `file-000025`, …) has `removed_at` set, so 800 of 20,000 (4%) are dead.
- Vectors are seeded, normalized `Float32` values from
  `rngFor("find-similar:vector:<index>")`, stored as little-endian blobs. The
  same command produces the same bytes on every machine.
- The target is `file-000001` (live), `topN = 20`, checksum
  `vectors=20000,dim=512,topN=20`.

The SQLite file is about 99.4 MB on disk; the vector payload is
`20,000 * 512 * 4 = 40,960,000` bytes.

## Parity

`outputHash` is `hashJson` of the ranked top-20 as
`[{ fileId, score: round(score, 6) }]`. Identical hashes mean exact parity.

- `cached-matrix` reproduces the baseline score arithmetic bit-for-bit:
  same `Float32` inputs, same dot/norm order, same cosine expression, same
  sort. Its parity is a strict **pass**.
- `int8` scores are approximate, so its hash differs by design. On this
  fixture the top-20 **id set is identical** to the baseline and the maximum
  score delta is `0.000694`, but the benchmark records `parity=fail` rather
  than hashing ids only or rounding away the difference. The JSON notes carry
  `int8:id-set-equal` and `int8:max-score-delta` for the honest picture.

## Measured on this machine

`--runs 5`, AMD Ryzen 7 5700X, Node 24.14, Windows:

| Arm | p50 | p95 | speedup | parity |
|---|---:|---:|---:|---|
| baseline | 101.8 ms | 115.7 ms | — | — |
| cached-matrix | 15.3 ms | 17.0 ms | 6.66x | pass |
| int8 | 18.8 ms | 22.0 ms | 5.41x | fail |

Median phases (ms) from the measured runs:

| Arm | read | liveness | math | materialize (cold, once) |
|---|---:|---:|---:|---:|
| baseline | 49.6 | 27.2 | 29.6 | — |
| cached-matrix | 0 | 0 | 15.2 | 136.4 |
| int8 | 0 | 0 | 18.7 | 238.3 |

`phase:materialize` is the one-time cold build performed during warmup:
reading all blobs, copying into the contiguous matrix, computing norms and the
live set (plus quantization for `int8`). The 40.96 MB float matrix costs about
137 ms once; against the ~86 ms per-call gap to the baseline, the cache breaks
even after roughly two calls and is then 5–7x faster per call. The int8 build
is slower because it rescans each vector to find `max|x|` and quantize, but the
resulting matrix is 10.24 MB instead of 40.96 MB.

## Caveats

- The baseline really does re-read every blob each call (`port.list`), plus one
  point read for the target. That is the shipped `findSimilar` path measured
  here, not a hand-written blob scan.
- Liveness is a real chunked SQL query over `files` (21 statements for 20k
  ids) in the baseline. The candidates reuse the cached live bit set after
  warmup; a production cache would need an invalidation hook on scan/remove.
- Materialization is single-threaded JavaScript and includes SQLite read,
  copy, norm accumulation and (for int8) quantization. It is paid once per
  process, not once per search.
- `cached-matrix` still does a full 20k-element sort to keep tie behavior
  identical to the baseline. A production top-k heap could reduce the `math`
  phase further, at the risk of tie ordering.
- `int8` is slower than the float cache here (18.8 vs 15.3 ms) despite using
  one quarter of the memory: JavaScript `Int8Array` loads and the extra
  per-vector scale multiply outweigh the smaller working set at this size. It
  remains a memory/throughput trade-off, not a speed win on this machine.
- The fixture is synthetic and cache-warm after warmup. Real `findSimilar`
  calls also pay result DTO construction and any host lookups outside this
  benchmark's measured call.
