# Scan and index benchmark: `feat/v8-perf` baseline

> Status: historical. This is the "before" column for the V8 performance
> pass, not a description of current behaviour. Re-run
> `bun run bench:scan` on the same machine to compare.

Measured 2026-11-03 10:09–10:24 UTC on:

- CPU: AMD Ryzen 7 5700X 8-core / 16 threads
- RAM: 31.9 GB
- OS: Windows 11 (build 10.0.26200), NTFS
- Node: v24.14.0, Bun 1.3.13 (bundler only)
- Library: `P:\SoundLibary`, 15,877 audio files (9,242 mp3, 6,623 wav,
  11 m4a, 1 flac), warm OS file cache (no cache eviction)
- Product code: `feat/v8-perf` @ `d7ba2ed`; branch `perf/bench` adds only
  this benchmark, its documentation and one fixture test
- Database: a copy of the performance review's `base.sqlite`. It was written
  by the old extractor (`metadata_extraction_version` unset; the 96 kHz
  Designed Kick loops stored as 0.0568 s), so the `nochange`/`touch50`
  setup scan performs the metadata refresh before the measured scan.

Command (PowerShell, from the repo root):

```powershell
bun run bench:scan -- --scenario all --runs 3 --verify-durations 200 `
  --out benchmarks/scan/results/baseline.json
```

The benchmark drives the production scanner (`startScan` / `getScanStatus` in
`src/lib/scanner/run-scan.ts`) against a throwaway database copy per run. Each
scenario name below is one measured scan, except `flat10k` (cold + rescan) and
`autotag` (scan + post-scan jobs). Non-autotag scenarios disable the Auto Tag
extension, so no background jobs run between measurements.

## Headline (median of 3 runs, min–max in brackets)

| Scenario | Wall ms | CPU ms (user/sys) | Files/s | Peak RSS MB | Event loop p99 / max ms | WAL peak +KB | DB +MB | Discovered / indexed / skipped / metadata | Added / updated / removed / failed | Arrivals |
|---|---:|---|---:|---:|---|---:|---:|---|---|---:|
| `cold` | **51,270** (49,041–85,881) | **28,891** (18,391 / 10,688) | 310 | 225.3 | 100 / 424 | 5,862 | 17.1 | 15,877 / 15,877 / 0 / 15,877 | 15,877 / 0 / 0 / 0 | 15,877 |
| `nochange` | **2,788** (2,600–5,418) | **2,109** (1,297 / 891) | 5,694 | 224.0 | 132 / 163 | 4,221 | 0.0 | 15,877 / 15,877 / 15,813 / 64 | 0 / 64 / 0 / 0 | 64 |
| `touch50` | **2,914** (2,186–3,214) | **2,062** (1,234 / 843) | 5,448 | 231.4 | 97 / 168 | 4,261 | 0.0 | 15,877 / 15,877 / 15,763 / 114 | 0 / 114 / 0 / 0 | 114 |
| `flat10k.cold` | **24,749** (16,747–30,709) | **12,266** (6,704 / 5,562) | 404 | 220.2 | 100 / 250 | 5,118 | 9.4 | 10,000 / 10,000 / 0 / 10,000 | 10,000 / 0 / 0 / 0 | 10,000 |
| `flat10k.rescan` | **1,308** (1,175–2,266) | **1,313** (469 / 938) | 7,647 | 201.9 | 73 / 142 | 4,205 | 0.0 | 10,000 / 10,000 / 10,000 / 0 | 0 / 0 / 0 / 0 | 0 |
| `autotag.scan` | **50,776** (40,680–51,732) | **29,501** (18,985 / 10,516) | 313 | 232.2 | 81 / 284 | 5,850 | 17.9 | 15,877 / 15,877 / 0 / 15,877 | 15,877 / 0 / 0 / 0 | 15,877 |
| `autotag.jobs` | **10,286** (8,829–10,863) | **5,422** (4,859 / 672) | – | 244.8 | 16 / 16 | – | – | 32 jobs, 15,877 files, all succeeded | | 15,877 |

CPU totals are the median of each run's `user + system`; the parenthesised
breakdown is the median user and median system time. Peak RSS is sampled
every 10 ms; `process.resourceUsage().maxRSS` (process lifetime) reaches
225–256 MB, and about 190 MB of that is the Node/Drizzle baseline before a
scan starts (heap after GC returns to 11–12 MB).

For comparison, the performance review measured the pre-duration-fix
`feat/v8-port` scanner at 17.3–18.4 s CPU for a cold scan. Today's 28.3–29.9 s
is the cost of correct durations (`music-metadata` `parseFile`, including the
full-parse escalation), close to the native-rewrite memo's ~30–35 s estimate.
Auto Tag costs +5.4 s CPU / +10.3 s wall, matching the review's +5.5 s / +8.5 s.

## Where the scan spends its repository time

Wall time inside each `@/lib/db` call the scanner makes, median of 3 runs.
These are service times on the scan's single thread, not CPU samples, and they
only cover database work; metadata parsing dominates the rest of the scan.

| Call | cold | nochange | touch50 | flat10k.cold | flat10k.rescan |
|---|---:|---:|---:|---:|---:|
| `batchUpsertFiles` | 4,199 ms (32) | 33 ms (32) | 173 ms (32) | 2,040 ms (20) | 0.1 ms (20) |
| `batchUpdateFileMetadata` | 1,466 ms (64) | 1 ms (1) | 3 ms (1) | 701 ms (40) | – |
| `batchTouchActiveFiles` | 1 ms (32) | 500 ms (32) | 464 ms (32) | 1 ms (20) | 266 ms (20) |
| `getFilesByPaths` | 489 ms (64) | 411 ms (32) | 355 ms (32) | 260 ms (40) | 156 ms (20) |
| `getScanCleanupRows` | 0.4 ms | 30 ms | 19 ms | 0.4 ms | 10 ms |
| `analyzeStatistics` | 112 ms | 85 ms | 84 ms | 48 ms | 18 ms |
| `reconcileMovedFiles` | 80 ms | 0.2 ms | 0.2 ms | 7 ms | 0.2 ms |
| `getLibraryStats` (from 250 ms status polling) | 263 ms (191) | 21 ms (10) | 26 ms (10) | 102 ms (84) | 7 ms (4) |

The 64 duration-less files (58 odd mp3s, 6 tiny WAVs) are re-parsed and
re-upserted on every rescan, which is why `nochange` reports 64 metadata
records and 64 arrivals instead of none. `batchTouchActiveFiles` still
touches every unchanged row: 500 ms and the 4.2 MB WAL peak per rescan.

## Correctness check

`--verify-durations 200` ran after each of the 15 measured processes (200
seeded random active files each, compared with `music-metadata`
`parseFile(path, { duration: true })`):

- 0 durations off by more than 1 %, 0 sample-rate mismatches, 0 channel
  mismatches, 0 parse errors in all 15 runs.
- The 96 kHz Designed Kick loops store **8.0 s** in every scanned database
  (`cold`, `nochange`, `touch50`, `autotag`; flat10k has no such files and
  reports n/a), and match `music-metadata` within 1 %. The unscanned copy
  stores 0.0568 s.
- After the setup scan the `metadata_extraction_version` setting is 2 in
  every database, so the refresh does not repeat.

## What skews these numbers

- **`P:` I/O variance is the dominant error on wall time.** At identical CPU
  (28.3–29.9 s) the cold scan took 49.0 s, 51.3 s and 85.9 s. The no-change
  rescan ranged 2.60–5.42 s at 1.81–2.33 s CPU. Use CPU for regressions and
  wall only as a coarse bound; a single run can be off by 2×.
- **Cold means empty database, not cold disk.** The OS file cache was warm.
  Data was collected while the machine was otherwise idle, but Windows
  Defender and other filters still run on every `open`.
- **The nochange/touch50 setup scan is excluded.** Each of those processes
  first runs a 38–51 s wall / ~28 s CPU metadata-refresh scan, then the
  measured scan. Peak RSS and `maxRSS` include that setup scan (both scans
  share a process); `flat10k.rescan` likewise follows the cold scan.
- **Auto Tag blocks the event loop.** For `autotag`, the 100 ms status poll
  cannot run while the 32 jobs are working, so `observedWallMs` is 9–11 s
  later than the marker-based scan wall (49.4–61.9 s vs 40.7–51.7 s). The
  reported `autotag.scan` time comes from the scan's completion marker and
  excludes job work; the job cost is the separate `autotag.jobs` row.
- **One event-loop outlier:** `flat10k.cold` run 1 measured `max` 2,821 ms
  against 188–251 ms in the other runs; it is a GC/Defender stall, not
  something the scan does consistently.
- **Wall vs CPU for `flat10k.rescan`:** 1.2–2.3 s wall on 1.2–1.5 s CPU
  because the walk stats 10,000 files on a local disk that is otherwise
  cached; the scan is no longer CPU-bound there.
- The benchmark polls `getScanStatus` every 250 ms for the phase timeline
  (about 0.2–0.5 s of `getLibraryStats` work on a cold scan). The end time
  and CPU come from the scan's last repository call, so polling cannot make
  the scan look shorter.

## Metadata worker pool: choosing the default count (`perf/pool-bench`)

Measured 2026-11-03 11:00–11:30 UTC on the machine above, after the benchmark
was changed to measure the pool itself: `scripts/performance/scan/build.mjs`
now also bundles `src/lib/metadata-worker.ts` next to the driver, and the
launcher passes that bundle through `FOLEYARD_METADATA_WORKER_PATH` (the
override the pool uses outside Next). Every row below reports `workers = N`
and 0 in-process jobs; the launcher exits non-zero if a requested pool falls
back, so a row cannot silently be the in-process arm. `--workers 0` is that
in-process arm, kept for comparison.

`cold` is a full scan of `P:\SoundLibary` (15,877 files) into an empty
database, median of 3 runs per count, all counts in one continuous batch.
`flat10k` is the generated 10,000-WAV library on the local disk, median of 5
runs (`flat10k.cold` plus the `flat10k.rescan` wall and RSS). CPU is
`process.cpuUsage()`, which is process-wide and includes worker-thread time;
event-loop delay is the main thread's.

| workers | cold wall ms | vs best | cold CPU ms | cold peak RSS MB | cold files/s | cold el p99/max ms | flat10k wall ms | vs best | flat10k CPU ms | flat10k peak RSS MB | flat10k files/s | flat10k el p99/max ms | flat10k rescan wall ms / RSS MB |
|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---|---:|
| 0 (in-process) | 9,381 | +161.5 % | 4,125 | 212.9 | 1,693 | 402 / 514 | 5,327 | +157.7 % | 2,718 | 213.9 | 1,877 | 352 / 352 | 188 / 205 |
| 2 | 5,466 | +52.4 % | 5,922 | 248.7 | 2,905 | 45 / 54 | 3,182 | +54.0 % | 3,484 | 232.5 | 3,143 | 35 / 72 | 188 / 236 |
| 3 | 4,194 | +16.9 % | 6,125 | 270.6 | 3,786 | 48 / 124 | 2,541 | +23.0 % | 3,906 | 252.7 | 3,935 | 35 / 163 | 192 / 256 |
| 4 | **3,587** | **0 %** | 6,672 | 290.0 | 4,426 | 45 / 53 | 2,167 | +4.8 % | 4,235 | 272.3 | 4,616 | 32 / 126 | 191 / 276 |
| 6 | 3,898 | +8.7 % | 7,673 | 325.8 | 4,073 | 48 / 252 | **2,067** | **0 %** | 4,657 | 306.0 | 4,839 | 27 / 31 | 191 / 310 |
| 8 | 3,697 | +3.0 % | 7,562 | 359.5 | 4,295 | 47 / 59 | 2,103 | +1.8 % | 5,016 | 339.0 | 4,754 | 28 / 37 | 193 / 343 |

Each worker thread costs roughly 19–23 MB of peak RSS (the ~200 MB module
baseline is shared; the worker loads its own copy of the bundled extractor and
`music-metadata`). Worker CPU is higher than in-process CPU because every
worker holds that duplicate and because parallel extraction contends for
memory bandwidth, but it buys 2.6× the wall throughput and moves the
event-loop p99 from ~400 ms to ~45 ms.

Decision: the default is `clamp(usable cores - 2, 2, 4)`, i.e. a cap of 4.
4 workers have the best `cold` wall time and are within 5 % of the best
`flat10k` wall time, at the lowest CPU and RSS of any count above 3.
6 and 8 workers buy 0–9 % wall (noise-level on `cold`, which is I/O-bound on
`P:`) for +36 MB / +70 MB RSS and +1.0 s / +1.3 s CPU on `flat10k`; 3 workers
are 17–23 % slower. Cores still set the floor: 8 or more usable cores give 4,
5 cores give 3, 4 or fewer give 2.

`cold` wall is I/O-dominated on `P:`: the in-process arm measured 3.1 s in one
batch and 9.4 s in another at similar CPU, which is why the `flat10k` column
(local disk) is the stable wall signal and the table above is one batch so its
rows are comparable. Re-run with
`bun run bench:scan -- --scenario flat10k --runs 5 --workers N` to reproduce.

