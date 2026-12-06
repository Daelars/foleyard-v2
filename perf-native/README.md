# Native performance prototypes

Prototype code and raw evidence for the `perf/native-discover-peaks-rust`
round. Nothing under `src/` changes behaviour; the prototypes are separate
crates and scripts.

The cross-language contract harness lives in the gitignored
`benchmarks/cross-lang/` (copied from the 29 Nov run). Fixtures are shared and
must not be regenerated. Timed runs go through
`benchmarks/cross-lang/run-timed.ps1`, which takes a global mutex so only one
benchmark runs at a time.

Layout:

- `node/` production-TypeScript bundle used by the A and B baselines.
- `discover-rust/` native enumeration+stat prototype (workstream A).
- `peaks-rust/` native peak reduction prototype (workstream B).
- `ingest-experiments/` profiling evidence for workstream C.
- `bench-rust/` final optimised copy of the contract harness (workstream D).
- `results/` per-workstream findings, merged into the repository-root
  `RESULTS.md`.

Honest reporting rules: `outputHash` parity is the gate. A faster run with a
different hash is reported as FAILED and excluded from every comparison.
