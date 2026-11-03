# Isolated TypeScript performance benchmark

Run from the repo root:

```sh
npm run bench:performance
```

Uses the installed Bun bundler to load the actual TypeScript modules under Node, matching the server runtime rather than timing Bun. On Windows the runner uses the npm-installed Bun executable under `%APPDATA%/npm/node_modules/bun/bin/bun.exe`. Dependencies come from the existing install; it does not install packages or rebuild SQLite.

Each run creates its own directory under ignored `benchmarks/performance/`. It generates 1,000 short PCM WAVs, two five-minute PCM WAVs, one-minute MP3/FLAC derivatives, caches and scratch SQLite databases. Budget roughly 150 MB per run. Fixtures and raw results remain for inspection; `benchmarks/performance/latest.json` points to the latest successful results by containing a copy of them. No user-configured roots or production database are used.

The runner exercises the real scanner, metadata extractor, waveform generator, waveform cache and file repository. Three scan rounds check new-index, unchanged and 1% modified cases. Other timings generally have five repetitions; metadata concurrency and compressed-format timings have three. Raw samples are retained. OS caches are not flushed, so new-index scans are not cold-disk measurements.

Experiments stay in scratch code and scratch databases:

- Identical waveform algorithm in a persistent Node worker, with exact result comparison and separate worker startup timing.
- A narrow PCM16 stereo reduction candidate, compared with the real implementation in alternating order. This experiment assumes a canonical 44-byte header and a little-endian host. A production implementation must keep the existing general RIFF parser and format fallbacks.
- A cache-hit-only path outside the real generation semaphore, with the same cache identity and peak validation. This is not a complete replacement cache implementation. Controlled occupied-slot measurements use two 250 ms holds; actual interference uses two real long-file generations.
- Actual repository queries before statistics, after `ANALYZE`, and after candidate partial sort indexes. Result IDs must match. A cursor query is compared to a raw OFFSET query with the same projection. Cursor acquisition is excluded.
- Supplemental 100,000-record scan setup reads and 10,000-record writes, with each candidate index configuration. A timestamp-only touch experiment applies only to rows already known to be active with unchanged ownership. The runner invokes `scan-scale.mjs` automatically.

Elapsed time, process CPU, event-loop delay and RSS snapshots are recorded. CPU includes worker-thread work. RSS snapshots are not per-case peak allocations. Instrumented stat/parser service times overlap and must not be summed to infer elapsed scan time. The scanner's outstanding metadata count includes work admitted by an upsert batch, including active jobs.

These results do not measure the full HTTP route, renderer, tag hydration, Electron, cold physical disk, network storage, all codec variants or a real user's library. They support a prioritized TypeScript plan, not a claim that Rust has been benchmarked.

After a new run, refresh the local HTML page, raw sample snapshot and Markdown plan with `node scripts/performance/render-report.mjs`. This writes those review artifacts in the checkout; it does not publish them externally.

## Scan and index benchmark

`bun run bench:scan` measures the real scanner against a real library index or
a generated one. Run it from the repo root:

```sh
bun run bench:scan -- --scenario all --runs 3
bun run bench:scan -- --scenario nochange --source-db <copy.sqlite> --runs 3
bun run bench:scan -- --scenario cold --root P:\SoundLibary --verify-durations 200
```

`run.mjs` bundles `driver.ts` with Bun (`@/` aliases the same way
`run.mjs` above bundles `production.ts`, so no tsx) and executes it with
`node --expose-gc`. Unlike the isolated runner, this one drives the production
wiring in `src/lib/scanner/run-scan.ts` (`startScan` / `getScanStatus`), so
scanner and repository changes are measured without editing the benchmark. The
bundle rewrites `@/lib/db` to `db-instrumented.ts`, which re-exports the real
module and times the calls the scanner makes; the timers are diagnostic only
and end-to-end numbers never depend on them.

Metadata extraction runs in the scanner's `worker_threads` pool, so the same
build step (`build.mjs`) also bundles `src/lib/metadata-worker.ts` and the
launcher passes it through `FOLEYARD_METADATA_WORKER_PATH` - the override the
pool uses outside Next. `bench:scan` therefore measures the pool production
runs, including worker startup and thread CPU, instead of its in-process
fallback. Each run records the worker count actually used and the jobs served
in-process (the pool's `getStats()`), and the timing table shows both.
`--workers N` sets `FOLEYARD_METADATA_WORKERS` for comparisons (`0` is the
in-process control arm; the default is the pool's `clamp(cores - 2, 2, 4)`).
If workers were requested and the pool fell back, the benchmark exits
non-zero. CPU is `process.cpuUsage()`, which is process-wide and includes
worker-thread time; event-loop delay is the main thread's.

| Scenario | What it measures |
|---|---|
| `cold` | Full scan into an empty database (default root `P:\SoundLibary`) |
| `nochange` | A copy is brought current by a setup scan (including the metadata refresh), then a rescan with nothing changed is measured |
| `touch50` | From the `nochange` state, `mtime_ms` is changed for 50 active rows (seeded), then a rescan |
| `flat10k` | 10,000 generated 44.1/48 kHz, 16/24-bit, mono/stereo WAVs (0.05–0.5 s): cold and rescan |
| `autotag` | A cold scan, then the post-scan Auto Tag jobs on the arrivals, waited to settle |

Each measured run records wall time, CPU user/sys, peak RSS (10 ms samples
and `process.resourceUsage().maxRSS`), files/sec, event-loop delay
p50/p99/max, the metadata pool's worker count and in-process job count,
database and WAL bytes before/after (WAL peak is reported because
SQLite checkpoints), the scan counters (discovered, indexed, skipped,
metadata, added, updated, removed, failed) and the arrivals handed to
`onComplete`/Auto Tag. `--runs N` (default 3) prints each run and the median.
`--verify-durations N` (default 200) compares stored duration, sample rate and
channels with `music-metadata` `parseFile(path, { duration: true })` and
always checks the 96 kHz Designed Kick loops (about 8.0 s after a current
scan). `--workers N` sets the pool size (see above).

Scans write settings, rows and WAL, so the benchmark only ever opens a
throwaway copy under ignored `benchmarks/scan/`. It refuses
`%APPDATA%\Foleyard`, the checkout database and the source database, and it
never writes to the library root. `--source-db` defaults to
`FOLEYARD_BENCH_SOURCE_DB` (or the performance review's copy); take your own
with `sqlite3 <live> ".backup '<copy>'"`. Non-autotag scenarios disable the
Auto Tag extension so no background jobs run between measurements. Generated
fixtures are cached in `benchmarks/scan/fixtures/` (about 450 MB) and raw
results in `benchmarks/scan/results/`. `scripts/performance/scan/BASELINE.md`
records the `feat/v8-perf` numbers and the machine they were taken on.

