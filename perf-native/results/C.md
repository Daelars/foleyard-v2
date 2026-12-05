# Workstream C: Rust ingest and browse diagnosis

> **Superseded in part by `C-addendum.md`.** The +404 ms indexed-file gap
> reported below was a single-window result. Two controlled rounds in opposite
> order, including rusqlite rebuilt against SQLite 3.51.2 and same-compiler C
> controls, did not reproduce it. The stable finding is that the gap is not
> explained by SQLite version, compiler, binding or pragmas; non-CPU wait moved
> 1.2-1.7 s between rounds for every build including Node. Read the addendum
> for the final verdict.

Date: 2026-12-05. All timed work ran sequentially through `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\run-timed.ps1`, with one warmup and five measured runs. Production `src/` was not changed. Rust experiments used the copy at `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\bench-rust-c`.

## Finding

The repeatable slowdown is in the **disk-backed indexed insert path**: Rust is faster in memory with the same generated rows, bindings, and indexes, but becomes slower when those indexed rows are committed to a file using SQLite's DELETE rollback journal and FULL synchronization. This rules out rusqlite parameter binding and the Rust row generator as the source. In the isolated indexed-file microbenchmark, Rust took 8,600 ms versus Node's 8,196 ms; about 263 ms of the 404 ms difference was additional non-CPU time and about 141 ms was CPU time.

Both connections have the same reported SQLite pragmas. Their SQLite engines differ: Node uses SQLite 3.51.2 built with Clang 19.1.5, while rusqlite uses bundled SQLite 3.50.2 built with MSVC 19.50. The measurements locate the gap in the SQLite file/pager write path, but do not distinguish SQLite-version code from compiler/build differences inside that path. The primary full-harness insert gap ranged from 318 ms on the final repeat to 1,222 ms on the first paired run; the exact larger delta was not stable. The indexed-file control reproduces 404 ms of Rust slowdown. The additional 0-818 ms in the first full-harness gap remains unassigned.

Rust's digest is faster by about 312-324 ms, offsetting most of its insert penalty. That is why total ingest is inconsistent: the first paired run had Rust 511 ms slower overall, while the final paired repeat had Rust 334 ms faster overall.

## Environment and SQLite state

Machine: Microsoft Windows 11 Pro, build 26300; AMD Ryzen 7 5700X; x64. Node v24.14.0. Rustc 1.95.0 and Cargo 1.95.0. The fixture generator produced 100,000 rows; the final database was 28,880,896 bytes. Every ingest result below has `checksum=rows=100000` and the same hash, `sha256:1d7482e3f9668cd23bfedb284e6dbbbbdfd213ce82b694a281f04644296be680`.

The complete `PRAGMA compile_options` arrays and runtime state were saved at:

- `perf-native/results/raw/c/node-sqlite-state.json`
- `perf-native/results/raw/c/rust-sqlite-state.json`

(Original harness paths were under the gitignored `benchmarks/cross-lang/results/c/`; the committed copies above are the auditable evidence, content-identical apart from Git's line-ending normalisation.)

| File-backed default | node:sqlite | rusqlite bundled |
| --- | ---: | ---: |
| `sqlite_version()` | 3.51.2 | 3.50.2 |
| `synchronous` | 2 (FULL) | 2 (FULL) |
| `journal_mode` | delete | delete |
| `cache_size` | -2000 | -2000 |
| `page_size` | 4096 | 4096 |
| `temp_store` | 0 | 0 |
| `mmap_size` | 0 | 0 |
| `locking_mode` | normal | normal |
| `foreign_keys` | 1 | 1 |

Node reports 49 compile options and Rust 51. Both have FTS5, `DEFAULT_SYNCHRONOUS=2`, 4096-byte pages, a 2,000 KiB default cache, `MAX_VARIABLE_NUMBER=32766`, and the Windows mutex/VFS build. Node-only options include `COMPILER=clang-19.1.5`, `ENABLE_PREUPDATE_HOOK`, `ENABLE_SESSION`, and `ENABLE_RBU`; Rust-only options include `COMPILER=msvc-1950`, `DEFAULT_FOREIGN_KEYS`, `ENABLE_STAT4`, `ENABLE_API_ARMOR`, and `ENABLE_MEMORY_MANAGEMENT`. The reported foreign-key PRAGMA is on in both. The contract deletes `sqlite_stat4` after ANALYZE, so its presence as a compile option does not affect the final query planner data.

**Verdict on the synchronous-default hypothesis:** disproved. Both defaults are FULL. Explicit FULL runs retain the insert gap. NORMAL and WAL runs are included below, but their cross-run timing drift prevents using them to assign a stable delta.

## Official harness baseline phases

These are the first fresh Node then Rust 1+5 runs on this machine. Hash parity passed.

| Metric (ms) | Node | Rust | Rust - Node |
| --- | ---: | ---: | ---: |
| Whole benchmark median | 10,416.096 | 10,927.015 | +510.919 |
| Whole benchmark p95 | 12,854.837 | 11,552.595 | -1,302.242 |
| `schema` | 12.550 | 12.965 | +0.415 |
| `insert` | 9,145.790 | 10,367.653 | **+1,221.863** |
| `fts` | 136.070 | 143.135 | +7.065 |
| `touch` | 65.720 | 77.002 | +11.282 |
| `analyze` | 50.860 | 73.191 | +22.331 |
| `stat4` | 0.150 | 2.419 | +2.269 |
| `digest` | 511.140 | 186.829 | **-324.311** |

The phase medians are computed independently, so their deltas do not sum to the whole-run median delta. The raw whole-run samples and phase summaries are in `perf-native/results/raw/c/node-ingest-baseline.json` and `perf-native/results/raw/c/rust-ingest-baseline.json`.

A final paired repeat after the experiment suite passed the same hash check but showed substantial run-order/environment drift:

| Metric (ms) | Node | Rust | Rust - Node |
| --- | ---: | ---: | ---: |
| Whole benchmark median | 8,520.195 | 8,186.416 | -333.779 |
| Whole benchmark p95 | 11,766.874 | 9,831.372 | -1,935.502 |
| `insert` | 7,381.160 | 7,699.642 | +318.482 |
| `digest` | 506.180 | 194.215 | -311.965 |

The final raw result files are `perf-native/results/raw/c/node-ingest-final.json` and `perf-native/results/raw/c/rust-ingest-final.json`. The total ranking reverses because Rust's digest savings and the Node run spread are comparable to the insert difference. Do not treat the 29-Nov 1.51 s whole-ingest gap as a stable current-machine delta.

## Controlled ingest experiments

All variants used the same generated 100,000 rows and 500-row transactions. Every result retained the baseline hash. Node diagnostic results record raw run samples, median, p95, and phase medians; Rust results use the copied harness's raw samples, median, and p95. Committed audit copies are `perf-native/results/raw/c/variants-<name>.json` (flattened from the gitignored harness `results/c/variants/` directory).

| Change | Node insert median | Rust insert median | Verdict |
| --- | ---: | ---: | --- |
| Explicit `synchronous=FULL` | 8,562.774 | 9,270.548 | Confirms the initial Rust insert penalty with equal sync level. |
| `synchronous=NORMAL` | 9,842.467 | 8,758.353 | Opposite direction by language versus FULL; no stable sync attribution. |
| `BEGIN IMMEDIATE` | 9,819.993 | 8,620.378 | No reliable benefit; timings show the same run-order drift. |
| `cache_size=-20000` | 8,028.074 | 7,838.966 | Larger cache did not consistently favor either runtime. |
| `temp_store=MEMORY` | 8,272.247 | 8,811.147 | No useful Rust improvement. |
| `locking_mode=EXCLUSIVE` | 7,466.012 | 7,759.552 | Both were faster in this later run; normal-mode locking is not isolated as the cross-language cause. |
| `journal_mode=WAL` | 9,713.841 | 6,001.636 | Large disagreement and wide p95; not an interpretable comparison. Final harness remains DELETE. |
| Multi-row VALUES, 500 rows/statement | 5,696.217 | 5,977.688 | Both improve versus their earlier runs, but the runs were later and environmental drift prevents attributing the full change. Hash parity passed. |
| Rust cached vs uncached prepare, paired rerun | - | 7,268.346 vs 7,533.076 | `prepare_cached` saved 265 ms (3.5% of uncached insert); uncached preparation does not explain Rust being slower. |

The row generator and prepared statement do not account for the disk gap. The Rust generator creates three `String`s per row (`directory`, `filename`, and `path`), or 300,000 owned string allocations over the run. `params!` expands to a fixed slice of 15 `&dyn ToSql` references on the stack. It does not allocate a parameter vector. `String::to_sql` returns a borrowed string view. Node's generator creates one row object and three strings per row. In the in-memory microbenchmark, generator-only medians were 8.119 ms for Node and 26.996 ms for Rust. That 19 ms difference is far smaller than the indexed-file gap. The exact macro and `ToSql` implementation used by this crate are in `C:\Users\doddg\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\rusqlite-0.37.0\src\lib.rs:177` and `C:\Users\doddg\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\rusqlite-0.37.0\src\types\to_sql.rs:250`. The Rust row-generator source is `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\bench-rust-c\src\bench\ingest.rs`.

Node prepares its insert once before the 200 transaction batches. The Rust baseline calls `prepare_cached` in each batch. In the paired Rust rerun, disabling the cache made insert 265 ms slower. Cached preparation helps Rust; it does not cause the gap.

## Binding, generator, and disk-work microbenchmark

The diagnostic microbenchmark inserts the same 100,000 15-column rows in 500-row transactions with the same reported pragmas, first into memory and then into a file. It records a row-generator-only phase, insert CPU/wall time, digest, and hash. The indexed modes add the same path UNIQUE constraint and three partial indexes as the harness; FTS rebuild/touch/ANALYZE are excluded. All Node/Rust output hashes matched: `sha256:65d2baf9eec1cdff049eeb7ee23402cef72cbc85d3c6da5b773da4a5cd09e6e6`.

| Mode | Node insert median (CPU) | Rust insert median (CPU) | Rust - Node |
| --- | ---: | ---: | ---: |
| In-memory, no indexes | 171.082 (173.000) | 115.819 (109.375) | -55.263 ms |
| In-memory, UNIQUE + three indexes | 554.290 (547.000) | 505.571 (500.000) | -48.719 ms |
| File, no indexes | 791.816 (437.000) | 579.112 (359.375) | -212.704 ms |
| File, UNIQUE + three indexes | 8,196.294 (5,656.000) | 8,600.386 (5,796.875) | **+404.092 ms** |

The indexed-file difference is +140.875 ms in CPU and +263.217 ms in wall time beyond CPU. The additional delay appears only when indexed writes and file-backed DELETE-journal commits are combined: Rust is faster in each simpler control. This is the decisive evidence against a rusqlite binding or generator explanation and for the SQLite on-disk indexed commit path. The exact build-level contributor (SQLite 3.50.2 vs 3.51.2, MSVC vs Clang, or their interaction with Windows journal sync) remains unverified because those engine builds were not interchangeable in this harness.

## Digest and serialization

The main harness times the digest as its own phase: Node uses `SELECT ... .all()` followed by `JSON.stringify` for each row; Rust streams a cursor and formats each JSON row before hashing. Node's 511.140 ms is 4.9% of its whole-run median. Rust's 186.829 ms is 1.7%. Rust saves 324.311 ms here, offsetting about 27% of the first-run 1,221.863 ms insert gap. Both produce the same output hash.

## Rust release-profile check

Baseline is `lto="thin"`, `codegen-units=1`, default unwind panic behavior. The profile script restored that manifest and rebuilt it after the tests. Committed audit copies are `perf-native/results/raw/c/profiles-lto-fat.json`, `profiles-panic-abort.json`, and `profiles-thin-after-profiles.json`.

| Profile | Whole median / p95 | Insert median | Delta vs thin rerun |
| --- | ---: | ---: | ---: |
| thin, after profile runs | 8,307.655 / 10,795.707 ms | 7,804.993 ms | reference |
| fat LTO, 1 codegen unit | 8,256.152 / 10,398.603 ms | 7,753.763 ms | -51.230 ms insert |
| thin LTO, panic abort | 7,996.870 / 8,296.614 ms | 7,515.795 ms | -289.198 ms insert |

The p95 spread is much larger than either median delta. These builds do not explain the initial 1.22 s insert difference; the profile effect is small or obscured by run variance.

## Browse

The official harness baseline hash matched for both: `sha256:43c643be9f30857bfaad0f7ccc68a098e3956915381f08398ea8e051b515671f`. Whole-benchmark medians were Node 411.074 ms (p95 417.709) and Rust 468.022 ms (p95 538.098). Each query below is the median p50/p95 for one execution across the 100 executions per query; units are milliseconds.

| Query | Node p50 / p95 | Rust p50 / p95 | Observation |
| --- | ---: | ---: | --- |
| q1 | 0.091 / 0.144 | 0.062 / 0.132 | Rust faster |
| q2, OFFSET 50,000 | 1.133 / 1.297 | 1.222 / 1.643 | Rust +0.089 ms per execution |
| q3 | 0.091 / 0.150 | 0.062 / 0.091 | Rust faster |
| q4 | 0.108 / 0.187 | 0.092 / 0.143 | Rust faster |
| q5, FTS MATCH | 2.357 / 2.472 | 2.638 / 3.590 | Rust +0.281 ms per execution |
| q6 | 0.262 / 0.367 | 0.284 / 0.489 | Similar |

q2 and q5 account for about 349 ms of Node's roughly 411 ms total when multiplied by 100 executions. Rust spends about 386 ms on those same two queries. Their approximately 37 ms combined difference explains most of the total browse gap; the other four Rust query medians are faster and offset some of it. q6's plan is `SCAN files USING INDEX idx_files_active_filename_id`, and its 0.26-0.28 ms timing is plausible. The identical SQL and output hash show no evidence of an additional Rust wrapper penalty. The timing difference is concentrated in query execution.

Changing cache size from -2000 to -20000 changed custom browse totals by about 0 ms for Node and -3.7 ms for Rust. Setting `mmap_size=268435456` changed them by about -3.9 ms for Node and -10.2 ms for Rust. The hash and q6 plan remained the same. These settings do not explain the browse result. Committed audit copies are `perf-native/results/raw/c/browse-baseline-{node,rust}.json`, `browse-cache_20m-{node,rust}.json`, and `browse-mmap_256m-{node,rust}.json`.

## Review note

The raw JSON cited above was produced in the gitignored harness tree; the small
files (all under 5 MB) are mirrored under `perf-native/results/raw/c/` and the
paths in this report point at those copies (content-identical; Git may
normalise line endings).
Database files are not copied: `micro-node-file.sqlite`,
`micro-node-indexed.sqlite`, `micro-node-indexed_file.sqlite`, and
`micro-rust.sqlite` remain untracked in the harness tree. A follow-up
experiment attempts to separate
SQLite version from compiler/build in `C-addendum.md`.

## Reproduction scripts and remaining limits

Scripts are in `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments`:

- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\run-ingest-variants.ps1` and `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\node-ingest.mjs`: pragma, transaction, prepared-statement, multi-row, and pregeneration variants.
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\node-binding-micro.mjs`, `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\bench-rust-c\src\bin\binding_micro.rs`, and `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\run-binding-micro.ps1`: generator, binding, SQLite page, index, and file-write controls.
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\node-sqlite-state.mjs` and `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\bench-rust-c\src\bin\sqlite_state.rs`: runtime defaults and complete compile options.
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\node-browse.mjs` and `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\run-browse-variants.ps1`: browse cache/mmap checks and query plans.
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\ingest-experiments\run-rust-profiles.ps1`: fat-LTO and panic-abort builds; restores the thin-LTO profile.

No fixture was regenerated and `bench-rust` was not edited. The main remaining unknown is which part of the two different SQLite native builds produces the additional indexed-file commit delay. A same-version, same-compiler SQLite cross-build is needed to divide that 404 ms microbenchmark difference between SQLite release, compiler, and Windows VFS/sync behavior. The original 1.22 s full-harness insert delta is not fully reproduced; 818 ms of that first-run gap remains unexplained amid the observed 2-3 s run-to-run shifts.
