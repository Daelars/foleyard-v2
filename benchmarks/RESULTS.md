# Cross-language benchmark results

Generated from `benchmarks/results/<language>/<benchmark>.json` after the
contract revision in [CONTRACT.md](CONTRACT.md). Every number below is read
from those files; nothing is estimated.

## Machine and method

| | |
|---|---|
| OS / arch | Windows 11 (`win32` / `x64`) |
| CPU | AMD Ryzen 7 5700X 8-Core Processor (16 logical) |
| Node | node v24.14.0, `node:sqlite` (SQLite 3.51.2) |
| Rust | rustc 1.95.0, `cargo build --release`, rusqlite (SQLite 3.50.2) |
| Go | go1.27.4 windows/amd64, `modernc.org/sqlite` (SQLite 3.54.1) |
| Elixir | Elixir 1.20.5 / Erlang OTP 29, exqlite 0.43 (SQLite 3.54.1) |

- Warmup 1; 5 measured runs for `discover`, `metadata`, `peaks`, `browse`;
  3 measured runs for `ingest`.
- Runs were strictly sequential, one benchmark process at a time. No other
  benchmark process was running. The `benchmarks/ui` Vite dev server on
  :5188 was left running as instructed.
- `browse` for all four languages read the single canonical
  `fixtures/db/library.sqlite` built by `node ingest` (SQLite 3.51.2,
  `sqlite_stat1` only), so browse timings share one file. The later
  `ingest` runs each rebuilt the database for their own language.
- Median/p95 are wall clock over the measured runs. CPU is the median of
  each run's `cpuMs`; RSS is the maximum `rssMiB` across those runs.

## Results

| Benchmark | Language | Median ms | p95 ms | CPU ms | RSS MiB | outputHash parity |
|---|---|---:|---:|---:|---:|---|
| discover | node | 5222.5 | 5247.9 | 5219.0 | 229 | 4/4 `68951af2…` |
| discover | rust | 251.0 | 257.4 | 250.0 | 18 | 4/4 `68951af2…` |
| discover | go | 279.5 | 290.7 | 296.9 | 74 | 4/4 `68951af2…` |
| discover | elixir | 18299.4 | 18605.3 | 41578.0 | 192 | 4/4 `68951af2…` |
| metadata | node | 985.4 | 992.0 | 1015.0 | 98 | 4/4 `3553fd27…` |
| metadata | rust | 1153.6 | 1179.3 | 1156.3 | 7 | 4/4 `3553fd27…` |
| metadata | go | 787.3 | 792.4 | 781.3 | 20 | 4/4 `3553fd27…` |
| metadata | elixir | 2281.5 | 2308.7 | 5782.0 | 71 | 4/4 `3553fd27…` |
| peaks | node | 1394.7 | 1403.7 | 1391.0 | 61 | 4/4 `86546006…` |
| peaks | rust | 150.5 | 156.1 | 156.3 | 59 | 4/4 `86546006…` |
| peaks | go | 444.1 | 458.8 | 468.8 | 197 | 4/4 `86546006…` |
| peaks | elixir | 1344.6 | 1395.9 | 6860.0 | 184 | 4/4 `86546006…` |
| ingest | node | 9516.3 | 9643.8 | 6532.0 | 397 | 4/4 `1d7482e3…` |
| ingest | rust | 11026.8 | 11122.3 | 8703.1 | 11 | 4/4 `1d7482e3…` |
| ingest | go | 12167.1 | 12371.0 | 9843.8 | 68 | 4/4 `1d7482e3…` |
| ingest | elixir | 12295.2 | 12729.1 | 24562.0 | 124 | 4/4 `1d7482e3…` |
| browse | node | 435.6 | 460.8 | 422.0 | 72 | 4/4 `43c643be…` |
| browse | rust | 437.8 | 465.0 | 437.5 | 8 | 4/4 `43c643be…` |
| browse | go | 831.6 | 866.9 | 843.8 | 20 | 4/4 `43c643be…` |
| browse | elixir | 555.1 | 561.2 | 1547.0 | 54 | 4/4 `43c643be…` |

Full hashes:

| Benchmark | outputHash |
|---|---|
| discover | `sha256:68951af2121539f8cc2a54ed1f99002f5b4c99f50f9cfba01bee53ca2b247bb3` |
| metadata | `sha256:3553fd273b60f76f280a7a18acf4691041701eead4e664ec7a750fe73c2db1ef` |
| peaks | `sha256:86546006c014dbbe84fb7531b7feefba67c9dccb5811a9e3ca8b024e02f395f0` |
| ingest | `sha256:1d7482e3f9668cd23bfedb284e6dbbbbdfd213ce82b694a281f04644296be680` |
| browse | `sha256:43c643be9f30857bfaad0f7ccc68a098e3956915381f08398ea8e051b515671f` |

Fixtures: `discover` 100,000 files (zero-byte content), `metadata` 10,000
files (177,273,547 bytes), `peaks` 3 WAVs (80,640,132 bytes), `ingest`
100,000 generated rows, `browse` the 28,880,896-byte canonical database.

## Parity

All four implementations produced one identical `outputHash` per benchmark,
across all measured runs, with no errors written to any result file. The
checksums also agree: `files=100000`, `files=10000,failed=100`,
`files=3,peakSum=1534.676`, `rows=100000`, `queries=6,ids=550`.

`EXPLAIN QUERY PLAN` for q6 reports
`SCAN files USING INDEX idx_files_active_filename_id` in node, rust, go and
elixir, so q6 is the pinned plan in every reader.

## Known incomparabilities and caveats

- **Elixir RSS is not OS working set.** `rssMiB` is
  `:erlang.memory(:total)`, the VM's allocation total, sampled every 2 ms and
  at work units. It is not comparable with the Windows peak working set used
  by node, rust and go.
- **Elixir CPU includes scheduler busy-wait.** `cpuMs` sums the runtime of
  all 16 scheduler threads via `erlang:statistics(runtime)`, which includes
  busy-wait. That is why Elixir CPU exceeds wall time by 2–5× and cannot be
  read as language work.
- **Elixir discover pays `File.ls` + `stat` per entry.** Elixir's `File.ls`
  carries no type or size, so every one of the 100,000 entries is `stat`ed.
  Node only stats audio files (Windows `Dirent` carries no size), and Rust
  gets type and size from the directory enumeration itself. The 18.3 s
  Elixir discover is dominated by those extra syscalls.
- **Go uses QPC.** Go measures with `QueryPerformanceCounter` because
  `time.Now` has ~0.5 ms granularity on Windows, which is too coarse for
  sub-millisecond browse queries.
- **`dbBytes` is not comparable.** It is recorded in `notes`, not the
  checksum. The same row data produces 28,880,896 bytes under SQLite
  3.51.2/3.50.2 (node/rust) and 28,987,392 bytes under 3.54.1 (go/elixir):
  page layout and free pages differ between SQLite versions. Only `rows` is
  in `checksum`.
- **q6 is pinned.** `INDEXED BY idx_files_active_filename_id` forces an
  index scan and stops after 100 matches. p50 values were node 0.267 ms,
  rust 0.264 ms, go 0.477 ms, elixir 0.456 ms. Without the pin the planner
  could choose the duration index plus a temporary B-tree (~6–9 ms) on the
  same data.
- **`ingest` includes each runtime's SQLite build.** The four ingest
  numbers partly measure different SQLite versions, not only
  language/driver overhead.
