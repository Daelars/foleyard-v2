# Benchmark toolchains and parity status

Recorded 2026-11-29 for the Go and Elixir implementations of
[`CONTRACT.md`](CONTRACT.md). Node and Rust were already present and were not
touched.

## Installed toolchains

Installed with `winget` (scoop is not installed on this machine; chocolatey 2.6.0
exists but was not needed). No existing toolchain was uninstalled or
reconfigured, and no elevation prompt was required.

| Tool | Version | Install path | Command |
| --- | --- | --- | --- |
| Go | go1.27.4 windows/amd64 | `C:\Program Files\Go` | `winget install --id GoLang.Go --exact` |
| Erlang/OTP | OTP 29.1.3, erts 17.1.2 | `C:\Program Files\Erlang OTP` | `winget install --id Erlang.ErlangOTP --exact` |
| Elixir | 1.20.5 (compiled with OTP 29) | `C:\Program Files\Elixir` | `winget install --id Elixir.Elixir --exact` |
| Mix | 1.20.5 | `C:\Program Files\Elixir\bin` | (ships with Elixir) |

Verification:

```
go version                                     -> go version go1.27.4 windows/amd64
"C:\Program Files\Erlang OTP\bin\erl.exe" -version
                                                -> Erlang (SMP,ASYNC_THREADS) (BEAM) emulator version 17.1.2
"C:\Program Files\Elixir\bin\elixir.bat" --version
                                                -> Erlang/OTP 29 [erts-17.1.2] [64-bit] [smp:16:16] [jit:ns]
                                                   Elixir 1.20.5 (compiled with Erlang/OTP 29)
"C:\Program Files\Elixir\bin\mix.bat" --version -> Mix 1.20.5 (compiled with Erlang/OTP 29)
```

`go env GOROOT` is `C:\Program Files\Go`; `GOPATH` is `C:\Users\doddg\go`.
Go added `C:\Program Files\Go\bin` to the machine PATH itself. The Erlang and
Elixir installers did **not** add their `bin` directories to PATH, so shells
opened afterwards still need one of:

```powershell
$env:Path = "C:\Program Files\Erlang OTP\bin;C:\Program Files\Elixir\bin;$env:Path"
```

or `benchmarks/bench-elixir/run.ps1`, which does exactly that. Nothing global was
edited to make this work.

Hex and rebar were fetched on first use (`mix local.hex --force`), and
`mix deps.get` pulled `jason 1.4.5`, `exqlite 0.43.0`, `elixir_make`,
`cc_precompiler`, `db_connection`, `telemetry`.

## Native compilation

exqlite 0.43.0 ships precompiled NIFs and selected
`exqlite-nif-2.17-x86_64-windows-msvc-0.43.0.tar.gz`
(`C:\Users\doddg\AppData\Local\elixir_make\Cache`). No C toolchain was needed.
MSVC build tools do exist on this machine (BuildTools 18, MSVC 14.50) but are not
on PATH and were not used.

Go uses `modernc.org/sqlite` v1.39.1, the pure-Go translation of the SQLite
amalgamation, so `CGO_ENABLED=0` works and no C toolchain is involved either.

## SQLite builds in play

| Runner | SQLite | STAT4 | Reports `dbBytes` |
| --- | --- | --- | --- |
| bench-node | 3.51.2 (`node:sqlite`) | no | 28,880,896 |
| bench-rust | 3.50.2 (rusqlite bundled) | yes | 28,880,896 |
| bench-go | 3.54.1 (`modernc.org/sqlite`) | yes | 28,987,392 |
| bench-elixir | 3.54.1 (exqlite bundled) | no | 28,987,392 |

`ingest` drops `sqlite_stat4` rows in every implementation, so after any ingest the
file carries only `sqlite_stat1` and q6 is pinned with
`INDEXED BY idx_files_active_filename_id`. Whichever implementation ingested last
owns `fixtures/db/library.sqlite`; the database currently in the tree was written
by `bench-go`, so it holds `sqlite_stat1` (8 rows) plus an **empty**
`sqlite_stat4` table — modernc's SQLite has STAT4 compiled in, `ANALYZE` filled
it, and `ingest` deleted every row. `EXPLAIN QUERY PLAN` for the pinned q6 on that
file is `SCAN files USING INDEX idx_files_active_filename_id`, and for the unpinned
q6 it is the duration index plus a temp B-tree.

The empty table plus 129 free pages are why `dbBytes` is larger than the Node/Rust
value; see the divergences below.

## Parity status

`outputHash` matches `bench-node` exactly for every benchmark in both new
implementations (and matches `bench-rust`, which already matches Node).

| Benchmark | Node hash (reference) | Go | Elixir |
| --- | --- | --- | --- |
| discover | `68951af2…247bb3` | match | match |
| metadata | `3553fd27…c2db1ef` | match | match |
| peaks | `86546006…f395f0` | match | match |
| ingest | `1d7482e3…96be680` | match | match |
| browse | `43c643be…15671f` | match | match |

Latest measured medians (uncontended for the Go and Elixir runs; the Node and
Rust rows are the pre-existing result files, taken earlier by another runner and
not re-measured here):

| Benchmark | Node | Rust | Go | Elixir |
| --- | --- | --- | --- | --- |
| discover | 7,477 ms | 253.0 ms | 304.2 ms | 17,245 ms |
| metadata | 1,279 ms | 1,482 ms | 817.5 ms | 2,266 ms |
| peaks | 1,909 ms | 150.4 ms | 463.6 ms | 1,326 ms |
| ingest | 9,086 ms | 9,608 ms | 10,798 ms | 13,334 ms |
| browse | 60,202 ms | 455.2 ms | 868.1 ms | 563.8 ms |

Node's `peaks` and `discover` medians are far off Rust's and the new
implementations, which suggests those two Node runs were contended; they are
quoted as stored, not re-run. Only `results/go` and `results/elixir` were written
by this work.

## Recorded divergences (not coerced)

1. **`dbBytes` / `checksum` for ingest.** Both new runners report 28,987,392
   bytes; Node and Rust report 28,880,896. SQLite 3.54.1 leaves 130 free pages
   after the fts5 rebuild (7,077 pages of 4,096 bytes), while the 3.50/3.51 builds
   used by Node and Rust leave none (7,051 pages). The row digest — the value that
   has to match — is identical.
2. **`rssMiB` in Elixir** is the peak of `:erlang.memory(:total)` sampled every
   2 ms and at work units, not the OS peak working set. Erlang has no such
   counter without a native helper.
3. **`cpuMs` in Elixir** is `erlang:statistics(runtime)` summed over 16 scheduler
   threads including busy-wait, so it can exceed wall time (about 4.4× for
   `peaks`).
4. **`discover` in Elixir** is ~60× slower than Node/Rust. `File.ls` returns names
   only, so every entry costs a `File.stat`, measured at ~100 µs per call here;
   Node's `Dirent` and Rust's `DirEntry` carry type and size from the listing. The
   hash and counts still match exactly.
5. **Go wall clock** uses `QueryPerformanceCounter` directly: `time.Now()` on this
   machine only advances in ~0.5 ms steps (measured), which cannot time five of
   the six browse queries.

## q6 plan check

`EXPLAIN QUERY PLAN` for the contract's q6 against the current database:

```
SCAN files USING INDEX idx_files_active_filename_id
```

That is the pinned plan the contract requires (`INDEXED BY`). Measured q6 p50:

| Runner | q6 p50 | plan |
| --- | --- | --- |
| Node (stored result, no STAT4) | 845.982 ms | duration index + temp B-tree |
| Rust (stored result, STAT4 present) | 0.255 ms | filename index, early LIMIT |
| Go | 0.499 ms | filename index, early LIMIT |
| Elixir | 0.448 ms | filename index, early LIMIT |

The ~30× spread in the old results is exactly the STAT4 difference the contract
describes. No extra index was added; q6 keeps the contract's schema.

## How the two implementations were run

Sequentially, one benchmark at a time, after checking that no `node`,
`bench-rust`, `bench-go` or `beam` benchmark process was running; no run was
labelled `preliminary`. `ingest` ran exclusively and rebuilt
`fixtures/db/library.sqlite`; `browse` read the existing file read-only and never
rebuilt it. `benchmarks/fixtures/` was not regenerated, moved or deleted (only the
`db/library.sqlite` that `ingest` owns by contract was rewritten).

## Nothing blocked

Both toolchains installed cleanly from winget, both implementations build from
source on this machine, and every benchmark runs with exact `outputHash` parity.
