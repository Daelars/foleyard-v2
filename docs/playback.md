# Playback and waveforms

> Feature status: shipped
> Contract: internal
> Owner: `src/components/AudioPlayer/*` + `src/app/api/audio/route.ts` + `src/lib/waveform-*.ts`
> Applies to: docs manifest ID (`playback`); development checkout when unbuilt

## What it does

Previews indexed audio in the library workspace: the `AudioPlayer`
composition streams file bytes with HTTP Range support and renders a
peak waveform generated locally with FFmpeg.

## Responsibilities and boundaries

- Local playback only. The server streams bytes of files already under
  Library roots; there is no streaming provider, external loading, or
  public SDK.
- Waveforms are locally computed derivatives, cached on disk
  (`.waveform-cache/`); they are not embedded tags and never modify audio.
- Domain terms: Audio file, Collection, favorites. "Playlist" is avoided.

## Runtime behavior

`AudioPlayer` composes `player.tsx` (the variant I route adapter) with
`use-audio-element.ts` (element lifecycle), `use-audio-playback.ts`
(play/pause/seek state and waveform data),
`use-transport-queue.ts` + `transport-queue.ts` (queue order),
`use-waveform-peaks.ts` (peak fetching via `src/lib/client-waveform.ts`)
and `use-volume-preferences.ts` (persisted volume and mute). The variant I
player renders that engine as the V8 pill-to-deck: a 56px pill that
expands into a deck. The deck keeps loop, collection, tag, favourite and
play on the bar; the collection chip names the sound's collection (or
`Add to` when it belongs to none) and the tag chip its first tag, each
opening a picker or checklist over the real collections and tags. Volume,
autoplay, playback speed and queue stepping live in one `…` layer. Loop
sets `HTMLAudioElement.loop` (an ended track
restarts instead of advancing the queue) and speed sets
`HTMLAudioElement.playbackRate`; both are session state in the player,
passed to the element through `use-audio-playback`'s options. Tag toggling
and collection filing call the app's existing tag and collection
callbacks.
`GET /api/audio?id=…` resolves the record via `getFileById`, confines the
path with `resolveExistingPathWithinRoots(file.path, getLibraryRoots())`,
serves `Range` bytes (`parseByteRange`, suffix ranges supported, 206
partial / 200 full) with the per-extension MIME map. It has no side
effect: the deck's `<audio>` element, Range seeks and the client waveform
decoder all read it, so recording there marked every waveform read as
previewed. `POST /api/audio?id=…` records the file as a recent Make Pack
candidate (`recordRecentMakePackFile` in
`src/lib/extensions-v2/recent-source-store.ts`) and the player sends it
from the element's `play` event, so only an explicit play counts.
`GET /api/waveform?id=…&peaks=N` (N in 32–512, default 180) resolves the
same way, calls `getWaveformPeaks` (`src/lib/waveform-cache.ts`), decodes
via `src/lib/waveform-decoder.ts`, generates with FFmpeg
(`src/lib/waveform-generator.ts`, `resizeWaveform` for the requested count).
On Windows x64, WAV peak reduction can use the native peaks sidecar behind
`FOLEYARD_NATIVE_PEAKS` (`0` default, `shadow`, or `1`); compressed formats
always stay on FFmpeg, and the Node WAV reader is the permanent fallback
(`docs/adr/native-peaks.md`).

The library table's row waveforms read this route through
`computeServerPeaks`; only the dossier and the deck decode audio in the
renderer via `computeAndCachePeaks`, and a deck file above 32 MB reads the
server peaks instead of streaming a prefix.

Waveform generation is admission-bounded: `withGenerationSlot` allows two
concurrent generations and hands a released slot straight to the longest
waiter, so queueing can never over-admit. A valid disk cache hit returns
before admission, so a cached row never waits behind an uncached long file.
`generateWaveform` produces 512 mean-absolute-amplitude peaks normalized to
the loudest one. Wave-compressed sources are decoded once by FFmpeg as
`f32le` at their native rate and channel count and reduced as they stream
(`decodeWaveform`): each pipe chunk is read through a `Float32Array` view
with at most three bytes carried across a boundary, and samples are summed
into at most 1024 blocks that coarsen by two as duration grows. Nothing
concatenates whole chunks and no file is buffered in memory. WAV files skip
FFmpeg: `generateWaveform` walks the RIFF chunks, then reads bounded 64 KiB
blocks of the `data` chunk and reduces 8/16/24/32-bit PCM and 32/64-bit
float through typed-array views (24-bit through three byte loads).

Format matrix (`SUPPORTED_AUDIO_EXTENSIONS` in
`packages/yard-core/src/services/library/scan-types.ts`:
`.mp3 .wav .ogg .flac .aiff .m4a .aac`):

| Extension | Indexed | Metadata parsed | Waveform (FFmpeg) | Playback (`/api/audio` MIME) |
| --- | :-: | :-: | :-: | --- |
| `.mp3` | yes | yes | yes | `audio/mpeg` |
| `.wav` | yes | yes | yes | `audio/wav` |
| `.ogg` | yes | yes | yes | `audio/ogg` |
| `.flac` | yes | yes | yes | `audio/flac` |
| `.aiff`/`.aif` | `.aiff` indexed; `.aif` served | yes | yes | `audio/aiff` |
| `.m4a` | yes | yes | yes | `audio/mp4` |
| `.aac` | yes | yes | yes | `audio/aac` |

Playback ultimately depends on the browser's `<audio>` codec support for
the served MIME, not just indexability. Indexing/metadata/waveform support
must not be read as a playback guarantee for every browser.

## Contracts

- Internal route contracts: `/api/audio?id=<fileId>` with optional
  `Range` header; `/api/waveform?id=<fileId>&peaks=<32–512>`.
- `ScanPhase`/extension matcher (`isSupportedAudioFile`,
  `createExtensionMatcher`) shared from `yard-core` scan-types.

## Failure behavior and limitations

- Missing record, `removedAt` set, or path outside roots: 404.
- Malformed Range on an empty/unknown size: served as full 200 or 400/416
  per `parseByteRange` outcome; unsatisfiable starts return null.
- Waveform failure logs server-side and returns 500
  (`Failed to generate waveform`); the player still streams audio.
- Peaks are cached on disk as one JSON per file path, keyed by
  size + modification time (`identity` prefix `2`); a changed or corrupt
  entry is regenerated. The renderer's in-memory peak cache is bounded to
  `PEAK_MEMORY_ENTRIES` (200) entries, so a long browsing session cannot
  retain peaks for the whole library. The on-disk cache has no eviction;
  it grows by one small JSON per previewed file.
- Waveforms deliberately decode at the file's native rate and channel
  count. Downsampling to 22.05/11.025/8 kHz or downmixing to mono changes
  real peaks: measured against the native decode on 30 library files, the
  worst per-peak difference was 0.30 even at 44.1 kHz, 0.39 for mono, and
  0.78 at 11.025 kHz, against a 0.02 tolerance. Transient-heavy SFX are
  the worst case. A cheaper reduction must keep the native rate.
- `/api/audio` only records a recent Make Pack entry for an explicit
  `POST` from a play action; plain streaming GETs cannot opt in, so a fresh
  session shows no "Recently previewed" entries until something plays.
- Unsupported, corrupt or truncated WAV input returns the neutral waveform
  (512 zeros, `supported: false`) rather than inventing peaks.
- A native peaks transport failure (spawn, timeout, crash, malformed
  response) falls back to the Node reader for that request and disables
  native peaks for the rest of the process.
- No gain, normalisation or output-device selection: gain would need
  WebAudio routing and device choice `HTMLMediaElement.setSinkId` plus
  desktop support. Neither is implemented, so the player omits both rather
  than showing a control with no effect.

## Source map (real file paths)

- `src/app/(v8-redesign)/components/player.tsx`, `player.css` — V8 deck adapter
- `src/components/AudioPlayer/use-audio-element.ts`,
  `use-audio-playback.ts`, `use-transport-queue.ts`, `transport-queue.ts`,
  `use-waveform-peaks.ts`, `use-volume-preferences.ts`, `types.ts`
- `src/components/variant-i/components/player.tsx` — `Scrubber` and the
  transport panel primitives the deck uses
- `src/app/api/audio/route.ts` — Range streaming + explicit preview record
  (`POST`)
- `src/app/api/waveform/route.ts` — waveform endpoint
- `src/lib/waveform-cache.ts`, `src/lib/waveform-generator.ts`,
  `src/lib/waveform-decoder.ts`, `src/lib/client-waveform.ts` — cache, FFmpeg
  generation, decoding, client fetch
- `src/lib/native/native-peaks.ts`, `src/lib/native/native-peaks-contract.ts`
  — native WAV peaks worker, flag and fallback
- `native/foleyard-peaks`, `scripts/native-peaks/build.cjs` — Rust worker crate
  and staging script
- `src/lib/waveform-generator.test.ts`, `src/lib/waveform-decoder.test.ts` —
  per-format peak parity and chunk-boundary tests
- `packages/yard-core/src/services/library/scan-types.ts` — `SUPPORTED_AUDIO_EXTENSIONS`
- `src/lib/extensions-v2/recent-source-store.ts` — recent side effect store

## Examples

No runnable example covers playback; peaks can be inspected via
`GET /api/waveform?id=<id>` in a development checkout.

## Related documentation

- `docs/library.md` — file identity and roots gating every stream
- `docs/filesystem.md` — readable-path resolution used by both routes
- `docs/collections.md` — Collection menu and favorites in the player
- `docs/dossier.md` — measured levels and saved regions over the waveform
- `docs/search.md` — finding files to preview
