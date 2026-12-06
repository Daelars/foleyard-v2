# rescan-100k

Measures an **unchanged 100k-file rescan** against a deterministic fixture:
100,000 zero-byte `.wav` files across 100 directories, already indexed in a
database built with the production schema (indexes and FTS triggers), with
1,000 of those files carrying a changed mtime.

Three arms share the same fixture and only differ in discovery/stat and
reconcile strategy:

| Arm | What it does |
|---|---|
| `production` (baseline) | `productionWalk` + `statAll(32)` + `new SqliteAudioFileRepository(...)`: `getFilesByPaths` in 500-path chunks, `getScanCleanupRows` + JS `Set` diff, `batchTouchActiveFiles`, `batchUpsertFiles` |
| `node-narrow` (candidate) | same walk/stat, then one `SELECT id,path,file_size,mtime_ms,removed_at,directory,library_root FROM files`, one JS diff, one `UPDATE files SET last_scanned_at,updated_at WHERE removed_at IS NULL`, same production upsert for the 1,000 changed rows |
| `native-walk` (candidate) | Go sidecar (`walker.go`, stdlib only) walks and stats the tree, prints JSONL `{path,size,mtimeMs}`; Node parses it and runs the same narrow storage path |

The production arm never replaces a production call with raw SQL. Raw SQL is
used only in the two candidate arms' read/touch stages.

## Run

```sh
npx tsx benchmarks/v2/rescan-100k/run.ts --runs 1   # smoke
npx tsx benchmarks/v2/rescan-100k/run.ts --runs 3   # final numbers (default)
```

Flags: `--runs N` (default 3), `--warmup N` (default 1), `--out DIR` (default
`benchmarks/results`). Results are one file per arm at
`benchmarks/results/<arm>/rescan-100k.json`.

The first invocation generates the fixture (a few minutes); later invocations
reuse it without rewriting the tree.

## Fixture

Generated once under `benchmarks/v2/fixtures/rescan-100k/` (git-ignored):

- `library/d000/sfx_000001.wav` … `d099/sfx_100000.wav` — 100,000 files, 0 bytes.
- `seed.sqlite` — 100,000 rows seeded through `openProductionDb`, in one
  transaction, with `id = f000001…f100000`, matching `path`, `filename`,
  `library_root`, `directory`, `format = "wav"`, `codec/duration/sample_rate/
  bit_depth/channels` non-null (a `duration = null` row would be treated as
  changed by the production scanner), `file_size = 0`, `mtime_ms`, `removed_at
  = NULL`, `is_favorite = 0`.
- `fixture.json` — version, root, counts.

Timestamps are deterministic whole milliseconds: file `i` has
`original = 1700000000000 + i`; every 100th file's **disk** mtime is
`original + 60000`, while the seed database keeps `original`. Because whole
milliseconds avoid float ns→ms rounding, Node `stat.mtimeMs`, Go
`UnixMilli()` and the SQLite integers agree exactly (an earlier sub-ms fixture
made 3/100k files disagree by 1 ms between Node and Go).

Every measured iteration gets a **fresh copy of `seed.sqlite`** in the OS temp
directory; all copies for an arm are made before that arm is measured, so copy
time is outside the measured window. The tree itself is never rewritten
between runs, so the changed set is always exactly the same 1,000 files. The
arms assert `removed=0`, `touched=100000`, `changed=1000`; a drifted tree fails
loudly instead of silently measuring a different workload.

Working databases and connection opens are excluded from the measured window.
The parity hash read (`phase:hash`, ~200–330 ms for 100k rows) is included in
all arms; it is noted so the totals are not over-read.

## Parity

After each run the arm hashes a stable, path-ordered JSON array of
`{path, removed_at, file_size, mtime_ms}` for all 100k rows (`last_scanned_at`
is deliberately excluded). `checksum` is
`files=100000,removed=0,changed=1000`. Identical `outputHash` across arms means
parity passed; `compareToBaseline` records `speedup` and `parity` in the JSON.

## Stage notes

Every result carries `phase:<name>=<median ms>` notes accumulated from the
measured runs: `walk`, `stat`, `read`, `diff`, `touch`, `upsert`, `hash`.
`native-walk` reports `stat=0` because the Go child does walk+stat inside
`walk` (spawn, walk, stat and JSONL parse). The Go child's CPU and RSS are
**not** part of the Node process's `cpuMs`/`rssMiB`, so the native arm's cost
is understated in CPU and its wall time still includes the child.

## Measured on this machine

`--runs 3` (AMD Ryzen 7 5700X, Node 24.14, Windows):

| Arm | p50 | p95 | speedup |
|---|---:|---:|---:|
| production | 6314 ms | 6340 ms | — |
| node-narrow | 5095 ms | 5893 ms | 1.24× |
| native-walk | 3233 ms | 3399 ms | 1.95× |

Median phases (ms):

| Arm | walk | stat | read | diff | touch | upsert | hash |
|---|---:|---:|---:|---:|---:|---:|---:|
| production | 439 | 2901 | 747 | 415 | 981 | 390 | 218 |
| node-narrow | 432 | 2587 | 217 | 384 | 827 | 409 | 249 |
| native-walk | 301 | 0 | 300 | 616 | 1052 | 529 | 326 |

Run-to-run variance is real on Windows (filesystem cache, SQLite WAL
checkpointing of ~100k updates, real-time AV). A cold first run and a warm
reused fixture differ by roughly 10–20%; use p50 and read the stages, not a
single sample.

## Notes and limitations

- `last_scanned_at` is **kept** in `node-narrow` and `native-walk`: it is read
  by `getFileIdsScannedSince` for the post-scan auto-tag arrival list, so it is
  not write-only.
- The narrow projection deliberately omits `duration` (per the benchmark
  brief). The fixture's rows all have non-null duration, so the production
  `existing.duration === null` changed-test is satisfied; a general-purpose
  narrow path would need `duration` in the projection to stay equivalent.
- Changed rows are upserted with the same null metadata the scanner writes
  before its metadata pass (metadata extraction is out of scope), so those
  1,000 rows lose codec/duration etc. The parity hash does not include
  metadata, and every arm does the same thing.
- `removed` and `reconcileMovedFiles` run through the production calls but are
  no-ops on this fixture (0 removed paths).
- The fixture must not be edited between runs; if it is, the changed/touched
  assertions fail rather than producing misleading numbers.
