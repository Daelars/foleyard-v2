# Dossier analysis contracts

The Dossier pane needs measured levels, saved regions and a blind A/B
control. This ADR fixes the backing contracts so the pane UI is a
presentation layer over real data rather than prototype fixtures.

## Measured levels

Peak, true peak and integrated loudness are derived locally from the
decoded audio. `src/lib/audio-analysis/decode.ts` asks FFmpeg for stereo
48 kHz float PCM; `src/lib/audio-analysis/loudness.ts` applies the
ITU-R BS.1770-4 K-weighting biquads, 400 ms gating blocks on a 100 ms hop,
the -70 LUFS absolute gate and the -10 LU relative gate. Sample peak is
the raw maximum; true peak is a 4x windowed-sinc oversampled estimate.
The analyzer version is stored with every row so an algorithm change
invalidates old measurements instead of silently mixing definitions.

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
one 400 ms block are measured over their actual duration so a one-shot
keeps its level; this deliberately differs from padding with silence.
True peak is an estimate, not a certified BS.1770 true-peak meter.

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
- A measurement can be tens of seconds of CPU on long files; it always
  runs in the background queue, never on the request path.
