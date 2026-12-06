# Metadata

> Feature status: shipped
> Contract: internal
> Owner: `src/lib/metadata.ts`
> Applies to: docs manifest ID (`metadata`); development checkout when unbuilt

## What it does

Extracts technical audio metadata at scan time (and on demand) from local
files, and exposes organization metadata (Collections, tags, favorites)
managed from the Settings Metadata tab. WAV and MP3 headers are read by a
small first-party probe; every other format (and anything the probe does not
fully understand) still goes through `music-metadata`. There is no
embedded-tag writing API.

## Responsibilities and boundaries

- Extracted technical fields vs. user organization are separate systems:
  technical fields are read-only derivatives of file bytes; Collections
  and tags are user data stored in SQLite.
- `music-metadata` is a local parsing dependency, not an external
  provider or network service. Nothing is fetched remotely. The header
  probe reads local bytes with `node:fs` only.
- The Settings Metadata tab and the Organize view manage Collections and
  tags; neither edits embedded file tags.

## Runtime behavior

`src/lib/metadata.ts` asks `probeAudioFile` (in `metadata-probe.ts`) first
for `.wav` and `.mp3` files, then falls back to `music-metadata`.

- The probe is synchronous and dependency-free: one 64 KiB window on a
  reused buffer, `openSync`/`readSync`/`fstatSync`/`closeSync`, no tag
  decoding and no `CombinedTagMapper`. It returns `null` unless every stored
  field is understood, so the caller keeps the old parsing rules for the
  rest. It is safe to move into a `worker_threads` worker later: module
  state is a constant table and one scratch buffer.
- **WAV** (`RIFF`/`RF64`): chunk walk in any order, odd-length padding,
  `bext`/`JUNK`/`LIST`/`iXML`/`fact` before `fmt `, `WAVE_FORMAT_EXTENSIBLE`
  (sub-format resolved; uncompressed sub-formats only) and `ds64` sizes for
  RF64. Duration is `dataBytes / (blockAlign · sampleRate)`; a data length
  that runs past the file, or the `0xFFFFFFFF` placeholder some editors write
  into a plain RIFF file, is clamped to the bytes that exist, as it is in
  `music-metadata`. A `fact` chunk wins over the data length, as it does in
  `music-metadata`. Codec strings match
  `music-metadata` exactly, including `non-PCM (65534)` for
  `WAVE_FORMAT_EXTENSIBLE`, which it does not map.
- **MP3**: consecutive ID3v2 tags are skipped, the first MPEG-1/2/2.5
  Layer I–III frame is found and validated by checking that the next frame
  header sits where the frame length says. A `Xing`/`Info` frame count (with
  its byte count, as `music-metadata` requires) gives the duration; a VBRI
  frame count is used when present. Otherwise the first four frames decide
  CBR: `round(audioBytes / frameLength) · samplesPerFrame / sampleRate`, the
  same rule `music-metadata` applies, with ID3v1, APEv2 and Lyrics3 tails
  subtracted from `audioBytes`.
- `m4a`, `flac`, `ogg`, `aiff`, `.aac` (ADTS), compressed WAV codecs and VBR
  MP3 without a frame count use the `music-metadata` fallback. The fallback
  is the version-2 two-stage pass: `mm.parseFile` with `duration: false`
  (which seeks over chunk payloads instead of reading them), then
  `duration: true` only when the header leaves required fields out. Both
  passes hand music-metadata the real file length; durations that it derives
  from a file size (a WAV data chunk, a CBR MP3) are only correct when it
  knows that length, so a truncated read reports `windowBytes / byteRate`
  instead (a 4.6 MB 96 kHz/24-bit WAV reads as 0.0568 s).
- `AudioMetadata` records `filename, format, codec, duration, sampleRate,
  bitDepth, channels, fileSize`. `duration` is `null` rather than
  `Infinity`/`NaN` when a header cannot supply a usable number.
- A file whose bytes do not match its extension keeps the extension's
  parser: an ID3/MP3 payload named `.wav` is not reported as an MP3.

`METADATA_EXTRACTION_VERSION` names the extraction rules. The version that
last wrote the index is stored in the `metadata_extraction_version` setting,
and the first scan after a bump re-reads every file once (see
`docs/scanning.md`), which is how an extractor fix repairs rows that were
already indexed with old values. Version 3 is the probe; parity with version
2 over the full test library (15,877 files) found two stored values that
change, both files `music-metadata` mis-parses and the probe reads correctly
(see the comment on the constant).

The scan metadata-queue (concurrency 16, write batches of 250) persists
results through the file repository writes. Extraction itself runs in the
scan's worker-thread pool (`src/lib/scanner/metadata-pool.ts`, worker entry
`src/lib/metadata-worker.ts`): each worker calls this module, so the values
are identical to an in-process call. Workers start on the first scan, stop
after 30 s idle, and restart after a crash; `FOLEYARD_METADATA_WORKERS`
sets the count and `0` disables the pool. This changes where extraction
runs, not what it produces, so `METADATA_EXTRACTION_VERSION` is unaffected.

## Contracts

- Internal `AudioMetadata` interface in `src/lib/metadata.ts`; index
  record shape `ScanFileRecord` in
  `packages/yard-core/src/services/library/scan-types.ts`.
- No public or stable contract for tag writing: no endpoint or service
  writes embedded tags.

## Failure behavior and limitations

- Unparseable or partially-tagged files yield `null` fields rather than
  errors; the scan counts the file as processed with nulls, or as
  `failed` when extraction throws — the run continues.
- Worker failures degrade rather than abort: a crashed worker's in-flight
  files count as extraction errors and the pool replaces it; if a worker
  cannot be started at all (for example a build that is missing the worker
  chunk), the pool logs one warning and the scan extracts in-process, with
  the same values.
- A duration the parser cannot derive stays `null` (shown as unknown)
  instead of being estimated from a partial read.
- Block-based compressed WAV variants without a `fact` chunk (the library
  has one IMS ADPCM file) still get a duration from
  `dataSize / blockAlign`, which counts blocks as samples and reads far
  too short. The probe does not handle compressed WAV codecs, so this
  remains music-metadata's result; only uncompressed and frame-counted
  formats are exact.
- An MP3 whose duration cannot be read from a frame count and whose first
  four frames differ in bitrate is walked frame by frame by
  `extractDurationFast` (`metadata-duration.ts`), which counts the MPEG
  frames the probe declines to measure; on a fixture set its result equals
  both the probe (Xing/CBR) and `music-metadata`'s full parse (VBR). An
  ADTS/AAC stream in a `.mp3` also stays on the fallback.
- Distinct recordings can inherit tags incorrectly (finding B02,
  expected-to-fail, #136). A late tag failure can erase a newer edit
  (finding B04, expected-to-fail, #140).
- There is no embedded-tag writing API by design; tag edits live in the
  database only and do not modify file bytes.

## Source map (real file paths)

- `src/lib/metadata.ts` — probe-first extraction, music-metadata fallback,
  `AudioMetadata`, `METADATA_EXTRACTION_VERSION`
- `src/lib/metadata-duration.ts` — pure-Node MPEG frame-count duration for the
  `.mp3` files the probe cannot measure (parity-checked against the probe)
- `src/lib/metadata-probe.ts` — synchronous RIFF/RF64 and MPEG header probe
- `src/lib/metadata-worker.ts` — worker-thread entry for scan extraction
- `src/lib/scanner/metadata-pool.ts` — worker pool, lifecycle, fallback
- `src/lib/__fixtures__/audio-fixtures.ts` — ffmpeg-generated and hand-built
  test files for the probe
- `src/lib/scanner/metadata-queue.ts` — queued extraction during scans
- `src/lib/scanner/types.ts` — `MetadataSeam` contract
- `src/lib/database/files/writes.ts` — metadata persistence
- `src/lib/database/tag-repository.ts` — tag storage
- `src/lib/database/collection-repository.ts` — Collection storage
- `src/app/(v8-redesign)/components/settings/*` — Settings tabs incl. Metadata management UI

## Examples

No runnable example covers metadata extraction; `core/query-library`
reads post-extraction state against the checkout.

## Related documentation

- `docs/scanning.md` — metadata-queue phase
- `docs/collections.md` — tags, Collections, favorites, Sound Shelf
- `docs/library.md` — file identity and index writes
- `docs/development.md` — expected-failures ledger (B02, B04)
