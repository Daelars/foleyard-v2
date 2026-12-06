# collection-counts

Measures the **collection sidebar count query** at 100,000 files, 25 regular
collections and 50,000 memberships. The baseline is the shipped
`new SqliteCollectionRepository(sqlite).getAllCollections()`; candidates are two
ways to avoid walking the membership table on every sidebar render.

| Arm | Role | What it does |
|---|---|---|
| `production-join` | baseline | shipped `getAllCollections()`: one grouped `LEFT JOIN` over `collections -> file_collections -> files` (`removed_at IS NULL`) |
| `covering-index` | candidate | creates `idx_files_id_removed` and `idx_file_collections_collection_file` on a **copy** of the seed, then times the **same** `getAllCollections()` |
| `maintained-counter` | candidate | adds a `collections.file_count` column maintained by triggers; the measured read is a single-table SELECT (no join) |

Only the read is timed. Copying the seed database, `CREATE INDEX`, `ANALYZE` and
trigger/counter setup all happen before each arm's measured window.

## Run

```sh
npx tsx benchmarks/v2/collection-counts/run.ts --runs 1   # smoke
npx tsx benchmarks/v2/collection-counts/run.ts --runs 5   # final numbers (default)
```

Flags: `--runs N` (default 5), `--warmup N` (default 1), `--out DIR` (default
`benchmarks/results`). One result file per arm is written to
`benchmarks/results/<arm>/collection-counts.json`.

## Fixture

Generated once under `benchmarks/v2/fixtures/collection-counts/` (git-ignored):

- `seed.sqlite` — production schema (indexes and FTS) built by
  `openProductionDb`, seeded in one transaction:
  - 100,000 files, ids `file-000000` … `file-099999`, one `library/*.flac`
    path each, deterministic mtimes.
  - 25 regular collections, ids `collection-00` … `collection-24`, names
    `Collection 00` … `Collection 24`, `is_smart = 0`, no filters.
  - 50,000 `file_collections` rows. File ids are a bijection
    (`i * 7919 mod 100000`, and `gcd(7919, 100000) = 1`), so every
    `(file_id, collection_id)` pair is unique regardless of the drawn
    collection.
  - 4,000 files (every 25th, 4%) have `removed_at` set.
  - One `ANALYZE` runs against the finished seed so every arm starts from the
    same statistics.
- `fixture.json` — version and seed counts. The fixture is reused without
  reseeding when the row counts still match; delete the directory to rebuild.

Working copies are made in the OS temp directory; the measured arms only open
copies, never the seed.

## Parity

Each run maps collection id → active file count for all 25 collections, sorts by
id, and hashes the JSON (`hashJson`). All three arms produce the same
`outputHash`:

```
sha256:fdaa826f175ac5b194bcec9ebf40e9f1c3426462affe117c5ae11c317d418658
```

`checksum` is `collections=25,memberships=50000,removedPercent=4`. A mismatch is
recorded as `parity: "fail"` by `compareToBaseline` and the script exits 1.

`hashJson` and the 25-row map construction are inside the measured window; they
are identical in every arm and small relative to the joins, but they are not
free (see caveats).

## Query plans (`EXPLAIN QUERY PLAN`, captured in result notes)

`production-join`:

```
SCAN collections USING INDEX sqlite_autoindex_collections_1
SEARCH file_collections USING INDEX idx_file_collections_collection_id (collection_id=?) LEFT-JOIN
SEARCH files USING INDEX sqlite_autoindex_files_1 (id=?) LEFT-JOIN
USE TEMP B-TREE FOR ORDER BY
```

`covering-index`:

```
SCAN collections USING INDEX sqlite_autoindex_collections_1
SEARCH file_collections USING COVERING INDEX idx_file_collections_collection_file (collection_id=?) LEFT-JOIN
SEARCH files USING COVERING INDEX idx_files_id_removed (id=? AND removed_at=?) LEFT-JOIN
USE TEMP B-TREE FOR ORDER BY
```

`maintained-counter`:

```
SCAN collections USING INDEX idx_collections_name
```

The baseline does a membership index scan plus one `files` lookup per membership
(50k lookups). The covering indexes let both joins be answered from index
entries, which is the win (roughly 2.1–2.7× across three invocations). The
counter removes the membership access entirely: one indexed scan of 25
collection rows, with the count already in the row. The counter also avoids the
25-row temp b-tree sort because it can scan `idx_collections_name` in output
order; that part of the difference is tiny.

## Measured on this machine

`--runs 5 --warmup 1` (AMD Ryzen 7 5700X, Node v24.14.0, Windows):

| Arm | p50 | p95 | speedup vs baseline |
|---|---:|---:|---:|
| `production-join` | 60.03 ms | 61.22 ms | — |
| `covering-index` | 27.96 ms | 31.80 ms | 2.15× |
| `maintained-counter` | 0.09 ms | 0.13 ms | 674.53× |

Individual baseline samples were 59.8–61.2 ms; candidate spread was
26.5–31.8 ms and 0.07–0.13 ms. This is a noisy host: two earlier 5-run
invocations on the same fixture measured baseline p50 70.9 ms and 77.0 ms, with
covering-index at 28.2 / 29.0 ms and the counter at 0.10 / 0.12 ms. The covering
ratio therefore ranged 2.1–2.7×. A `--runs 1` smoke on the same fixture measured
109.9 / 30.4 / 0.10 ms; the first measured sample is the noisiest, which is why
the default is 5 runs. Treat absolute values as this machine and this SQLite
build; compare ratios from the same invocation and repeat runs.

## Caveats

- **Counter maintenance is not in the number.** The trigger cost for
  `file_collections` INSERT/DELETE and `files.removed_at` changes is real but
  outside this read benchmark; the fixture is not mutated while measuring. A
  fair counter comparison needs a write/mixed workload as well.
- **Details of the counter arm.** `collections.file_count` is initialized from
  active memberships (`COUNT(*)` per collection). Triggers keep it in sync on
  `file_collections` INSERT/DELETE and on `files.removed_at` transitions. The
  measured read is a single `SELECT ... FROM collections ORDER BY name`; there
  is no membership scan or join.
- **Index/counter setup is excluded.** `CREATE INDEX`, `ANALYZE` and trigger
  creation run once per arm on a per-arm copy before measurement. `phase:*`
  notes record their cost (~78 ms index setup, ~131 ms analyze, ~87 ms counter
  setup on this machine). Production would pay a migration cost for either
  candidate.
- **Schema is unchanged in the baseline.** The two candidates are what-if
  schema changes on copies; the shipped schema and repository are untouched.
- **Only regular collections are measured.** `includeSmartCounts` stays at its
  production default (`false`); the fixture contains no smart collections, so
  the lazy per-smart-collection `COUNT(*)` path is out of scope.
- **Counts mean active files only.** `removed_at IS NOT NULL` rows are excluded:
  4,000 of 100,000 files, spread across memberships.
- **Cache warmth matters.** All runs in an arm reuse one open copy, so later
  runs are warm after the first warmup. The copy step keeps arms isolated from
  each other, but this is not a cold-cache benchmark.
- **Windows variance is real and large.** The baseline p50 ranged 60–77 ms
  across three 5-run invocations on this host. Use p50/p95, the query plans and
  repeated invocations, not one number.

## Files

- `fixture.ts` — deterministic seed, reuse check, working-copy helper.
- `run.ts` — arms, query plans, measurement, parity, result writing.
