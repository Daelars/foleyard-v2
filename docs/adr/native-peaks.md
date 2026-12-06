# Native peaks sidecar

## Decision

WAV peak reduction runs in a Rust sidecar process (`foleyard-peaks`) for
Windows x64 when `FOLEYARD_NATIVE_PEAKS` enables it. Compressed formats keep
the existing FFmpeg path in Node. The Node WAV reader in
`src/lib/waveform-generator.ts` remains a permanent fallback. The sidecar
computes the same 512-bin peak vector production already returns; cache
identity, the before/after `stat` check and HTTP behavior stay in Node.

The flag is read once per process:

| Value | Behavior |
| --- | --- |
| unset / `0` | Node WAV reader only (default) |
| `shadow` | Run native and Node for the same file, log any mismatch, return the Node result |
| `1` / `on` / `true` | Native WAV peaks with fail-closed Node fallback |

`FOLEYARD_NATIVE_PEAKS_PATH` overrides binary resolution for development and
QA. Resolution otherwise uses the packaged `resources/native` directory, then
the development staging directory.

## Transport and protocol

The peaks worker reuses the sidecar transport in `src/lib/native/sidecar.ts`:
binary resolution, async spawn, line streaming, bounded stderr and exit
tracking. One long-lived process serves requests for the life of the process;
it is not respawned per file.

- Startup: one JSON header line with `kind`, `protocol` (1), `program`,
  `version` and `buildId`.
- Request: `{"id":<integer>,"method":"peaks","path":"<absolute path>"}`.
- Response: `{"id":<id>,"ok":true,"supported":true|false,"peaks":[...512]}`
  or `{"id":<id>,"ok":false,"error":"..."}`.

Every request gets exactly one response with its id, so two concurrent
generation slots can share the worker. Malformed requests are rejected with
`ok:false`; a crash, timeout, stdout EOF or malformed response is a transport
failure. The Node adapter then fails over to the Node reader for that request
and permanently disables native peaks for the rest of the process, matching
the discovery controller's sticky-disable rule.

## Parity and failure behavior

Native output must equal the Node WAV reader exactly, not approximately. The
implementation mirrors the Node validation order and accumulation order:
frame ascending, channel ascending, `f64` sums, `min(1, abs(sample))`,
per-bin mean, then division by `max(all peaks, 0.001)`. It supports integer
PCM 8/16/24/32, `WAVE_FORMAT_EXTENSIBLE` with the PCM/IEEE GUID, and float
32/64. The specialized PCM16 path in Node is an equivalent loop, so the same
algorithm produces the same values.

Unsupported formats, non-RIFF input, truncated or corrupt chunks, short reads
and open failures return production's neutral shape: 512 zeros with
`supported: false`. A valid header with zero data frames returns 512 zeros
with `supported: true`, matching Node. Each request is wrapped in
`catch_unwind`; a panic is logged and converted to the neutral response, so
the worker never takes down the app. The crate uses `panic = "unwind"` for
that reason, unlike discovery's `panic = "abort"`.

Compressed formats (`.mp3`, `.ogg`, `.opus`, `.flac`, `.aif`, `.aiff`, `.aac`,
`.m4a`, `.mp4`) never reach the worker; they stay on FFmpeg. Unknown or
non-compressed extensions are parsed as WAV by both paths, so they match.

## Packaging and rollout

The crate lives in `native/foleyard-peaks`; the release binary is staged to
`native/bin/win32-x64` by `scripts/native-peaks/build.cjs` and shipped through
the existing electron-builder `extraResources` mapping to
`resources/native`. Windows x64 is the only shipping target. The binary is
unsigned like the rest of the installer. `FOLEYARD_SKIP_NATIVE=1` stages an
empty directory for local builds that only need the fallback.

The parity gate (`src/lib/native/native-peaks.parity.test.ts`) generates WAV
fixtures and deep-compares Node against native for PCM16, 24-bit, 32-bit,
float, extensible, mono/stereo/multichannel, odd lengths, silence, clipping,
corrupt and truncated input. It skips when no binary is available and is
required in CI via `FOLEYARD_NATIVE_PEAKS_REQUIRED=1`. The three-file golden
benchmark set is regenerated deterministically from the contract signal in
the test (about 77 MB, never committed), and both Node and native must match
its pinned peak hash `sha256:86546006c014dbbe84fb7531b7feefba67c9dccb5811a9e3ca8b024e02f395f0`;
that block runs in CI instead of skipping.

## Benchmark

`scripts/native-peaks/benchmark.ts` runs a parity check before timing, then
one warmup and five sequential runs per fixture, with median and p95 in JSON.
The 2026-12-05 run used the shared three-file fixture set
(`long-5m-stereo16.wav`, `mono-1m-16.wav`, `short-1m-stereo24.wav`); Node and
native both produced the expected f32 hash
`sha256:86546006c014dbbe84fb7531b7feefba67c9dccb5811a9e3ca8b024e02f395f0`.

| Fixture | Node median / p95 | Native median / p95 | Median speedup |
| --- | ---: | ---: | ---: |
| `long-5m-stereo16.wav` (PCM16 stereo, 5 min) | 123.69 / 153.38 ms | 119.98 / 121.35 ms | 1.03x |
| `mono-1m-16.wav` (PCM16 mono, 1 min) | 12.55 / 14.37 ms | 16.19 / 17.26 ms | 0.78x |
| `short-1m-stereo24.wav` (24-bit stereo, 1 min) | 503.44 / 522.07 ms | 28.35 / 29.36 ms | 17.76x |
| Total (three files) | 647.30 / 659.42 ms | 164.43 / 166.73 ms | 3.94x |

Native cold start was 36.09 ms on the smallest fixture, about 19.9 ms after
subtracting that fixture's steady median. The 24-bit file is the large win;
short PCM16 files are dominated by the per-request worker round trip, which is
why the one-minute mono file is slower natively. The raw report is
`scripts/native-peaks/results/native-peaks-benchmark.json`; rerun with:

```powershell
bun scripts/native-peaks/benchmark.ts --fixtures <fixture-dir> --runs 5 --warmup 1 --json scripts/native-peaks/results/native-peaks-benchmark.json
```
