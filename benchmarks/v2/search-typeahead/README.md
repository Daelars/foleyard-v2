# search-typeahead

Measures **search-as-you-type** over 100,000 indexed files: five prefixes are
typed in order and each one calls the file-search handler with `limit: 500`.
The fixture is database only — no audio files are created or read — so the
timing is the query path, not filesystem I/O.

| Arm | What it does |
|---|---|
| `production-fts` (baseline) | shipped `new SqliteAudioFileRepository(sqlite).getFiles({ query, limit: 500 })`: FTS5 trigram for queries of 3+ ASCII characters, `LIKE` otherwise |
| `prefix-index` (candidate) | raw statement with the same projection as `getFiles`, `WHERE removed_at IS NULL AND filename >= ? AND filename < ?`, `ORDER BY filename ASC, id ASC LIMIT 500`; upper bound is the query plus `U+FFFF` |
| `hybrid` (candidate) | prefix range for ASCII queries that are prefixes of the `sfx_` family (`s`, `sf`, `sfx`, `sfx_0`, `sfx_0001`); production handler for anything else |

The baseline calls the shipped repository. The candidates are raw SQL and are
not wired into the application.

## Run

```sh
npx tsx benchmarks/v2/search-typeahead/run.ts --runs 1   # smoke
npx tsx benchmarks/v2/search-typeahead/run.ts --runs 5   # final numbers (default)
```

Flags: `--runs N` (default 5), `--warmup N` (default 1), `--out DIR` (default
`benchmarks/results`). Results are one file per arm at
`benchmarks/results/<arm>/search-typeahead.json`.

The first invocation seeds 100,000 rows through the production schema and FTS
triggers (about 8 seconds here); later invocations reuse the database when the
row count still matches.

## Fixture

Generated once under `benchmarks/v2/fixtures/search-typeahead/` (git-ignored):

- `search.sqlite` — 100,000 rows in the production schema, indexes and FTS5
  trigram triggers, seeded in one transaction through `openProductionDb`.

Composition, per block of 50 indices:

- slots 0–46: `sfx_000001_kick.wav` style — 94,000 rows (94%), with a
  deterministic six-digit zero-padded index and word.
- slots 47–49: `drum_…`, `vocal_…`, `tone_…` distractors — 6,000 rows (6%).
  No distractor name contains the letter `s`.
- every 25th sfx ordinal has `removed_at` set — 3,760 rows (4% of sfx).

Columns include deterministic `id = f<six digits>`, unique `path`, `filename`,
`library_root`, `directory`, `format = "wav"`, `file_size`, `mtime_ms`,
`is_favorite`, and `removed_at`. `ANALYZE` runs once at the end of seeding.
Because every `sfx_` name starts with the query and the distractors have no
`s`, each required query is both a substring and an anchored prefix of exactly
the same rows. That is what makes prefix-range and production results
comparable at all; it is a property of this fixture, not a general claim.

## Queries and parity

One measured iteration runs all five handlers in order:

```text
s, sf, sfx, sfx_0, sfx_0001
```

Each handler returns at most 500 rows. The iteration hashes
`{ query: orderedIds }` for all five (`outputHash`), and `checksum` is
`rows=100000,queries=5`. `compareToBaseline` records `speedup` and `parity`;
candidates must match the baseline hash before their timing is used.

The fixture was chosen so `s`, `sf` and `sfx` match all 94,000 sfx names (the
removed rows and `limit` reduce the returned set to 500); `sfx_0` matches all
94,000 sfx because every padded index is six digits; `sfx_0001` matches the
rows whose padded index starts `0001` (90 active rows).

## Query plans

The prefix statement is explained before the measured window and the plan is
stored in the `prefix-index` notes. All five queries use the same shape:

```text
SEARCH files USING INDEX idx_files_active_filename_id (filename>? AND filename<?)
```

That is the partial index `(filename, id) WHERE removed_at IS NULL` created by
the production schema. It satisfies both the range filter and the
`filename, id` ordering, then the table is visited only for the 500 selected
rows.

## Measured on this machine

`--runs 5`, AMD Ryzen 7 5700X, Node 24.14.0, Windows x64, 100,000 rows
(110.1 MiB database):

| Arm | p50 | p95 | speedup | parity |
|---|---:|---:|---:|---|
| `production-fts` | 85.7 ms | 97.2 ms | — | — |
| `prefix-index` | 3.0 ms | 3.3 ms | 28.47× | pass |
| `hybrid` | 2.9 ms | 3.8 ms | 30.04× | pass |

Median per-query time (ms):

| Query | production-fts | prefix-index | hybrid |
|---|---:|---:|---:|
| `s` | 1.5 | 0.7 | 0.7 |
| `sf` | 1.5 | 0.6 | 0.6 |
| `sfx` | 36.9 | 0.6 | 0.6 |
| `sfx_0` | 44.3 | 0.7 | 0.6 |
| `sfx_0001` | 1.3 | 0.2 | 0.2 |

The baseline is already cheap for one- and two-character prefixes because
those stay on `LIKE` and stop after 500 matches; the FTS5 trigram path at three
or more characters is the expensive part. The prefix range is roughly flat
across query lengths. Per-query medians are measured inside each iteration and
need not sum exactly to the iteration p50 because of per-call and hashing
overhead.

## Notes and limitations

- The fixture deliberately makes prefix and substring results identical for
  these five queries. A general search box cannot replace substring search with
  a prefix range: `kick` must still find `sfx_000001_kick.wav`. The `hybrid`
  arm only gates queries that are demonstrably prefixes of the `sfx_` family
  and falls back to the production handler otherwise.
- SQLite's default `BINARY` comparison is case-sensitive; production `LIKE`
  and the trigram index fold ASCII case. Every fixture filename and query is
  lowercase, so the comparison is fair here, but a production prefix path
  would need an explicit collation or a normalized column.
- Both arms filter `removed_at IS NULL`, matching the default `getFiles`
  behavior (only active rows).
- Results are warm: the fixture database and its pages are reused across the
  warmup and measured runs. A cold first query against a fresh OS page cache
  will be slower.
- The database is read-only during measurement; there are no concurrent
  writers, WAL growth, or filesystem changes.
- The benchmark hashes ids only. It does not assert that every projected column
  is byte-identical, although the prefix statement selects the same projection
  as `getFiles`.
- Run-to-run variance on Windows is real. Read p50 and the per-query medians,
  not a single sample.
