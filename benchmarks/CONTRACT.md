# Cross-language benchmark contract

Side-project scope: everything under `benchmarks/` is local and gitignored.
Goal: identical workload, identical fixture, comparable JSON, per language.

## Layout

```
benchmarks/
  CONTRACT.md              this file
  fixtures/                generated once, shared by every implementation
    peaks/                 WAVs for peak reduction
    metadata/              10k mixed audio files
    discover/              100k files across 2k dirs
    db/                    created by ingest, read by browse
  bench-node/              TypeScript/Node reference implementation
  bench-rust/              Rust implementation
  results/
    node/<benchmark>.json  latest run per language+benchmark
    rust/<benchmark>.json
    history/               append-only copies
  ui/                      dotlight viewer (separate thread)
```

## CLI

Any implementation exposes one command:

```
<binary> <benchmark> --fixtures <dir> --out <file.json> [--runs N] [--warmup N]
```

`benchmark` is one of `discover | metadata | peaks | ingest | browse`.
Defaults: 1 warmup, 5 measured runs (3 for `ingest`).
Exit non-zero on parity failure. Write the result file even on failure, with `"error"` set.

## Result JSON

```json
{
  "benchmark": "peaks",
  "language": "rust",
  "implementation": "bench-rust 0.1.0",
  "runAt": "2026-11-29T12:00:00.000Z",
  "machine": { "os": "win32", "arch": "x64", "cpu": "AMD Ryzen 7 5700X", "runtime": "rustc 1.95.0" },
  "fixture": { "path": "benchmarks/fixtures/peaks", "files": 3, "bytes": 62345678 },
  "warmup": 1,
  "runs": [ { "ms": 812.4, "cpuMs": 790.1, "rssMiB": 61 } ],
  "medianMs": 812.4,
  "p95Ms": 830.0,
  "outputHash": "sha256:…",
  "checksum": "files=3,peakSum=123.456",
  "notes": ["…"],
  "error": null
}
```

Timing is wall clock. `cpuMs` = user + system. `rssMiB` = peak resident.
`outputHash` must match across languages for every benchmark before timings are compared.
Keep the exact field names; the UI reads them.

## Benchmarks

### 1. `discover`
Walk `fixtures/discover/`, filter by audio extensions
(`wav, mp3, flac, aiff, aif, ogg, opus, m4a, aac, mp4`), sort relative paths.
Output: `fileCount`, `audioCount`, `totalBytes`,
`outputHash` = sha256 of `"\n".join(sortedRelativePaths)`.
Do not `stat` each file; directory entries carry type and size where possible.
Report the tree's file count as `checksum`.

### 2. `metadata`
For every file in `fixtures/metadata/`, read at most the first 32 KiB and extract
`{ durationMs, sampleRate, channels, bitDepth, codec }`.
No full-file parse, no cover art.
`outputHash` = sha256 of the JSON array of those tuples, in path order.
`checksum` = `files=<n>,failed=<n>`.
1% of files are truncated/corrupt; both languages must fail them the same way
(duration null) and never throw.

### 3. `peaks`
For each WAV in `fixtures/peaks/`, reduce to exactly 512 normalized peaks using
the same algorithm as `src/lib/waveform-generator.ts` (mean absolute amplitude per
bin, per channel, then normalize by the max; fall back to 0.001 max).
`outputHash` = sha256 of the concatenated little-endian float32 peaks.
`checksum` = `files=<n>,peakSum=<sum with 3 decimals>`.
Exact parity is required. Do not reorder the summation.

### 4. `ingest`
Create a fresh SQLite DB at `fixtures/db/library.sqlite` (delete if present).
Schema is fixed:

```sql
CREATE TABLE files (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  directory TEXT NOT NULL,
  library_root TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime_ms INTEGER NOT NULL,
  duration REAL,
  sample_rate INTEGER,
  channels INTEGER,
  bit_depth INTEGER,
  codec TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER,
  last_scanned_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_files_active_filename_id ON files(filename, id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_duration ON files(duration, filename, id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_root_directory ON files(library_root, directory) WHERE removed_at IS NULL;
CREATE VIRTUAL TABLE files_fts USING fts5(filename, content='files', content_rowid='id', tokenize='trigram');
```

Insert 100,000 generated rows in batches of 500 inside one transaction per batch,
then touch 10,000 unchanged rows with a timestamp-only UPDATE, then `ANALYZE`.
Finally, if `sqlite_stat4` exists, `DELETE FROM sqlite_stat4` so the database
carries only `sqlite_stat1`. STAT4 is a compile-time SQLite feature (rusqlite
bundled has it, `node:sqlite` does not); leaving its histograms in the file makes
the planner behaviour depend on who built the DB instead of on the language.
Report per-phase medians as separate fields in `notes` (format
`phase:<name>=<ms>`), `checksum` = `rows=100000`.
Put `dbBytes=<size>` and `sqlite=<version>` in `notes` instead: page layout and
free-page count differ between SQLite versions (3.50/3.51 leave none, 3.54
leaves ~130 after the FTS5 rebuild), so file size is not a comparable metric.
Use the same generated row data in every language: `filename` = `sfx_<i>.wav`,
`path` = `root/<i%2000>/sfx_<i>.wav`, `duration` = `(i*37)%600/10`, etc.
Pin the exact generator in code and copy it, do not improvise.

### 5. `browse`
Open `fixtures/db/library.sqlite` read-only (run `ingest` first).
Run each query 100 times, record p50/p95, and hash the returned ids of one run:

1. `SELECT id FROM files WHERE removed_at IS NULL ORDER BY filename, id LIMIT 100 OFFSET 0`
2. same, `OFFSET 50000`
3. `... ORDER BY duration, filename, id LIMIT 100`
4. `... WHERE directory = ? ORDER BY filename, id LIMIT 100`
5. `... WHERE id IN (SELECT rowid FROM files_fts WHERE files_fts MATCH ?) LIMIT 100`
6. `... FROM files INDEXED BY idx_files_active_filename_id WHERE favorite = 1 AND duration BETWEEN 1 AND 60 AND directory LIKE ? ORDER BY filename, id LIMIT 100`

`outputHash` = sha256 of all six id lists concatenated in order.
Queries must be the same SQL string in every language; no ORM query builder.

## Fixtures

One generator produces all fixtures; every implementation consumes the same files.
Generation is deterministic:

- `peaks/long-5m-stereo16.wav`: 48 kHz, stereo, int16, 300 s,
  left `int16(12000*sin(2π*440*n/48000) + 8000*sin(2π*1234*n/48000))`,
  right same with `+π/3` phase. `short-1m-stereo24.wav`: 24-bit, 60 s.
  `mono-1m-16.wav`: mono, 16-bit, 60 s. Canonical 44-byte headers.
- `metadata/`: 10,000 files, at least 100 each of WAV 16/24, MP3, FLAC, AIFF, M4A,
  created with the repo's `ffmpeg-static` from a 0.2 s sine; 1% truncated copies.
- `discover/`: 100,000 files, 2,000 dirs, depth 8, 60% audio extensions, zero-byte
  content. Allow `--small` (10k) for development; results label the fixture size.

Fixtures may take minutes and a few hundred MB. Generate once, then reuse.

## Concurrency

`ingest` owns `fixtures/db/library.sqlite` and must run exclusively: it deletes and
recreates the file. `browse` only reads. Never run two `ingest` runs, or an
`ingest` beside a `browse`, on the same machine. If a database already exists and
you did not create it, browse it instead of rebuilding.

Also do not run timed benchmarks in parallel with another language's run. Wall
clock on a contended box is not a comparison. Label any contended run
`"preliminary"` in `notes`.

## Planner parity

q6 is the one query whose plan differed between builds: with STAT4 histograms
present, SQLite scans `idx_files_active_filename_id` and stops after 100 matches
(~0.25 ms); with only `sqlite_stat1` it picks the duration index plus a temporary
B-tree (~6–9 ms). Same ids, same hash, 30× different timing.

Both fixes are mandatory:

- `ingest` removes `sqlite_stat4` after `ANALYZE` (above), so every reader sees
  the same statistics.
- q6 names its index with `INDEXED BY idx_files_active_filename_id`, so the plan
  is pinned rather than inferred.

Adding an index that makes q6 faster than the contract schema is a parity
failure, not an optimization. If a q6 number looks implausible, show
`EXPLAIN QUERY PLAN` and the schema before reporting it.
