# duration-fallback

Benchmark for extracting duration, sample rate and channel count from audio
files whose 32 KiB header contains no duration, and which therefore fall back
to a full-file parse today.

```sh
npx tsx benchmarks/v2/duration-fallback/run.ts --runs 5
```

Common flags: `--runs N` (default 5), `--warmup N` (default 1), `--out <dir>`
(default `benchmarks/results`). Results are written as
`benchmarks/results/<arm>/duration-fallback.json`.

## Arms

| Arm | What it does |
|---|---|
| `baseline` | `extractMetadata(file, { fullParse: true })` from `@/lib/metadata`, which escalates to music-metadata `parseFile` over the whole file |
| `optimized-scan` | Pure Node extension dispatch: ADTS frame counting, MP4 `moov`/`mdhd` box scan, MPEG frame counting |
| `ffprobe` | Spawns `ffprobe` when it is on `PATH`; otherwise writes an unavailable result |

`optimized-scan` never decodes audio. Raw AAC and MP3 scan frame headers in a
single read; M4A walks top-level boxes by size and reads only `moov`, so `mdat`
is skipped even when `moov` is at the end of the file. Both frame scanners
mirror music-metadata's MPEG sync threshold: when 163 bytes or fewer remain, a
trailing frame is not counted, so the 30 s AAC fixture drops its tiny trailing
frame exactly as production does.

The `ffprobe` arm is marked unavailable when no `ffprobe` binary exists on
`PATH` (`ffmpeg-static` ships `ffmpeg` only). It is not marked unavailable just
because its numbers disagree with the baseline.

## Fixtures

Generated on first run under `benchmarks/v2/fixtures/duration-fallback/`
(gitignored) and reused afterwards. Six files total:

- `long-5m.aac`, `long-5m.m4a`, `long-5m-noxing.mp3`
- `short-30s.aac`, `short-30s.m4a`, `short-30s-noxing.mp3`

A deterministic 300 s and 30 s PCM16 mono/48 kHz WAV is written with the shared
`writePcm16Wav` helper, encoded with the shared `runFfmpeg` helper, and removed
afterwards. The generator is seeded and skips encoding for files that already
exist; delete the directory to force regeneration.

Encoding:

- AAC: `-c:a aac -f adts` (raw ADTS).
- M4A: `-c:a aac`, deliberately without `+faststart`. The generator verifies
  `moov` starts after 80% of the file and records the exact offset/percentage.
- MP3: `-c:a libmp3lame -q:a 2 -write_xing 0` (VBR, no Xing/Info header).

The MP3 fixture uses quality VBR on purpose. A CBR no-Xing MP3 makes
music-metadata estimate duration from the 32 KiB header buffer (a bogus ~4.08 s
for the 5 minute file), so production does **not** escalate to the full parse
this benchmark is about. VBR without Xing has no duration in the header, so it
takes the same full-parse path as the AAC and M4A fixtures.

## Output contract

Every arm hashes the same tuple, sorted by filename:

```json
[{ "filename": "...", "durationMs": 300021.3, "sampleRate": 48000, "channels": 1 }]
```

`durationMs` is rounded to one decimal. `checksum` is
`files=N,totalDurationMs=...`. `parity` comes from `compareToBaseline`; an
optimized arm whose duration differs by more than 1 ms is forced to `fail`.
Accuracy deltas per file are recorded in `notes`.

## Why `mdhd`, not `mvhd`

The task calls for the MP4 movie header, but music-metadata reports the audio
track's media header (`mdhd`). `mvhd` in the fixtures uses a 1 ms timescale
(`300000`), while `mdhd` uses 48 kHz (`14401024`), so `mvhd` alone is 21.3 ms
short on the 5 minute file. `optimized-scan` therefore prefers the audio
track's `mdhd` and keeps `mvhd` only as a fallback. This is required for parity.

## Expected result

`optimized-scan` matches the baseline tuple exactly (all duration deltas
0.0 ms) while avoiding the full parse. `ffprobe` answers faster than baseline
but is not expected to match: its ADTS duration is priming-aware (about 3 s
shorter), its VBR MP3 duration is a file-size estimate, and its M4A duration is
`mvhd`-based. Those deltas are listed in the result notes, and parity is left
as `fail` rather than hidden.
