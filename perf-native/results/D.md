# Workstream D: Rust contract harness performance

Date: 2026-12-05  
Branch: perf/native-discover-peaks-rust  
Machine: Windows x64, AMD Ryzen 7 5700X, rustc 1.95.0

## Method and parity

All timed runs used benchmarks/cross-lang/run-timed.ps1 with one warmup and five measured runs. Ingest held the harness lock while replacing the database. Each browse result ran immediately after its corresponding ingest, against that database. No production src/ files changed and no commit was made.

The Rust baseline below was freshly measured on this machine. Ingest and browse are compared against a fresh paired Node run on the same machine; the Node timings for the other three benchmarks are 29 Nov references rather than paired runs. Every successful Rust result retained the Node outputHash.

| Benchmark | Rust baseline median / p95 ms | Node reference median / p95 ms | Parity |
| --- | ---: | ---: | --- |
| discover | 255.054 / 278.830 | 5,222.521 / 5,247.944 | pass |
| peaks | 147.915 / 148.703 | 1,394.688 / 1,403.671 | pass |
| ingest | 11,358.503 / 12,370.966 | 9,516.307 / 9,643.804 | pass |
| browse | 438.935 / 455.893 | 435.635 / 460.797 | pass |
| metadata | 1,151.314 / 1,257.443 | 985.385 / 991.976 | pass |

## Release profile and native CPU

The final release profile uses fat LTO, one codegen unit, and panic=abort.

| Stage | discover median / p95 | peaks median / p95 | ingest median / p95 | browse median / p95 | metadata median / p95 | Hashes |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Fresh baseline | 255.054 / 278.830 | 147.915 / 148.703 | 11,358.503 / 12,370.966 | 438.935 / 455.893 | 1,151.314 / 1,257.443 | pass |
| Fat LTO, codegen-units=1, panic=abort | 250.746 / 256.161 | 149.795 / 150.648 | 9,848.999 / 10,467.403 | 431.334 / 433.273 | 1,215.087 / 1,259.945 | pass |
| RUSTFLAGS target-cpu=native | 251.515 / 253.072 | 152.661 / 159.006 | 9,441.912 / 10,059.868 | 434.987 / 448.831 | 1,224.276 / 1,232.906 | pass |

Fat LTO improved discover 1.69%, ingest 13.29%, and browse 1.73%. Peaks was 1.27% slower and metadata 5.54% slower. The separate native build improved ingest another 4.13% over fat LTO, while slowing the other four by 0.31% to 1.91%. It used a separate CARGO_TARGET_DIR. target-cpu=native was removed from the final configuration because it is machine-specific.

## Discover

Top-level directories are scanned on scoped threads. Extension filtering uses OsStr, and relative strings are created only for directories and audio files. Audio paths are sorted before hashing.

| Run | Median / p95 ms | Change | Hash |
| --- | ---: | ---: | --- |
| Fat-profile baseline | 250.746 / 256.161 | baseline | pass |
| Parallel scan, first run | 48.041 / 49.379 | 80.84% faster | pass |
| Parallel scan, confirmation | 46.062 / 48.247 | repeat | pass |
| Final before UTF-16 comparator | 51.089 / 56.880 | 79.63% faster than fat profile; 79.97% faster than fresh baseline | pass |
| Final with UTF-16 comparator (current) | 74.568 / 76.466 | 70.25% faster than fat profile; 70.76% faster than fresh baseline | pass |

The UTF-16 code-unit comparator matches Node's string order for non-BMP names; it costs about 23 ms because it decodes UTF-8 per comparison. The current committed number is 74.568 ms, not 51.089 ms. Raw JSON: [baseline](raw/d/baseline-discover.json), [profile](raw/d/profile-fat-discover.json), [first parallel run](raw/d/parallel-discover.json), [confirmation](raw/d/parallel-confirm-discover.json), [pre-comparator final](raw/d/final-discover.json), [current UTF-16 run](raw/d/discover-utf16.json).

## Peaks

I specialized 16-bit and 24-bit PCM decoding, grouped frames by bin while preserving ascending frame and channel accumulation within each bin, then processed files in parallel. Results are joined in sorted-file order before summing and hashing.

The 24-bit file phase fell from 33.838 to 23.008 ms, a 32.0% gain. Total peaks time fell from 150.023 to 139.744 ms, a 6.85% gain at that step. Bin grouping improved total time by 2.98%; parallel files improved it by another 22.74%.

| Run | Median / p95 ms | Result |
| --- | ---: | --- |
| Fat-profile per-file baseline | 150.023 / 153.746 | pass |
| Specialized decode | 139.744 / 143.656 | pass |
| Bin-group loop | 135.576 / 136.210 | pass |
| Parallel files | 104.746 / 111.294 | pass |
| Final | 103.971 / 114.634 | pass |
| mmap trial | 157.421 / 158.939 | pass, rejected as 12.65% slower than specialized decode |
| Precomputed bin counts | 135.028 / 137.152 | pass, rejected; 0.40% faster and not repeatable |

Final peaks is 30.59% faster than the fat-profile result and 29.70% faster than the fresh baseline. mmap2 was removed after the regression. No file order or per-bin f64 accumulation order changed.

Raw JSON: [per-file baseline](raw/d/peaks-fat-perfile-baseline.json), [specialized decode](raw/d/peaks-24bit-fast.json), [bin grouping](raw/d/peaks-bin-groups.json), [parallel files](raw/d/peaks-parallel-files.json), [mmap](raw/d/peaks-mmap.json), [pre-count](raw/d/peaks-precount.json), [final](raw/d/final-peaks.json).

## Ingest

The final configuration is contract-shaped and production-safe, and matches the SQLite settings Node uses. It inserts 100,000 rows in 200 transactions of 500, touches 10,000 rows in 500-row batches, and uses `journal_mode=DELETE`, the default `synchronous=FULL`, the default `locking_mode=NORMAL`, 4096-byte pages, and `cache_size=-2000`, with `prepare_cached` and the fat LTO profile. That keeps crash durability and normal multi-connection locking, so it is directly comparable to Node's workload.

These are fresh paired runs on this machine, one warmup and five measured runs each, sequential under the harness lock. Rust browse ran on the Rust-built database and Node browse on the Node-built database.

| Implementation | Ingest median / p95 ms | Browse median / p95 ms | OutputHash parity |
| --- | ---: | ---: | --- |
| Rust safe final | 10,648.589 / 10,998.216 | 441.138 / 446.695 | pass |
| Node fresh paired | 9,759.942 / 10,259.903 | 409.630 / 413.096 | pass |
| Rust relative to Node | 9.10% slower | 7.69% slower | pass |

Safe ingest is 6.25% faster than the fresh 500-row baseline (11,358.503 ms), which is fat LTO plus `prepare_cached`; no durability or concurrency setting is traded for that gain. Rust ingest remains 888.647 ms (9.10%) slower than the paired Node run, and Rust browse is 31.508 ms (7.69%) slower. That agrees with Workstream C: the residual gap is inside each runtime's SQLite native build and pager path, not the benchmark code. The remaining ingest gains are exploratory and live in the prototype ceiling below; they are not part of the safe result.

### Prototype ceiling (not shippable, not workload-equivalent)

> **Prototype ceiling, not a production recommendation.** The two `Ceiling`
> rows below use `synchronous=OFF` and `locking_mode=EXCLUSIVE`, which remove
> crash durability and multi-connection access, and they change the contract's
> insert shape from 200 batches of 500 rows to one 100,000-row transaction
> (the touch phase stays at 500-row batches). That is why they are not
> comparable to Node and must not be adopted as-is. Treat this whole table as
> diagnostic; the safe final configuration is the one reported above, and the
> 93.42% figure is not a headline.

Each row includes the immediate browse result on the database produced by that ingest. Deltas use the comparison named in the result column. Timing drift means these percentages should not be added.

| Trial (exploratory) | Ingest median / p95 ms | Browse median / p95 ms | Comparison and result |
| --- | ---: | ---: | --- |
| Fat-profile, 500-row transactions | 9,848.999 / 10,467.403 | 431.334 / 433.273 | pass |
| One 100,000-row transaction, default pragmas | 2,696.180 / 2,829.346 | 518.761 / 596.289 | pass; 72.62% faster than fat profile |
| Uncached statement, first run | 7,672.936 / 7,785.328 | 433.615 / 438.582 | pass |
| Cached statement repeat | 9,425.129 / 10,320.526 | 426.384 / 429.607 | pass |
| Uncached statement repeat | 7,985.506 / 8,511.632 | 439.764 / 452.340 | pass; unpaired runs show no dependable gain |
| synchronous=NORMAL | 7,521.596 / 7,690.482 | 432.345 / 450.891 | pass; 5.81% faster than preceding uncached repeat |
| synchronous=OFF | 3,727.899 / 3,834.920 | 432.364 / 437.077 | pass; 50.44% faster than NORMAL |
| cache_size=-65536 | 3,184.615 / 3,832.003 | 426.497 / 439.021 | pass; 14.57% faster than OFF without larger cache |
| temp_store=MEMORY | 3,329.999 / 3,354.195 | 433.670 / 448.031 | pass; rejected, 4.57% slower than cache-size trial |
| locking_mode=EXCLUSIVE | 2,385.070 / 2,587.809 | 445.098 / 455.854 | pass; 25.11% faster than cache-size trial |
| Multi-row VALUES | 3,099.202 / 3,750.255 | 531.087 / 592.118 | pass; rejected, 29.94% slower than exclusive-lock trial |
| page_size=8192 | 1,972.909 / 2,547.247 | 434.499 / 434.895 | pass; 17.28% faster than exclusive-lock trial |
| Ceiling, uncached prepare | 767.181 / 803.299 | 441.698 / 448.399 | pass; prototype only |
| Ceiling, cached prepare | 746.995 / 838.588 | 422.600 / 425.649 | pass; prototype only |

The ceiling used a 100,000-row transaction, prepare_cached, synchronous=OFF, cache_size=-65536, locking_mode=EXCLUSIVE, page_size=8192, and journal_mode=DELETE. It was 93.42% faster than the fresh baseline, but the sync/locking settings are durability-unsafe and the transaction shape diverges from the contract. It is a prototype ceiling only: do not present it as shippable or recommended, and do not quote the percentage as a product result. The database page size was verified as 8192; browse after the ceiling ran on that 8192-page database.

The ceiling's cached p95 was worse than its uncached p95 (838.588 vs 803.299 ms), so the earlier prepare cache looked noisy on this workload; Workstream C's paired rerun still found `prepare_cached` 265 ms faster (3.5%), which is why the safe final keeps it.

The one-transaction experiment changes the original 500-row transaction shape. Its digest hash and row checksum match, but its transaction boundaries differ. The failed run is [ingest-one-transaction.json](raw/d/ingest-one-transaction.json), with outputHash sha256:2c648adab5ad10816e7c39486c280ba690c98685cd88568c080bd4870ec3caf5 instead of expected sha256:1d7482e3f9668cd23bfedb284e6dbbbbdfd213ce82b694a281f04644296be680. I had reused the insert batch size for timestamp touches, touching all 100,000 rows. Keeping the touch batch at 500 fixed parity.

My unpaired prepare_cached versus prepare timings were noisy. Workstream C's paired rerun found prepare_cached 265 ms faster, or 3.5%, so the safe final keeps it. C localized the Rust/Node indexed-write gap to file-backed SQLite work, but could not separate SQLite version effects from compiler and build differences. See [C's report](C.md). The safe final pragmas (DELETE journal, FULL sync, NORMAL locking, 4096-byte pages, Node's cache) do not change the cross-language cause either; they only make the comparison fair.

All ingest trials and their post-ingest browse JSON are mirrored under perf-native/results/raw/d/, named ingest-*.json and browse-after-*.json. The safe final pair: [safe Rust ingest](raw/d/safe-ingest.json), [browse after safe Rust ingest](raw/d/safe-browse.json). The fresh paired Node runs: [Node ingest](raw/d/node-safe-ingest.json), [Node browse](raw/d/node-safe-browse.json).

## Browse

Browse already reused one prepared statement per query. I tested mmap_size, cache_size, query_only, and statement-cache preparation. SQL and indexes stayed unchanged.

| Variant | Median / p95 ms | Result |
| --- | ---: | --- |
| After page-size ingest, control | 434.499 / 434.895 | pass; prototype-ceiling DB |
| mmap_size=268435456 | 425.038 / 425.581 | pass; 2.18% faster in this run |
| mmap plus cache_size | 435.495 / 442.097 | pass; no repeatable gain |
| cache_size=-65536 | 422.770 / 427.984 | pass; retained |
| query_only | 432.913 / 435.222 | pass; 0.37% faster, too small to keep |
| prepare_cached | 432.047 / 438.350 | pass; 0.56% faster, too small to keep |
| Final after safe ingest (4096-byte pages) | 441.138 / 446.695 | pass; 0.50% slower median, 2.01% better p95 than fresh baseline |

The variant rows above were measured on the prototype-ceiling (8192-byte page) database, so their absolute numbers are not the safe final. On the safe 4096-byte database, the final Rust browse is 441.138 / 446.695 ms: 0.50% slower median and 2.01% better p95 than the fresh baseline, and 7.69% slower than the paired Node browse. The final source keeps cache_size only. Final q-level p50/p95 in ms (`raw/d/safe-browse.json`): q1 0.060/0.081, q2 1.185/1.267, q3 0.060/0.087, q4 0.089/0.112, q5 2.618/2.918, q6 0.246/0.278.

## Metadata

Metadata reuses a read buffer, uses file sizes returned by the walker, avoids allocating an extension string, and parses files on scoped threads. Results are joined in sorted file order before hashing.

| Run | Median / p95 ms | Gain against prior stage | Hash |
| --- | ---: | ---: | --- |
| Fresh baseline | 1,151.314 / 1,257.443 | baseline | pass |
| Fat-profile baseline | 1,215.087 / 1,259.945 | baseline for these edits | pass |
| Buffer reuse and allocation reduction | 687.906 / 718.219 | 43.39% | pass |
| Parallel parse | 148.391 / 151.264 | 78.43% | pass |
| Final | 148.928 / 153.771 | 78.35% from buffer-reuse stage; 87.06% from fresh baseline | pass |

The final checksum reports 10,000 files and 100 failures, matching the reference.

## Final medians and parity

| Benchmark | Fresh baseline median / p95 ms | Final median / p95 ms | Total median gain | Final outputHash |
| --- | ---: | ---: | ---: | --- |
| discover | 255.054 / 278.830 | 74.568 / 76.466 | 70.76% | sha256:68951af2121539f8cc2a54ed1f99002f5b4c99f50f9cfba01bee53ca2b247bb3 |
| peaks | 147.915 / 148.703 | 103.971 / 114.634 | 29.70% | sha256:86546006c014dbbe84fb7531b7feefba67c9dccb5811a9e3ca8b024e02f395f0 |
| ingest | 11,358.503 / 12,370.966 | 10,648.589 / 10,998.216 | 6.25% | sha256:1d7482e3f9668cd23bfedb284e6dbbbbdfd213ce82b694a281f04644296be680 |
| browse | 438.935 / 455.893 | 441.138 / 446.695 | -0.50% | sha256:43c643be9f30857bfaad0f7ccc68a098e3956915381f08398ea8e051b515671f |
| metadata | 1,151.314 / 1,257.443 | 148.928 / 153.771 | 87.06% | sha256:3553fd273b60f76f280a7a18acf4691041701eead4e664ec7a750fe73c2db1ef |

All five final hashes match Node. Every raw baseline, full-suite profile, native, candidate, and final JSON is mirrored under perf-native/results/raw/d/. The discover final in this table is the post-UTF-16-comparator run (74.568 ms); the earlier 51.089 ms figure is kept only in the discover history above. The ingest and browse finals above are the safe contract-shaped runs; the 93.42% ingest ceiling lives only in the labelled prototype-ceiling subsection and is not a result. The final source has no target-cpu=native setting.

## Unverified

No second machine or compiler was measured. Workstream C could not verify the exact SQLite build-level cause. The safe final ingest now matches the contract's 500-row transaction shape; only the labelled prototype-ceiling trials used different boundaries. Native CPU results are machine-specific and are not in the final default profile.
