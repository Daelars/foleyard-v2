---
name: verify-foleyard
description: Run the full Foleyard verification loop (install, typecheck, lint, tests, coverage, build, docs/examples, Windows native parity, app smoke screenshot) and write a passing report before opening a PR.
---

# Verify Foleyard

Use this before opening or updating any Foleyard PR, and whenever a task says
"verify", "prove it", or "run the checks". Run commands from the repo root of
your worktree, not from a packaged install. CI is Windows (`windows-latest`),
Node 22, Bun; match that locally.

Do not lower coverage thresholds, skip tests, run a packaged Electron
benchmark, or run the benchmark workflow for ordinary changes.

## 1. Install

```bash
bun install --frozen-lockfile   # CI; use plain `bun install` only when the lockfile must change
```

CI pins Node 22 (`actions/setup-node`) and Bun (`oven-sh/setup-bun`). On
Windows PowerShell, Bun writes progress to stderr; trust the exit code
(`$LASTEXITCODE`), not the stream name.

## 2. Checks, in CI order

`.github/workflows/check.yml` runs these steps in this order. Run the same
order locally so a failure is attributed the same way.

| # | Command | Pass looks like |
|---|---------|-----------------|
| 1 | `bun run typecheck` | exit 0, no output |
| 2 | `bun run lint` | exit 0; 0 errors. Warnings are pre-existing and allowed |
| 3 | `bun run test` | `109 passed | 2 skipped (111)` files; `736 passed | 8 expected fail | 8 skipped (752)` tests |
| 4 | `bun run test:coverage` | same suite plus coverage above thresholds |
| 5 | `bun run build` | Next route table, exit 0 |
| 6 | `node scripts/check-expected-failures.cjs` | `8 pinned regressions, all accounted for` |
| 7 | `node scripts/check-v2-boundaries.cjs` | `check-v2-boundaries: OK` |
| 8 | `bun run docs:prepare` | `staged 30 documents + manifest.json` |
| 9 | `bun run docs:check` | `check-docs: OK` |
| 10 | `bun run example:v2-minimal` | `all 4 cases passed` |
| 11 | `bun run example:v2-settings` | `all 5 cases passed` |
| 12 | `node examples/core/query-library/run.ts` | `assertions passed` |

Notes:

- The test and coverage summaries are counters on one line. Only a nonzero
  exit code fails the run. `8 expected fail` are the ledger entries in
  `docs/expected-failures.md` (`it.fails`), and `8 skipped` tests / `2 skipped`
  files are the native parity suites when `native/bin/win32-x64` is absent or
  `FOLEYARD_NATIVE_PEAKS_REQUIRED` is unset. Neither is a regression; if a
  native change is in the diff, run section 3 so they actually execute.
- Coverage thresholds in `vitest.config.ts`: lines 37.5, branches 31,
  functions 34, statements 36.5. At `203f191f` the measured values are
  lines 59.67, branches 49.17, functions 51.88, statements 58.36.
- `bun run lint` also runs `scripts/lint-theme-css.cjs`; 14 React-hook warnings
  were present at `203f191f`. New warnings may be acceptable, new errors are
  not.
- `docs:prepare` writes `staged-docs/` (gitignored); do not commit it.
- If a step fails, stop and read its log before running the next step.

## 3. Native sidecars (Windows x64 only)

`foleyard-discover` (library scanning) and `foleyard-peaks` (waveforms) are
Rust sidecars with Node fallbacks. Build and parity-check them when the diff
touches `native/**`, a sidecar protocol/adapter, scanner discovery, or
waveform peaks; otherwise the general suite's skips are expected. CI runs
these in the separate `native-discover` and `native-peaks` jobs on
`windows-latest`.

Prerequisites: Rust 1.95.0 with `rustfmt` and `clippy`, plus the MSVC build
tools (`rustup toolchain install 1.95.0 --component rustfmt clippy`).

```bash
bun run native:build        # cargo release build + stage to native/bin/win32-x64
bun run native:parity       # Node vs sidecar walk; prints PARITY OK, 5k files by default
npx vitest run src/lib/scanner/native-discover.parity.test.ts
$env:FOLEYARD_NATIVE_PEAKS_REQUIRED="1"; npx vitest run src/lib/native/native-peaks.parity.test.ts
```

Cargo gates CI also runs (run them for native diffs):

```bash
cargo fmt --manifest-path native/foleyard-discover/Cargo.toml --check
cargo clippy --manifest-path native/foleyard-discover/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path native/foleyard-discover/Cargo.toml --locked
```

Repeat the three commands for `native/foleyard-peaks/Cargo.toml`. To test a
specific binary, set `FOLEYARD_NATIVE_DISCOVER_PATH` or
`FOLEYARD_NATIVE_PEAKS_PATH`. Never commit `native/bin/` or `native/**/target/`.
On non-Windows, state that native parity was not run; do not claim it passed.

## 4. App smoke test and screenshots

```bash
bun run dev            # Next web app on http://localhost:3000
bun run dev:desktop    # Next on :3001 + Electron against it
```

Wait for the server (e.g. `npx wait-on http://localhost:3000`) before opening
it. For changed UI, open the affected route in the in-app browser and capture
one screenshot per changed screen. Save screenshots and logs outside the
checkout, e.g. `%TEMP%\foleyard-verify\<timestamp>\`, and never commit them.
If no UI changed, say so instead of taking a screenshot.

Do not start `bench:performance`, `bench:native`, or any packaged Electron
benchmark for verification; the Benchmarks workflow is path-filtered and not
part of the PR check.

## 5. Passing report

A report counts as passing only when it includes:

- Every command from sections 2 and 3 that applies, with exit code and the
  counts/summary line (test totals, coverage percentages, parity result).
- A short diff summary (files and behavior changed).
- Screenshot paths if UI changed, or an explicit "no UI change".
- The PR link.
- Everything not verified, stated plainly (e.g. non-Windows native parity,
  packaged build, benchmarks), rather than implied.

Do not commit logs, screenshots, `staged-docs/`, `coverage/`, or `native/bin/`.
