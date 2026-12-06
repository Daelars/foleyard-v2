# Benchmarks

Local measurement tooling for Foleyard. Source and the dashboard are tracked;
generated fixtures, raw results, `node_modules` and build output stay out of git.

## Suites

- `CONTRACT.md` — the original five cross-language benchmarks
  (`discover`, `metadata`, `peaks`, `ingest`, `browse`) and their result JSON
  contract.
- `v2/` — seven focused benchmarks for the hot paths found in the
  `bench-survey-100x-candidates` survey, with baseline/candidate arms,
  parity checks and a deterministic fixture generator. See `v2/README.md`.
- `ui/` — the Vite + React dashboard that reads `results/**/*.json`.

## Run

```sh
npm run bench:all                 # all seven v2 benchmarks, sequentially
npm run bench:duration-fallback   # one benchmark
cd benchmarks/ui && pnpm install && pnpm dev
```

Results are written to `benchmarks/results/<arm>/<benchmark>.json`. They are
deliberately not committed: they describe one machine at one point in time.
The dashboard also has a generated mock set for the original five tabs so it
renders before any real run exists.
