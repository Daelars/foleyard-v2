# v2 benchmarks

Seven focused benchmarks for the hot paths identified in the
`bench-survey-100x-candidates` survey. Each one has a deterministic fixture
generator, a baseline that calls the shipped code, one or more candidate
implementations, and a result JSON in the shape the dashboard under
`benchmarks/ui` already reads.

Everything here is local tooling. Generated fixtures and results are ignored
by git; only the source, the contract and the dashboard are tracked. The final
quiet measurement pass is recorded in `RESULTS.md`.

## Run

```sh
# all seven, sequentially (recommended for final numbers)
npm run bench:all

# one benchmark
npm run bench:duration-fallback -- --runs 5
npm run bench:rescan-100k -- --runs 3
```

The scripts run through `tsx` so they can import the production TypeScript
modules directly (`@/lib/...`, `@yard-core`). Fixtures are generated under
`benchmarks/v2/fixtures/` on first use and reused afterwards. Results are
written to `benchmarks/results/<arm>/<benchmark>.json`.

Common flags: `--runs N`, `--warmup N`, `--out <dir>`. Each script documents
its own fixture-size flags.

## Result shape

The seven new benchmarks add optional fields; the original five are unchanged.

| Field | Meaning |
|---|---|
| `language` | Arm id (`baseline`, `adts-scan`, `workers-8`, ...) |
| `role` | `baseline`, `candidate`, or `unavailable` |
| `baseline` | Arm id this candidate is compared with |
| `speedup` | `baseline.medianMs / this.medianMs` |
| `parity` | `pass`, `fail`, or `unavailable`, from `outputHash` equality |
| `mock` | `true` only when an arm is explicitly simulated |
| `unavailable` | Reason an arm could not run on this machine |
| `subject` | What the arm measures, for a human reader |

`outputHash` is the parity contract: candidates must produce the same bytes
(or the same ranked ids/scores) as the baseline before their timing is used.
`medianMs` is p50. `p95Ms` is computed from the measured runs.

Real vs unavailable is explicit. Every arm that ran has `mock: false`. An arm
that cannot run on the current machine (for example `native-ort` when
`onnxruntime-node` is not installed, or `ffprobe` when it is not on `PATH`) is
written with `role: "unavailable"`, `error`, `unavailable` and no timing. No
result is simulated and presented as measured.

## Layout

```
v2/lib/harness.ts       measurement, p50/p95, CPU/RSS, result writing, parity
v2/lib/production.ts    imports the shipped connection, walk and stat helpers
v2/lib/fixtures.ts      seeded PRNG, deterministic WAV writer, ffmpeg helper
v2/duration-fallback/   raw AAC / M4A / no-Xing MP3 duration extraction
v2/rescan-100k/         unchanged 100k rescan: production vs narrow SQL/native
v2/audio-ai-batch/      CLAP serial vs batch vs workers vs native ORT
v2/watch-incremental/   full rescan per change vs watcher-driven updates
v2/search-typeahead/    FTS page vs ordered prefix range
v2/find-similar/        uncached blob scan vs cached matrix
v2/collection-counts/   production join vs covering indexes vs counter
```

Fixtures are synthetic. No real user library data is read or written.
