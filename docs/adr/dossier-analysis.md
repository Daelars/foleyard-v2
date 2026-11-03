# Dossier analysis contracts

The Dossier pane needs measured levels, saved regions and a blind A/B
control. This ADR fixes the backing contracts so the pane UI is a
presentation layer over real data rather than prototype fixtures.

## Measured levels

Peak, true peak and integrated loudness are derived locally from the
decoded audio. `src/lib/audio-analysis/loudness.ts` runs one streaming
FFmpeg process: `aformat` resamples to stereo 48 kHz (the same convention
the decoded-audio path used), `astats` reports sample peak and the
decoded sample count, and `ebur128=peak=true` applies the
ITU-R BS.1770-4 K-weighting, 400 ms gating blocks on a 100 ms hop, the
-70 LUFS absolute gate, the -10 LU relative gate and its 4x oversampled
true-peak estimate. The analyzer version is stored with every row so an
algorithm change invalidates old measurements instead of silently mixing
definitions.

Revision (2026-11): measurement used to be a hand-written TypeScript DSP
pass over the whole decoded file. A 60-minute MP3 cost about 70 s of the
server process's CPU (103 s wall on the machine that first measured it),
peaked near 4 GB of RSS, and stalled every other request while the
synchronous measure ran. FFmpeg's `ebur128` already implements the same
standard natively and streams, so the server process now only parses the
summary: the same file costs about 30 s of child-process CPU and 37 MB. Parity was measured on 160 varied Library
files before the switch: integrated loudness within 0.05 LU (the printed
summary has one decimal), sample peak identical, decoded duration
identical, and true peak within 0.2 dB on 159 of 160 files (worst case
0.28 dB). True peak is now FFmpeg's interpolator rather than the retired
16-tap cubic kernel; both are estimates. Files shorter than one gating
block are padded to a block and the dilution is added back from the
decoded sample count, which reproduces the previous "measure the
one-shot over its own duration" convention.

The measurement lives in `file_analysis`, keyed by `file_id` and carrying
the source size and modification time it was measured from. A scan that
changes either value makes the row stale; the next read remeasures.
Deleting the file row cascades the cache away. Values are nullable on
purpose: digital silence has no finite peak or integrated loudness, and
`null` says exactly that.

The app has no general background-job contract. The v2 job manager is
owned by the extension host and is not a place to park core work, so the
analysis service uses the waveform-cache pattern instead: an in-process
task map with two decode slots and a short failure cooldown. `GET
/api/analysis` answers `202 pending` and starts the task; the renderer
polls. `POST /api/analysis` is the explicit command path and can force a
fresh measurement.

Multichannel files are decoded to stereo before measurement. That is an
audition approximation, not a surround loudness meter. Files shorter than
one 400 ms block keep their own level instead of being diluted by a
padded block; this deliberately differs from padding with silence. True
peak is an estimate, not a certified BS.1770 true-peak meter.

## Regions

A region is a labelled in/out range owned by one Audio file. It lives in
`file_regions` with `start_seconds`, `end_seconds` and a label, and is
removed with the file. Ranges are validated twice: the API rejects
non-numeric, negative or inverted ranges with 400, and SQLite CHECK
constraints keep direct repository callers honest. `GET/POST/PATCH/DELETE
/api/regions` are the CRUD surface. `useFileRegions(fileId)` is the
renderer contract.

Cross-hook sync uses a renderer-local `file-regions:changed` event,
mirroring the existing shelf event. Only the hook emits it, after a
successful mutation, and it carries the file id plus the emitting hook's
id so a hook does not refetch its own write. There is no server event bus
and no cross-process propagation.

## Blind compare

Blind A/B is renderer-only and is deliberately not persisted: the real
app has no comparison-history store, and inventing one would outrun the
product. `useBlindCompare(a, b)` randomizes X/Y once per pair,
re-randomizes only on `reset()`, and reveals filenames after the pick.
Each slot's gain comes from the measured integrated LUFS against a shared
target (-16 LUFS by default), capped by true-peak headroom (-1 dBTP) and
a ±12 dB limit. Unmeasured or silent files stay at unity and report
`matched: false`. Gains are derived on every render, so a measurement
arriving late updates the gain without swapping the blind slots.

## Consequences

- `/api/analysis` and `/api/regions` join the internal HTTP surface; there
  is still no public API or SDK.
- Schema version moves to 3. The migration is additive and idempotent;
  existing rows are untouched.
- The pane can render `null` levels honestly and offer an "analyze"
  command; it must not invent numbers for pending or failed measurements.
- A measurement costs tens of seconds of child-process CPU on long files
  (about 30 s for 60 minutes of MP3) but no server memory and no
  event-loop time; it always runs in the background queue, never on the
  request path.
