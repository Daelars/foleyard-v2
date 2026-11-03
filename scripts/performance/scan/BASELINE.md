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
