# Native prototypes for discover and peaks

Date: 2026-12-05. Branch `perf/native-discover-peaks-rust`. Prototype and
measurement round only: production code under `src/` is unchanged and no
prototype is wired into the application.

Machine: AMD Ryzen 7 5700X (8C/16T), Windows 11 x64, Node v24.14.0,
rustc 1.95.0. All benchmarks ran sequentially under a global mutex, one
process at a time, with one warmup and five measured runs. Median and p95 are
wall clock; p95 with five samples is the maximum. `outputHash` parity is the
gate: a faster run with a different hash is FAILED and excluded.

Production `src/` was verified clean (`git status`/`git diff`). Prototype code
is included under `perf-native/` (committed separately); the cross-language
contract harness and shared fixtures stay in the gitignored
`benchmarks/cross-lang/`. Raw result JSON is mirrored under
`perf-native/results/raw/`.

## Baseline

29 Nov reference harness, same machine (not production):

| Benchmark | Node ms | Rust ms |
| --- | ---: | ---: |
| discover | 5,222.5 | 251.0 |
| peaks | 1,394.7 | 150.5 |
| ingest | 9,516.3 | 11,026.8 |
| browse | 435.6 | 437.8 |
| metadata | 985.4 | 1,153.6 |

Production differs: Node discover is about 2.0 s at 100k files, and production
peaks is about 390-421 ms with 24-bit decode the bottleneck.

## A. Native discover/rescan

Production Node path (`streamAudioFileBatches` + `RealFileSystemSeam.stat` via
`mapConcurrent(32)`) versus a Rust enumerator that takes type/size/time from
the Windows directory listing. 100k files, 42,000 matching production audio
extensions, canonical hash over `path\tsize\tmtime`.

| Path | Median ms | p95 ms | Parity |
| --- | ---: | ---: | --- |
| Production Node (740.8 walk + 1,282.2 stat) | 2,023.0 | 2,048.2 | reference |
| Rust standalone | 270.3 | 286.2 | pass |
| Rust sidecar: spawn + 2.23 MB TSV + parse | 411.5 | 415.8 | pass |

Rust is 7.5x faster standalone and 4.9x end-to-end; sidecar overhead is about
140 ms. The standalone figure is after the UTF-16 order fix; the sidecar was
not re-run after that fix, so its current value is about 10 ms higher than
shown. A confirmation rerun measured Node at 2,665 ms (walk variance, one
3.8 s outlier), so read the ratio as ~5-7x, not a fixed constant.

Integration: an in-process napi-rs addon removes the measured 150 ms
serialization/spawn cost; a sidecar keeps Rust out of the runtime bundle but
needs bounded streaming, cancellation, and partial-failure propagation.
Reconciliation, DB writes, metadata queueing, progress and error accounting
stay in Node. The prototype now continues past unreadable directories and
failed entries instead of aborting the walk. Symlinks and junctions are
skipped, which matches Node 24: its `Dirent` reports them as symbolic links,
not files, so production skips them too. Sort order was changed to UTF-16
code units to match JavaScript for non-BMP names. The remaining gap is
cancellation, bounded streaming and progress/error reporting.

## B. Native peaks

Production `generateWaveform` versus a Rust 16/24-bit decoder with the same
f64 accumulation order. Three fixtures: 300 s stereo PCM16, 60 s mono PCM16,
60 s stereo PCM24.

| Implementation | 24-bit file ms | Total median / p95 ms | Parity |
| --- | ---: | ---: | --- |
| Production Node | 223.2 | 392.5 / 413.9 | reference |
| Rust single read | 24.7 | 144.6 / 147.0 | pass |
| Rust mmap | 27.3 | 156.6 / 162.2 | pass |
| Contract Rust generic | - | 159.4 / 179.7 | pass |
| Rust batch sidecar + 6,144 B IPC | 24.7 | 160.5 / 166.3 | pass |

The 24-bit path is 9.0x faster and total is 2.7x faster. mmap was slower than
one read. IPC for 512 float32 peaks per file is negligible next to decode;
process startup, not transfer, is the sidecar cost. A napi-rs addon avoids
it. Compressed formats must stay on the existing ffmpeg path, and the native
path must keep the waveform cache's slot limit and cancellation behavior.

## C. Why Rust is not faster on ingest/browse

Ingest includes each runtime's SQLite build (Node `node:sqlite` 3.51.2,
Clang; rusqlite bundled 3.50.2, MSVC). Both report identical runtime pragmas:
DELETE journal, `synchronous=FULL`, `cache_size=-2000`, page 4096, mmap 0.
Re-measured baseline: Node 10,416 ms, Rust 10,927 ms; insert +1,222 ms,
digest -324 ms. A later paired run had Rust 334 ms faster overall, so the
29 Nov 1.5 s gap is not stable.

Controlled 100k-row microbenchmark, same schema/pragmas:

| Mode | Node ms | Rust ms | Rust - Node |
| --- | ---: | ---: | ---: |
| In-memory, no indexes | 171.1 | 115.8 | -55.3 |
| In-memory, UNIQUE + 3 indexes | 554.3 | 505.6 | -48.7 |
| File, no indexes | 791.8 | 579.1 | -212.7 |
| File, UNIQUE + 3 indexes | 8,196.3 | 8,600.4 | **+404.1** |

The first pass found the gap only for file-backed indexed commits: +141 ms
CPU and +263 ms non-CPU wait, with binding, row generation, prepared-statement
caching and pragma defaults ruled out. `prepare_cached` saved Rust 265 ms
(3.5%) but did not explain the gap.

The addendum did **not reproduce** the +404 ms penalty. Two rounds of 5 runs
in opposite order, with matched builds, gave: node:sqlite +6 / +195 ms versus
rusqlite 3.50.2, and the SQLite 3.50.2→3.51.2 delta flipped sign inside
rusqlite (+1,161 / -471 ms). Same-compiler C controls differed by -3 / -323 ms
between versions. At 3.51.2, Rust/MSVC was +143 / +251 ms versus C/Clang; the
better-sqlite3 MSVC control was +1,980 / +106 ms versus Node. The only
consistent movement was non-CPU wall time, which jumped 1.2-1.7 s between
rounds for every build including node:sqlite. In the fresh full ingest,
Rust's insert phase was 76-249 ms faster than Node's.

Verdict: the 29 Nov / first-pass Rust ingest penalty is not attributable to
SQLite version, compiler, binding or pragmas on this evidence. It is most
consistent with transient Windows storage/cache/AV variance; the controlled
cross-build did not reproduce it. No stable cause remains.

Browse: Node 411.1 ms, Rust 468.0 ms. q2 (OFFSET 50,000) and q5 (FTS) are
~349 ms of Node's total and ~386 ms of Rust's; that 37 ms is most of the gap.
Rust is faster on q1/q3/q4. q6 uses the pinned filename index in both. No
wrapper or planner difference was found. Cache/mmap changes moved the total
by <4 ms.

Full evidence and the two-order build matrix: `perf-native/results/C-addendum.md`.

## D. Rust harness optimizations

Fresh Rust baseline and final, contract harness. Each change measured
separately in `perf-native/results/D.md`; all final hashes match Node. Ingest
and browse use a fresh paired Node run on this machine; the other three use
29 Nov Node references.

| Benchmark | Baseline median / p95 | Final median / p95 | Gain |
| --- | ---: | ---: | ---: |
| discover | 255.1 / 278.8 | 74.6 / 76.5 | 3.4x |
| peaks | 147.9 / 148.7 | 104.0 / 114.6 | 1.4x |
| ingest | 11,358.5 / 12,371.0 | 10,648.6 / 10,998.2 | 1.07x\* |
| browse | 438.9 / 455.9 | 441.1 / 446.7 | 0.99x\* |
| metadata | 1,151.3 / 1,257.4 | 148.9 / 153.8 | 7.7x |

\* Paired on this machine, 1 warmup + 5 runs: Node ingest 9,759.9 / 10,259.9
ms, Node browse 409.6 / 413.1 ms. Rust ingest is 888.6 ms (9.1%) slower and
Rust browse 31.5 ms (7.7%) slower than the paired Node. The safe ingest keeps
the contract's 500-row batches, `synchronous=FULL`, `locking_mode=NORMAL`,
4096-byte pages and Node's `cache_size=-2000`.

Unsafe ceiling, stated separately: the earlier prototype ceiling (single
100,000-row transaction, `synchronous=OFF`, `locking_mode=EXCLUSIVE`,
`page_size=8192`) reached 747.0 / 838.6 ms, 93.4% below baseline. It removes
crash durability and multi-connection access and diverges from the contract
transaction shape, so it is **not shippable, not workload-equivalent and not
a result**. Cached prepare also had the worse ceiling p95 (838.6 vs 803.3
uncached).

Changes, each with parity: fat LTO + `panic=abort` (discover +1.7%, browse
+1.7%; peaks and metadata slightly slower); target-cpu=native excluded as
non-portable; parallel discover (+79.6%); peaks 24-bit decode (+32.0% on that
file), bin grouping (+3.0%), parallel files (+22.7%); ingest safe
contract-shaped config, fat LTO plus `prepare_cached` (+6.3%); browse retains
the larger cache (about even on the safe database); metadata buffer reuse
(+43.4%) and parallel parse (+78.4%).

## Verification

Run with the gitignored `benchmarks/` scratch tree moved out of the checkout,
so the checks see the same tree CI sees.

- `npm run typecheck`: pass.
- `npm run lint`: pass, 0 errors, 24 warnings (17 pre-existing warnings plus
  7 unused-symbol warnings in the generated `perf-native/node/production.mjs`
  bundle and one in the discover harness).
- `npm test`: 102 files passed, 627 tests passed, 8 expected failures.
- Production `src/`: unchanged (`git diff` contains only `perf-native/`,
  `RESULTS.md` and `.gitignore`).

## Review findings addressed

An independent review confirmed every reported `outputHash` against raw JSON,
the median/p95 math, the global lock, the removed `target-cpu=native`, and the
clean `src/`. It flagged two blockers: unqualified `synchronous=OFF` /
`locking_mode=EXCLUSIVE` in the ingest result, and committing build artifacts.
Both are addressed here (explicit prototype-only warnings, added
`.gitignore` rules, and a safe contract-shaped ingest reported as the result
with the ceiling kept separately). Real issues kept as caveats: D's
discover/peaks/metadata Node numbers are not paired (ingest and browse now
are); A's Node total excludes its sort while Rust includes it; sort
order is UTF-8 vs UTF-16; pre-1970 mtimes clamp; the Rust walk aborts on the
first error; B's first report lacked raw JSON, now added.

## Unverified

- No production integration, Electron runtime test, packaging test, or real
  library was exercised.
- Discover timings are warm-cache and show large Windows/AV variance; cold
  storage, network shares, permissions, junctions and changing files are not
  covered.
- Peaks covers the three integer PCM fixtures only; 8/32-bit, float,
  WAVE_FORMAT_EXTENSIBLE, compressed formats, cancellation and slot limits
  were not run through the prototype.
- Ingest/browse attribution is unresolved: the first-pass Rust penalty did
  not reproduce under controlled cross-builds, and the remaining differences
  track non-CPU Windows storage/cache/AV variance. No ETW/ProcMon tracing was
  done, so that variance is not attributed to a specific component.
- No ABI/packaging work for napi-rs; sidecar overhead is measured, addon
  overhead is inferred.
