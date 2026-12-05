# Workstream C addendum: SQLite version, compiler and binding

Date: 2026-12-05. Follow-up to `perf-native/results/C.md`. Every timed run used
`C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\run-timed.ps1`,
1 warmup + 5 measured runs, strictly one process at a time. Production `src/`
was not changed. The microbenchmark is the same 100,000-row, 15-column,
500-row-transaction, DELETE-journal, `synchronous=FULL` indexed-file insert used
in C.md; it creates the same UNIQUE path plus three partial indexes.

## Builds measured

| Variant | SQLite | Compiler | How it was produced |
| --- | --- | --- | --- |
| `node:sqlite` (reference) | 3.51.2 | clang-19.1.5 | Node v24.14.0 bundled engine |
| rusqlite bundled | 3.50.2 | msvc-1950 | crates.io `libsqlite3-sys` 0.35.0 |
| rusqlite bundled | 3.51.2 | msvc-1950 | same crate, amalgamation swapped to 3.51.2 |
| better-sqlite3 control | 3.53.0 | msvc-1944 | repo-root `better-sqlite3` |
| standalone C | 3.50.2 | clang-22.1.4 | Clang `-O3` against the 3.50.2 amalgamation |
| standalone C | 3.51.2 | clang-22.1.4 | Clang `-O3` against the 3.51.2 amalgamation |

The two rusqlite builds differ only in the bundled SQLite amalgamation; both
report `COMPILER=msvc-1950`. The two C binaries report their versions at
runtime and embed `COMPILER=clang-22.1.4`. The Node reference is
`node:sqlite`; `better-sqlite3` is a separate C++ binding and is therefore a
build-family control, not a like-for-like binding.

## Indexed-file insert, two rounds

Every sample produced `outputHash=sha256:65d2baf9eec1cdff049eeb7ee23402cef72cbc85d3c6da5b773da4a5cd09e6e6`,
100,000 rows. p95 with five samples is the maximum. Round 1 completed in the
order node, rusqlite 3.50.2, better-sqlite3, rusqlite 3.51.2, C 3.50.2,
C 3.51.2. Round 2 repeated them in reverse order (C 3.51.2 first, node last).

| Variant | R1 median / p95 ms | R1 CPU / non-CPU ms | R2 median / p95 ms | R2 CPU / non-CPU ms |
| --- | ---: | ---: | ---: | ---: |
| node:sqlite 3.51.2 clang | 8,333.16 / 8,814.68 | 5,875.00 / 2,339.84 | 9,622.86 / 10,583.35 | 5,719.00 / 3,912.13 |
| rusqlite 3.50.2 msvc | 8,339.36 / 10,239.05 | 5,906.25 / 2,522.73 | 9,818.25 / 11,500.76 | 5,984.38 / 3,707.88 |
| rusqlite 3.51.2 msvc | 9,500.41 / 11,082.53 | 5,562.50 / 3,766.03 | 9,347.55 / 9,946.21 | 5,609.38 / 3,738.18 |
| better-sqlite3 3.53.0 msvc | 10,312.71 / 11,221.34 | 6,312.00 / 4,000.71 | 9,729.16 / 10,799.74 | 5,672.00 / 3,777.46 |
| C 3.50.2 clang | 9,360.35 / 11,154.03 | 5,546.88 / 3,910.91 | 9,419.80 / 9,766.15 | 5,609.38 / 3,861.01 |
| C 3.51.2 clang | 9,357.27 / 9,839.09 | 5,515.63 / 3,841.65 | 9,096.48 / 10,145.25 | 5,359.38 / 3,718.81 |

Raw JSON (also mirrored under
`C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\results\raw\c-addendum\`):

- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\results\c-addendum\node-sqlite-3512.json`
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\results\c-addendum\rusqlite-3502-indexed-file.json`
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\results\c-addendum\better-sqlite3-3530.json`
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\results\c-addendum\rusqlite-3512-indexed-file.json`
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\results\c-addendum\c-clang-3502.json`
- `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\results\c-addendum\c-clang-3512.json`
- Round 2 files use the `r2-` prefix in the same directory.

## Full Rust harness ingest, 3.51.2-patched

One fresh 1+5 ingest run with the patched rusqlite, alongside contemporaneous
node:sqlite and unpatched-rusqlite runs. All three hashes are the unchanged
`sha256:1d7482e3f9668cd23bfedb284e6dbbbbdfd213ce82b694a281f04644296be680`.

| Implementation | Total median / p95 ms | Insert phase ms | Digest phase ms |
| --- | ---: | ---: | ---: |
| node:sqlite 3.51.2 | 10,083.03 / 10,543.46 | 9,254.49 | 564.19 |
| rusqlite 3.50.2 | 9,672.02 / 9,865.81 | 9,178.41 | 192.47 |
| rusqlite 3.51.2 (patched) | 9,494.74 / 11,965.46 | 9,005.95 | 183.15 |

Files:
`C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\results\c-addendum\full-ingest\`.

## Verdict: unresolved, no reproducible version or compiler effect

- **SQLite version: not supported.** Same-compiler C 3.50.2 vs 3.51.2 differed
  by -3.08 ms in round 1 and -323.32 ms in round 2 (3.51.2 never slower). The
  same-version swap inside rusqlite gave +1,161.05 ms and -470.70 ms: the sign
  reverses. Version cannot explain a stable penalty.
- **Compiler/build family: not supported.** At 3.51.2, Rust/MSVC was +143.14
  and +251.07 ms slower than C/Clang. At 3.50.2 it was -1,020.99 and +398.45 ms.
  The `better-sqlite3` MSVC control was the slowest run in round 1 (+1,979.54 ms
  vs node) but only +106.30 ms in round 2.
- **Binding/pragma/workload: not supported.** The original isolated +404.09 ms
  Rust penalty did not reproduce in either round: rusqlite 3.50.2 vs
  node:sqlite was +6.19 ms in round 1 and +195.39 ms in round 2. In the fresh
  full ingest, Rust's insert phase was 76-249 ms *faster* than node's.
- **What did move:** non-CPU wall time. Round 1 node/rusqlite-3.50.2 had
  2,339.84/2,522.73 ms of non-CPU wait; every later build, including the same
  node:sqlite, landed at 3,707-4,001 ms. That ~1.2-1.7 s swing is larger than
  every build delta measured here and coincides with the whole round-2 shift.
- **Conclusion:** the earlier +404 ms difference is not attributable to SQLite
  3.50.2 vs 3.51.2, MSVC vs Clang, or the rusqlite binding on this evidence. It
  was either a transient environment/storage effect or an artefact of a single
  run window; the controlled cross-build did not reproduce it.

## Unverified and caveats

- Two rounds of 5 samples each; p95 is the maximum of five, so it is a weak
  tail estimate.
- `hash-sqlite-micro.mjs` reopens the C database with `node:sqlite` and
  overwrites the JSON `compileOptions` array with Node's options. The C
  `compiler` field and binary strings are the authoritative record
  (clang-22.1.4). The C build has `THREADSAFE=2` and omits rusqlite's
  `ENABLE_*`/`ENABLE_STAT4` options, so "matching flags" is close but not
  byte-identical; none of those options touch the DELETE-journal pager path.
- `better-sqlite3` combines SQLite 3.53.0, MSVC 19.44, and a different C++
  binding, so its result cannot separate build family from wrapper.
- No ETW/ProcMon storage tracing was done, so the non-CPU wait is not attributed
  to a specific Windows cache, AV, or journal-sync component.
- The patched rusqlite build changes only the bundled amalgamation; hash parity
  confirms identical schema and row content, not identical page layout.
