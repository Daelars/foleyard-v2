# bench-rust

Rust implementation of the cross-language benchmark suite defined in
[`../CONTRACT.md`](../CONTRACT.md). Parity targets
`../bench-node/`, which owns the fixtures and is the reference for every
behaviour the contract leaves open (JSON byte streams, pinned bindings, the
ingest row generator, phase names).

## Build

```powershell
cd benchmarks/bench-rust
cargo build --release
```

Release profile: `opt-level = 3`, `lto = "thin"`, `codegen-units = 1`.
Bundled SQLite (`rusqlite` 0.37 + `features = ["bundled"]`, SQLite 3.50.2) so
FTS5 with the trigram tokenizer is compiled in; no system SQLite. `runtime`
reports the `rustc` version captured by `build.rs`.

`BENCH_EXPLAIN=1` prints each browse query's `EXPLAIN QUERY PLAN` to stderr.

## Run

From the repository root (result paths in the JSON are relative to the
checkout, so this matches `bench-node`):

```powershell
$bench = "benchmarks/bench-rust/target/release/bench-rust.exe"

& $bench discover --fixtures benchmarks/fixtures --out benchmarks/results/rust/discover.json
& $bench metadata --fixtures benchmarks/fixtures --out benchmarks/results/rust/metadata.json
& $bench peaks    --fixtures benchmarks/fixtures --out benchmarks/results/rust/peaks.json
& $bench ingest   --fixtures benchmarks/fixtures --out benchmarks/results/rust/ingest.json
& $bench browse   --fixtures benchmarks/fixtures --out benchmarks/results/rust/browse.json
```

```
bench-rust <discover|metadata|peaks|ingest|browse> --fixtures <dir> --out <file.json> [--runs N] [--warmup N]
```

Defaults: 1 warmup, 5 measured runs, 3 for `ingest`. `browse` needs the database
that `ingest` creates. Every run rewrites the result file and appends a copy to
`benchmarks/results/history/`; a parity (or run-to-run hash) failure still writes
the file with `error` set and exits non-zero.

Fixtures are owned by the Node implementation:

```powershell
node benchmarks/bench-node/generate-fixtures.mjs --all
```

`peaks-fixtures` (`cargo run --release --bin peaks-fixtures`) is a fallback that
writes only `benchmarks/fixtures/peaks/` using the contract's signal, for the
case where `bench-node/generate-fixtures.mjs` is unavailable.

## What each benchmark does

| benchmark | output |
| --- | --- |
| `discover` | walk, filter audio extensions, hash `/`-joined sorted relative paths (`files=<n>`) |
| `metadata` | 32 KiB header probes, hash `[[durationMs,sampleRate,channels,bitDepth,codec],…]` |
| `peaks` | 512 normalized peaks per WAV, hash concatenated little-endian float32 |
| `ingest` | rebuild `fixtures/db/library.sqlite`, hash the row digest in id order |
| `browse` | six pinned queries × 100 iterations, hash the six id lists |

Notes on parity-relevant choices, all copied from `bench-node`:

- `discover`: `totalBytes` sums audio files only; relative paths use `/`.
- `metadata`: containers whose declared extent passes EOF fail, as do frame or
  box chains that do not end exactly at EOF; `durationMs` is
  `round(samples/sampleRate*1000)`; `bitDepth` is `null` for MP3 and AAC; an
  MP4 whose `moov` is outside the 32 KiB window fails (duration null).
- `peaks`: one f64 accumulator per bin, frame-then-channel summation order, no
  reordering or vectorising; the app's PCM16 fast path is not used because the
  generic path is documented to be identical.
- `ingest`: row generator, batches of 500, `PRAGMA journal_mode = DELETE`,
  `files_fts` rebuild, 500-row touch transactions, `ANALYZE`, then the
  `JSON.stringify` row digest.
- `browse`: bindings `q4 = "root/17"`, `q5 = MATCH "sfx_1"`,
  `q6 = LIKE "root/1%"`; hash input is each query's `ids.join(",")`, the six
  joined by `"\n"`; per-query p50/p95 over 100 iterations, medians across runs.

## Known comparability caveat: `sqlite_stat4` and query 6

`outputHash` matches `bench-node` for all six queries, but q6's *timing* depends
on which runtime built the database:

```
rust (rusqlite, SQLITE_ENABLE_STAT4): SCAN files USING INDEX idx_files_active_filename_id
node (node:sqlite, no STAT4)        : SEARCH files USING INDEX idx_files_active_duration + TEMP B-TREE
```

`ANALYZE` in a STAT4-enabled build also writes `sqlite_stat4` histograms, and
those histograms make the planner walk `filename, id` and stop after the `LIMIT
100` matches (~0.25 ms per query here). `node:sqlite` is built without STAT4, so
its `ANALYZE` leaves only `sqlite_stat1`, and every reader of that database falls
back to scanning the `duration` index (~6–9 ms per query). The ids are identical
either way; only the plan differs, by roughly 30x on this fixture.

Reproduce with `BENCH_EXPLAIN=1` against a database built by each side. If
comparable q6 timings are wanted, both runtimes need the same STAT4 setting (or
the ingest step should drop `sqlite_stat4` after `ANALYZE`).

## Layout

```
src/main.rs      CLI dispatch, result wiring
src/cli.rs       argument parsing
src/harness.rs   warmup/measure loop, timing, result + history writer
src/sys.rs       CPU time and peak RSS (GetProcessTimes / K32GetProcessMemoryInfo)
src/util.rs      ISO time, hashing, machine info, path/number formatting
src/walk.rs      allocation-light directory walk (Windows dirent carries size)
src/bench/*.rs   one module per benchmark
src/bin/peaks_fixtures.rs   fallback peaks-fixture writer
```
