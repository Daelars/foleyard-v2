# watch-incremental

Foleyard has no filesystem watcher: every add, modify or delete is only
reflected after a full rescan. This benchmark quantifies that gap with a
working watcher-driven prototype and compares it against the shipped rescan
path.

**Subject:** one add + one modify + one delete at 100k files.

## Fixture

Generated once under `benchmarks/v2/fixtures/watch-incremental/` (git-ignored)
and reused on later runs:

| Part | What it is |
|---|---|
| `tree-100000/` | 100,000 zero-byte `*.wav` files in 100 directories (`dir000`..`dir099`, `clip-000000.wav`..`clip-099999.wav`) |
| `seed-100000.sqlite` | Pristine production database created with `openProductionDb` (shipped schema, indexes and FTS triggers), seeded with one row per file, deterministic ids, `format=wav`, `file_size=0`, `mtime_ms` from `stat`, `removed_at=NULL` |
| `fixture-100000.json` | Marker with the file count and the seed mtimes needed to reset the modified/deleted targets |

The seed DB is ~122 MB. `seed-*.sqlite` is never resized or written by a
measured run; each iteration copies it to `work-*.sqlite`.

Scenario targets:

- **add** `dir000\zz-added.wav` (created, 0 bytes, fixed mtime)
- **modify** `dir007\clip-000007.wav` (1 byte written, fixed mtime)
- **delete** `dir012345\clip-012345.wav` (unlinked)

All three use fixed timestamps (`ADDED_MTIME_MS`, `MODIFIED_MTIME_MS`,
`REMOVED_AT` in `fixture.ts`) so every run ends with identical bytes and the
same parity hash.

Reset before every iteration: remove the added file, restore the deleted file
and the modified file to 0 bytes, restore their seed mtimes, and copy the
pristine seed DB over the work DB (dropping `-wal`/`-shm`).

## Arms

### `full-rescan` (baseline, role `baseline`)

After each of the three changes, run the real shipped path over the whole tree:

```
productionWalk -> statAll (32-way)
  -> SqliteAudioFileRepository.getFilesByPaths in 500-path chunks
  -> production changed/unchanged decision
  -> batchTouchActiveFiles + batchUpsertFiles
  -> getScanCleanupRows diff + batchMarkRemoved
```

That is three full rescans per measured iteration. Metadata extraction is out
of scope; the fixture files are zero-byte WAVs, so a production scan would also
leave `duration` null and re-upsert rows (the production "changed" test treats
null duration as changed). `reconcileMovedFiles` is not called: the deleted and
added names do not match, so it would be a no-op.

### `incremental-watch` (candidate, role `candidate`)

- `fs.watch(root, { recursive: true })` (Windows supports recursive watching).
- Events are coalesced with a 50 ms debounce; only `*.wav` paths are kept.
- A flush stats each changed path once. If it exists, the row is written with
  the production `batchUpsertFiles`; if it is gone, `batchMarkRemoved` is used.
- The tree is never rescanned.
- The watcher is started per iteration, after the reset, and closed + drained
  before the next iteration.

Latency is measured from the filesystem mutation call to the end of the
repository write plus a row read that confirms the state is queryable.

## Parity

After the scenario, both arms compare the full DB against an untimed full
rescan of the final tree. The hash is the same streaming construction as
`hashJson` over

```
[{ directory, file_size, mtime_ms, path, removed_at }, ...] ordered by path
```

so both arms must agree on:

- the added row present with `file_size=0` and the fixed mtime,
- the modified row with `file_size=1` and the fixed mtime,
- the deleted row still present with `removed_at=REMOVED_AT`,
- every other row unchanged.

The expected hash is computed once before measurement by applying the scenario
to the tree and running one full production rescan. Every measured iteration of
both arms asserts that its final hash equals it.

## Run

```sh
# default: 100,000 files, 1 warmup, 3 measured runs, both arms
npx tsx benchmarks/v2/watch-incremental/run.ts
# or
npm run bench:watch-incremental

# one arm while iterating on the watcher
npx tsx benchmarks/v2/watch-incremental/run.ts --arm incremental-watch --runs 3

# cheap development fixture (never report this as the 100k result)
npx tsx benchmarks/v2/watch-incremental/run.ts --files 5000 --runs 1
```

Flags: `--runs` (default 3), `--warmup` (default 1), `--files` (default
100000), `--arm` (`both` | `full-rescan` | `incremental-watch`), `--out`
(default `benchmarks/results`). The result JSON records the fixture size that
was actually used.

## Results (this machine)

AMD Ryzen 7 5700X, Windows, Node 24.14.0, 100,000 files, 1 warmup, 3 runs:

| Arm | p50 | p95 | Per-change / event total |
|---|---:|---:|---|
| `full-rescan` | 62,258.5 ms | 64,617.8 ms | add 20,072.6 / modify 19,156.3 / delete 22,413.3 ms; three rescans 61,805.4 ms |
| `incremental-watch` | 898.0 ms | 1,012.3 ms | add 66.5 / modify 60.1 / delete 61.4 ms; three changes 187.7 ms |

Harness `speedup` is `62258 / 898 = 69.3x` because the candidate's sampled
iteration also includes benchmark preparation and verification. The three
actual changes are `61805 / 187.7 = 329x` faster.

The candidate's sampled iteration breaks down as:

| Phase | ms |
|---|---:|
| `phase:prepare` (reset tree + seed copy + open) | 71.2 |
| `phase:watcherSetup` | 1.3 |
| `phase:add` + `phase:modify` + `phase:delete` | 187.7 |
| `phase:hash` (full-state parity verification) | 550.7 |
| `phase:dbClose` (checkpoint + close) | 95.6 |
| `phase:watcherClose` | 0.1 |

`medianMs` is the whole sampled iteration, so it is not the per-change
latency. `phase:total` is the event-to-queryable total the benchmark exists to
measure; the parity hash, reset and close exist so each run can be verified
honestly and are reported separately.

## Watcher limitations (measured)

- Recursive `fs.watch` works reliably on this Windows machine; all runs
  delivered the add/modify/delete events. Per-event latency is dominated by the
  deliberate 50 ms debounce (events arrive within ~10-20 ms).
- Events are path-level `rename`/`change` notifications. A rename inside the
  tree is treated as a remove + add of two paths, not as the production
  `reconcileMovedFiles` relink, and directory events are ignored.
- Events with a null filename are counted and ignored; a scenario path that
  produces only such events fails loudly with
  `fs.watch delivered no usable event ...` and the arm is persisted as
  `role: unavailable` instead of inventing a latency.
- `fs.watch` throws synchronously where recursive watching is unsupported; that
  is also reported as unavailable.
- The prototype does not run metadata extraction or `ANALYZE`; it only keeps
  path/size/mtime state current.

## Files

- `fixture.ts` — fixture/seed creation, reset, parity hash, row assertions
- `full-rescan.ts` — the shipped rescan path used by the baseline
- `watcher.ts` — recursive watcher + debounce + production repository writes
- `run.ts` — arms, phases, `runMeasured`, result JSON
