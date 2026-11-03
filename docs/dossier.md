# Dossier analysis

> Feature status: shipped
> Contract: internal
> Owner: `src/lib/audio-analysis/` + `src/app/library/use-file-*.ts`
> Applies to: docs manifest ID (`dossier`); development checkout when unbuilt

## What it does

Supplies the data behind a file Dossier: measured sample peak, true peak
and EBU R128 integrated loudness, named waveform regions saved per
Audio file, and a loudness-matched blind A/B comparison of two files.
The pane UI is a separate surface; these are the backend routes, types
and renderer hooks it consumes.

## Responsibilities and boundaries

- Measurements are derived locally from decoded audio. Nothing is read
  from embedded tags, no provider is contacted, and the audio file is
  never modified.
- The measurement cache is a derivative, not a source of truth. A file
  whose size or modification time changes is remeasured; bumping the
  analyzer version invalidates every row.
- Regions belong to one indexed Audio file and are removed with it.
- Blind A/B is session-only. Nothing is persisted; there is no
  comparison-history store.
- Multichannel audio is measured after stereo downmix/upmix. True peak is
  FFmpeg's 4x oversampled estimate, not a certified broadcast meter.
- The measurement runs in a child FFmpeg process and streams: it never
  holds the decoded file in the server's memory, and the server's event
  loop stays free while a long file is measured.

## Runtime behavior

### Measurement

`GET /api/analysis?id=<fileId>` resolves the file through the Library
roots and returns one of:

- `200 { status: "ready", analysis: FileAnalysis }`
- `202 { status: "pending", analysis: null }` — one background decode
  was started; poll again.
- `200 { status: "failed", analysis: null, error }` — decode or measure
  failed; the failure is not cached as a measurement.

`POST /api/analysis` with `{ fileId, force? }` is the command path. It
starts a task even when a cached row exists and answers with the same
envelope. The background queue runs one streaming FFmpeg measurement,
re-checks the source identity before persisting, and writes
`file_analysis`. At most two measurements run at once.

`FileAnalysis` carries `samplePeakDb`, `truePeakDb`, `integratedLufs`,
`durationSeconds`, `analyzedAt` and `analyzerVersion`. Level fields are
`null` for digital silence. `durationSeconds` is the decoded duration.

Loudness follows ITU-R BS.1770-4: K-weighting, 400 ms blocks on a 100 ms
hop, a -70 LUFS absolute gate and a -10 LU relative gate. A 1 kHz sine at
-20 dBFS peak reads about -20 LUFS. FFmpeg's `ebur128` filter performs
the measurement natively over the decoded samples, so a 60-minute file
costs about 30 s of that child process's CPU and 37 MB of memory while
the server's own heap and event loop are untouched (the measurement used
to be a TypeScript pass in the server process costing about 70 s of its
CPU and up to 4 GB of RSS, blocking other requests while it ran).

Because it supplies the peaks, samples are read as stereo at 48 kHz
before measuring, exactly as the decoded-audio path did: mono sources
are up-mixed with FFmpeg's -3 dB pan law. The sample count comes from
`astats`, which also reports sample peak; `ebur128` reports true peak,
integrated loudness and loudness range.

Files shorter than 400 ms are still measured over their actual duration
instead of being diluted by a padded block: the filter chain pads to one
gating block and the dilution factor is added back from the decoded
sample count. A file that short whose corrected level falls below the
-70 LUFS absolute gate reports no loudness, the same answer a silent file
gives.

### Regions

`GET /api/regions?fileId=<id>` returns `{ regions }` in start-time order.
`POST` takes `{ fileId, label?, startSeconds, endSeconds }` and returns
`{ region }`; `PATCH` takes `{ id, label?, startSeconds?, endSeconds? }`;
`DELETE` takes `{ id }`. Labels default to `Region` and are capped at 120
characters. Ranges must be finite, non-negative and strictly increasing;
invalid input is 400, an unknown region or file is 404.

### Blind A/B

`useBlindCompare(a, b)` randomizes which file lands in slot X or Y,
computes a gain for each slot from its integrated LUFS against a shared
target (-16 LUFS), caps the gain by true-peak headroom (-1 dBTP) and a
±12 dB limit, and reveals the answer after a pick. `reset()` re-randomizes
and clears the reveal. Unmeasured or silent files stay at unity gain and
report `matched: false`.

## Hooks

```ts
const analysis = useFileAnalysis(fileId);
// { status: "idle" | "loading" | "pending" | "ready" | "failed",
//   analysis: FileAnalysis | null, error: string | null,
//   refresh(): void, analyze(): void }

const regions = useFileRegions(fileId);
// { regions: FileRegion[], loading: boolean, error: string | null,
//   refresh(): void,
//   createRegion(input: FileRegionInput): Promise<FileRegion>,
//   updateRegion(id, patch: FileRegionPatch): Promise<FileRegion>,
//   deleteRegion(id): Promise<void> }

const blind = useBlindCompare(
  { fileId, filename, analysis },
  { fileId: otherId, filename: otherName, analysis: otherAnalysis },
);
// { phase: "unavailable" | "ready" | "revealed",
//   available: boolean, revealed: boolean,
//   x: BlindCompareSlot | null, y: BlindCompareSlot | null,
//   pickResult: BlindComparePick | null,
//   pick(slot: "x" | "y"): void, reset(): void }
```

`BlindCompareSlot` carries `slot`, `fileId`, `filename`, `analysis`,
`gainDb`, `matched` and `limited`. The pane must not render `filename`
before `phase === "revealed"`; that is the blind part.

`useFileRegions` also emits the renderer-local `file-regions:changed`
event after a successful mutation, so another mounted hook for the same
file refetches. `useFileAnalysis.analyze()` and the `file:analyze`
command emit `file-analysis:changed` for the same reason. Both events
carry `{ fileId, sourceId? }` and are not cross-process.

## Contracts

- Domain types: `FileAnalysis`, `FileAnalysisState`, `FileRegion`,
  `FileRegionInput`, `FileRegionPatch` in `@yard-core`.
- HTTP: `GET/POST /api/analysis`, `GET/POST/PATCH/DELETE /api/regions`.
- Renderer: `useFileAnalysis`, `useFileRegions`, `useBlindCompare`.
- Command: built-in palette id `file:analyze` requests a fresh
  measurement for the current file.
- Event: `file-regions:changed` and `file-analysis:changed`
  (renderer-local, internal).

## Failure behavior and limitations

- A decode failure surfaces as `failed` with the FFmpeg reason; polling
  stops. A repeated read retries after a 30 s cooldown.
- Missing records, removed files and paths outside Library roots are 404.
- The first read of an unmeasured file is always `pending`; there is no
  synchronous measurement path.
- Long files need tens of seconds of FFmpeg CPU, but the measurement
  streams: no decoded copy lands in the server's heap. The queue bounds
  concurrency, not memory per file.
- Region ranges are not clamped to the indexed duration; duration may be
  rounded or unknown, so the pane should clamp its own selection.
- Blind A/B gains are audition gains, not render settings, and are not
  written back to the file or the player.

## Source map (real file paths)

- `src/lib/audio-analysis/loudness.ts` — streaming FFmpeg EBU R128
  measurement and summary parsing
- `src/lib/audio-analysis/ffmpeg.ts` — shipped FFmpeg path (asar unpacking)
- `src/lib/audio-analysis/decode.ts`, `pcm-stream.ts` — FFmpeg float decode
  and its streaming sample store
- `src/lib/audio-analysis/file-analysis.ts` — lazy queue and cache policy
- `src/lib/database/analysis-repository.ts`, `region-repository.ts` — SQLite
- `src/lib/schema.ts`, `src/lib/database/migrations.ts` — tables, version 3
- `src/app/api/analysis/route.ts`, `src/app/api/regions/route.ts` — HTTP
- `src/lib/dossier/client.ts`, `blind-compare.ts`, `regions.ts` — renderer helpers
- `src/lib/region-events.ts` — renderer-local regions event
- `src/lib/dossier/analysis-events.ts` — renderer-local analysis event
- `src/app/library/use-file-analysis.ts`, `use-file-regions.ts`,
  `use-blind-compare.ts` — hooks
- `packages/yard-core/src/domain/analysis.ts` — shared domain types
- `docs/adr/dossier-analysis.md` — decision record

## Examples

Measure a file and read it back:

```bash
curl -s '/api/analysis?id=<fileId>'          # 202 pending, then 200 ready
curl -s '/api/analysis?id=<fileId>'
```

Create a region:

```bash
curl -X POST /api/regions \
  -H 'Content-Type: application/json' \
  -d '{"fileId":"<fileId>","label":"Attack","startSeconds":0.5,"endSeconds":1.2}'
```

## Related documentation

- `docs/events.md` — the renderer-local regions event
- `docs/playback.md` — waveform surfaces the regions are drawn on
- `docs/database.md` — schema version 3 and the new tables
- `docs/commands.md` — the `file:analyze` palette action
- `docs/architecture/application.md` — routes and hook slices
