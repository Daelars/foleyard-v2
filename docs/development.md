# Development

> Feature status: shipped
> Contract: internal
> Owner: `package.json` scripts + `vitest.config.ts`
> Applies to: docs manifest ID (`development`); development checkout when unbuilt

## What it does

Defines the contributor loop: install, run, check, test, cover, and build
the app, with fixture-isolated tests, the expected-failures ledger
(`docs/expected-failures.md`) and the coverage thresholds in
`vitest.config.ts`.

## Responsibilities and boundaries

- Covers the local development checkout only. Release publishing lives in
  `RELEASE.md`; this guide links to it rather than duplicating it.
- Test commands use `bun run` / `bunx` as defined in `package.json`.
  The typecheck command is `bunx tsc --noEmit` (the `typecheck` script
  runs `tsc --noEmit`; `bunx` resolves the local TypeScript).
- Never lower coverage thresholds to make a run pass — a drop is the signal.

## Runtime behavior

Setup and daily loop:

```bash
bun install
bun run dev            # web app only (Next dev)
bun run dev:desktop    # Next on :3001 + Electron against it
bunx tsc --noEmit      # typecheck (package.json: typecheck)
bun run lint           # eslint . + theme CSS lint
bun run test           # npx vitest run
bun run test:coverage  # npx vitest run --coverage
bun run build          # next build (web); desktop via build:desktop
node scripts/check-v2-boundaries.cjs  # v2 dependency boundary (also in CI)
bun run docs:prepare   # stage version-matched docs (also in CI)
bun run docs:check     # verify staged docs (also in CI)
```

`predev`/`prebuild` run `scripts/verify-workspace-root.cjs`.
`dev:desktop` is implemented by `scripts/dev-desktop.cjs` and sets desktop
mode env vars. `build:desktop` rebuilds `better-sqlite3`, runs `next build`,
writes build provenance (`scripts/write-build-provenance.cjs`), stages and
checks the docs bundle (`prepare-docs` + `check-docs`, so a stale or missing
`staged-docs/foleyard-docs` fails the build), rebuilds the traced copy
(`scripts/rebuild-traced.cjs`), and runs `electron-builder` into
`dist-electron/`. The release workflow packages through the same chain and
asserts the staged manifest carries the build id.

`bun install` also applies the committed dependency patches in `patches/`,
declared under `patchedDependencies` in `package.json`. Today that is
`music-metadata@11.12.3.patch`: it reuses one `CombinedTagMapper` per process
instead of rebuilding its tag mappers for every parsed file, which costs about
0.16 ms of CPU per 32 KiB header parse. Parsed output is unchanged. Drop the
patch once music-metadata shares the mapper upstream; `patches/README.md`
holds the parity numbers and the upstream issue/PR text.

Fixture isolation: `src/test/fixtures.ts` builds throwaway libraries and
databases per test; integration tests live in `src/test/integration/`.
`vitest.config.ts` points every test file at its own temporary database
(`FOLEYARD_DATABASE_PATH`, set by `src/test/vitest.setup.ts` under a run
directory removed by `src/test/vitest.global-setup.ts`), so a run can never
read or write the checkout's `foleyard.sqlite`.
`scripts/check-expected-failures.cjs` (CI) counts `it.fails(` in
`src/test/integration/` and requires the count to equal the ledger below.

Scan/index benchmark:

```bash
bun run bench:scan -- --scenario all --runs 3
bun run bench:scan -- --scenario cold --root P:\SoundLibary --verify-durations 200
bun run bench:scan -- --scenario nochange --source-db <copy.sqlite> --runs 3
```

`scripts/performance/scan/run.mjs` bundles the TypeScript driver
(`scripts/performance/scan/driver.ts`) with Bun, so `@/` aliases resolve
without tsx, and runs it with `node --expose-gc`. Scans go through the
production entrypoint (`startScan` / `getScanStatus` in
`src/lib/scanner/run-scan.ts`), so later scanner changes (worker threads, new
repository calls) are measured automatically. The bundle rewrites `@/lib/db`
to `scripts/performance/scan/db-instrumented.ts` for per-call timers; no
product file changes and end-to-end numbers never depend on the timers.

Metadata extraction runs in the scanner's `worker_threads` pool, and the
benchmark measures that pool rather than its in-process fallback: the same
`bun build` step also bundles `src/lib/metadata-worker.ts` to
`benchmarks/scan/generated/metadata-worker.mjs` and the launcher points
`FOLEYARD_METADATA_WORKER_PATH` at it, which is the override the pool uses
outside Next. Each run records the worker count actually used and the jobs
served in-process (from the pool's `getStats()`), and both appear in the
timing table. `--workers N` sets `FOLEYARD_METADATA_WORKERS` (`0` extracts
in-process as a control arm; the default is the pool's own
`clamp(cores - 2, 2, 4)`). If workers were requested and the pool fell back
to in-process extraction, the benchmark exits non-zero instead of reporting a
worker-less number as the pool's. Reported CPU is `process.cpuUsage()`, which
is process-wide and therefore includes worker-thread time.

Scenarios: `cold` (empty DB, full scan), `nochange` (copy brought current,
then a rescan), `touch50` (50 rows' `mtime_ms` changed in the database only,
then a rescan), `flat10k` (10,000 generated WAVs: cold and rescan) and
`autotag` (cold scan plus the post-scan Auto Tag jobs, waited to settle).
`--runs N` prints every run and the median. Each run records wall time, CPU
user/sys, peak RSS (10 ms samples plus `maxRSS`), files/sec, event-loop delay
p50/p99/max, DB and WAL bytes (WAL peak, since SQLite checkpoints), scan
counters and the arrivals handed to `onComplete`/Auto Tag.
`--verify-durations N` compares stored duration, sample rate and channels
against `music-metadata` `parseFile(path, { duration: true })` and always
checks the 96 kHz Designed Kick loops (about 8.0 s after a current scan).
Non-autotag scenarios disable the Auto Tag extension so no post-scan jobs run
in the background.

The benchmark never opens the live index. Every run uses a throwaway copy
under ignored `benchmarks/scan/` and refuses `%APPDATA%\Foleyard`, the
checkout database and the source database; libraries are only read.
`--source-db` defaults to `FOLEYARD_BENCH_SOURCE_DB` (or the performance
review's copy); pass a copy taken with `sqlite3 <live> ".backup '<copy>'"`.
`scripts/performance/scan/BASELINE.md` holds the `feat/v8-perf` numbers this
performance pass measures against.

Authoring a v2 extension:

```bash
node scripts/scaffold-extension-v2.cjs --name my-tool
bunx vitest run packages/yard-tools/my-tool --no-coverage
bun run example:v2-minimal
```

The scaffold writes a valid minimal package (definition, handlers,
tests, README with the static-registration snippet). The full
authoring contract lives in `docs/extensions-v2.md`.

Archive artifacts (audit reports, plans, HTML explainers) live in the
separate `Daelars/foleyard-archive` checkout. Review them in `next dev`
at `/prototype/archive`; the viewer resolves `FOLEYARD_ARCHIVE_DIR`
first, then the sibling `../foleyard-archive` checkout. Content in that
checkout never ships and is never read by production builds.

## Contracts

- Internal scripts contract in `package.json`; coverage thresholds in
  `vitest.config.ts` sit one point below the measured baseline so ordinary
  churn does not fail the run. Raise them as coverage rises.

## Failure behavior and limitations

Expected-failures ledger (`docs/expected-failures.md`, 8 entries — a PR
that fixes a finding flips its test to `it` and removes the entry in the
same change; deleting a test without fixing fails CI):

1. B03 — database-correctness: collection-branch count disagreement (#137)
2. B09 — database-correctness: unchunked, non-atomic smart conversion (#137)
3. B02 — data-loss-prevention: distinct recordings inherit tags (#136)
4. B10 — data-loss-prevention: removal undone by rescan (#136)
5. I03 — scanner: order-dependent root ownership (#139)
6. B04 — client-mutation-lifecycle: late tag failure erases newer edit (#140)
7. B04 — client-mutation-lifecycle: stale deletion restores old root (#140)
8. B11 — client-mutation-lifecycle: stale page unlocks duplicate request (#140)

Previously fixed and removed from the ledger: B01 (gather overwrite),
B05 (header-only first parse), B06 (silent 5,000-file scan cap), B08
(null/malformed envelopes now 400 via `validateTransportEnvelope`), B12
(export deletes a manifest sidecar), E01 and E01-transport (host-enforced
service permissions via `guardHostServices`), E04 (drop-rules write with
no writable path).

The September 2026 coverage snapshot and target-shape plan moved to the
`Daelars/foleyard-archive` checkout. The live suite, `vitest.config.ts`
thresholds and `bun run test:coverage` are the source of truth.

## Source map (real file paths)

- `package.json` — scripts (`dev`, `dev:desktop`, `typecheck`, `lint`, `test`, `test:coverage`, `build`)
- `patches/` — committed dependency patches applied by `bun install`; `patches/README.md` documents each one
- `vitest.config.ts` — suite + coverage thresholds
- `src/test/fixtures.ts` — fixture isolation
- `src/test/integration/` — integration suite incl. `it.fails` ledger tests
- `scripts/check-expected-failures.cjs` — ledger count check (CI)
- `scripts/dev-desktop.cjs`, `scripts/verify-workspace-root.cjs`,
  `scripts/rebuild-traced.cjs`, `scripts/clean-binary.cjs` — dev/build tooling
- `scripts/performance/scan/` - scan/index benchmark (`run.mjs` launcher,
  `build.mjs` driver + metadata-worker bundler, `driver.ts`,
  `db-instrumented.ts`, `fixtures.mjs`, `BASELINE.md`)

## Examples

The runnable-in-repository examples (derived from `examples/`) are
`core/query-library`, `extensions-v2/minimal` and
`extensions-v2/settings`; CI runs all three.

## Related documentation

- `RELEASE.md` — local desktop build, release prepare/publish, auto-update requirements
- `docs/expected-failures.md` — the 8-entry ledger this guide summarizes
