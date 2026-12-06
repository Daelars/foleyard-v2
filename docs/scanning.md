# Scanning

> Feature status: shipped (with known defects B03 / I03 tracked as expected-to-fail)
> Contract: internal
> Owner: `src/lib/scanner/*` + `packages/yard-core/src/services/library/*`
> Applies to: docs manifest ID (`scanning`); development checkout when unbuilt

## What it does

Scanning reconciles audio files under the Library roots with the Library
index: discover files, reconcile against existing records, extract
metadata in a bounded queue, and report progress until complete.

## Responsibilities and boundaries

- Local filesystem only. The scanner never fetches remote content and
  there is no external provider or public SDK surface.
- `ScanRunner` (`src/lib/scanner/scan-runner.ts`) implements the
  `ScannerService` contract from `yard-core`; routes are thin adapters
  (`POST /api/scan` starts, `GET /api/scan` reports status).
- Scan phases use yard-core vocabulary: `idle | validating | discovering |
  indexing | metadata | cleaning | complete | error`.

## Runtime behavior

Lifecycle: `POST /api/scan` → `src/lib/scanner/run-scan.ts` → `ScanRunner`
phases:

1. **Validating/discovery** — `validation.ts` checks each root;
   `discovery.ts` walks roots matching `SUPPORTED_AUDIO_EXTENSIONS`
   (`.mp3 .wav .ogg .flac .aiff .m4a .aac`, case-insensitive, final
   extension wins).
2. **Reconcile** — `reconcile.ts` (`processDiscoveredBatch`,
   `markRemovedFiles`) diffs discovered paths against the index. A row whose
   size, mtime, library root, directory and removal state still match is
   skipped and nothing is written for it. A file that extraction already ran
   against at the same size and mtime with the current extractor version and
   that produced no duration is settled too: the recorded outcome
   (`metadata_outcome_size`, `metadata_outcome_mtime_ms`,
   `metadata_outcome_version`) stops the scan from re-reading, re-writing and
   re-reporting it as an arrival on every pass. Missing files are marked
   removed, and only this scan's removals are checked for a moved file whose
   organization data should follow it.
3. **Metadata-queue** — `metadata-queue.ts` extracts metadata with
   concurrency 16 and write batches of 250 (`METADATA_CONCURRENCY`,
   `METADATA_WRITE_BATCH_SIZE` in `scan-runner.ts`). Each new or changed file
   is written once, after extraction, with its metadata already in the row; a
   file whose extraction fails is still indexed with null metadata and the
   failed identity recorded. The first run after a
   `METADATA_EXTRACTION_VERSION` bump (`src/lib/metadata.ts`) re-reads every
   file's metadata once without rewriting its row or re-triggering
   auto-tag — metadata columns are updated only where a value differs — then
   records the version in the `metadata_extraction_version` setting so later
   runs stay incremental.
4. **Metadata worker pool** — extraction runs in a `worker_threads` pool
   behind `MetadataSeam` (`metadata-pool.ts`, worker entry
   `src/lib/metadata-worker.ts`) so the probe's synchronous reads and the
   `music-metadata` fallback stay off the request loop. The queue's
   concurrency still bounds started work, so the pool keeps no second
   backlog: a free worker receives a batch of up to four jobs, and jobs
   beyond a small fixed waiting list are served in-process. Workers start on
   the first scan, stop after 30 s idle, and are replaced after a crash (the
   crashed worker's in-flight files count as extraction errors, not a fatal
   scan error), up to four replacements. The count is
   `clamp(usable cores - 2, 2, 4)`; `FOLEYARD_METADATA_WORKERS` overrides
   it and `0` disables the pool. The cap is 4 rather than the core count
   because the 16-thread reference machine's 15,877-file cold scan had its best
   wall time at 4 workers, the 10,000-file local-disk scan was within 5 % of
   the best, and each further worker cost ~20 MB RSS for 0–9 % wall (the
   measured table is in `scripts/performance/scan/BASELINE.md`).
   If workers cannot start at all, the pool logs once and extracts in-process,
   so a scan never fails for that reason.
   The worker is a Turbopack worker chunk compiled from the
   project-root-relative entry `new Worker("src/lib/metadata-worker.ts")`
   (Turbopack 16.2.6 resolves a worker entry against the project directory,
   not the importing module, so the `new URL(..., import.meta.url)` form does
   not resolve — vercel/next.js#93427), emitted into `.next/server/chunks/`
   and loaded through `__dirname`. That is the same file under `next dev`,
   `next start` and the packaged app's ASAR, so it needs no extra output
   tracing or `asarUnpack` rule.
   The scan benchmark runs this pool rather than a stand-in: it bundles the
   same worker entry and passes it through `FOLEYARD_METADATA_WORKER_PATH`
   (`scripts/performance/scan/build.mjs`), reports the worker count and
   in-process jobs per run, and exits non-zero if a requested pool falls back.
5. **Progress** — `progress.ts` (`createScanStatus`/`finishScanStatus`)
   maintains `ScanStatus { running, phase, discovered, indexed,
   skippedUnchanged, metadataProcessed, added, updated, removed, failed,
   errors, … }`; the client polls via `src/hooks/use-scan-polling.ts`
   (`GET /api/scan` every 2 s; transient poll errors ignored; settle
   callback fires when `running` flips false).

**Native discovery (Windows x64, opt-in).** `FOLEYARD_NATIVE_DISCOVER` is read
once per process: unset/`0` keeps the Node walker (the default), `shadow` runs
both and compares canonical hashes without applying native results, and
`1`/`on` uses the Rust sidecar (`native/foleyard-discover`) with fail-closed
fallback. The sidecar enumerates files and reads size/mtime from the directory
entry; validation, database reconciliation, metadata extraction and progress
stay in Node. Its `mtimeMs` is the Node/libuv oracle value, including the
Windows 32-bit seconds wrap for pre-1970 (and far-future) timestamps. UNC roots
always use Node, as do missing/unreadable binaries. A startup failure
re-walks that root with Node immediately; a mid-scan crash keeps already
applied batches, marks the root unhealthy (no removals, no inline re-walk),
counts one error, and disables native for the rest of the process. The
transport at `src/lib/native/sidecar.ts` is generic so native peaks can reuse
the same process lifecycle and framing. See `docs/adr/native-discovery.md`.

Between scans, `src/lib/scanner/watcher.ts` keeps the index current without a
full rescan: recursive `fs.watch` per Library root, 50 ms debounce, one stat
per changed path, production metadata extraction, then
`batchUpsertFiles`/`batchMarkRemoved`. Watchers are suspended while a scan
runs and resumed after it completes (and lazily on the first status poll after
an app restart). Recursive `fs.watch` unsupported on the platform means the
watcher is skipped and full scans remain the only path. In-tree renames are
treated as remove + add; a full scan relinks them.

## Contracts

- `ScannerService`, `ScanStatus`, `ScanSummary`, `PathValidation`,
  `ScanFileRecord` in
  `packages/yard-core/src/services/library/{scanner-service,scan-types}.ts`.
- `FileSystemSeam` / `MetadataSeam` in `src/lib/scanner/types.ts`:
  seams tests and tools implement instead of touching disk.
- `NativeDiscoverSource` / `NativeDiscoverController` in
  `src/lib/scanner/native-discover.ts` (types in
  `native-discover-contract.ts`): per-root record stream, mode/availability
  state and process-wide disable.
- `SidecarProcess` / `resolveSidecarBinary` in `src/lib/native/sidecar.ts`:
  generic async process transport shared with a future native peaks path.

## Failure behavior and limitations

- Partial failure is normal: per-file metadata errors increment
  `failed`/`errors` without aborting the run; the summary records them. A file
  whose extraction failed is indexed with null metadata, and the failed size,
  mtime and extractor version are recorded so rescans do not retry it until
  one of them changes.
- A rescan of an unchanged library writes no rows and returns no arrivals, so
  it submits no Auto Tag jobs and does not grow the WAL.
- A metadata worker crash fails only the jobs it was holding (counted as
  per-file errors) and the pool replaces the worker. A runtime that cannot
  start a worker at all logs one warning and completes the scan in-process;
  extraction results are the same either way.
- B03 (expected-to-fail): collection-branch counts disagree with the
  file list (#137).
- I03 (expected-to-fail): order-dependent root ownership — overlapping
  roots attribute files by scan order (#139).
- The old 5,000-file transport cap (finding B06, #138) is fixed; a large
  scan is no longer silently truncated.
- Native mode treats an unreadable directory or a depth rejection as an
  unhealthy root and suppresses removals for it, matching `onError`. A file
  whose metadata cannot be read stays in `seenPaths` and is not removed.
- Native mode uses directory-entry metadata, so a file deleted between
  enumeration and reconciliation can be one scan stale; the next scan marks
  it removed. This is accepted to avoid a second `stat` per file.

## Source map (real file paths)

- `src/app/api/scan/route.ts` — start/status route adapter
- `src/lib/scanner/run-scan.ts` — run entrypoint
- `src/lib/scanner/scan-runner.ts` — `ScanRunner` (phases, concurrency, batching)
- `src/lib/scanner/discovery.ts`, `src/lib/scanner/reconcile.ts`,
  `src/lib/scanner/metadata-queue.ts`, `src/lib/scanner/metadata-pool.ts`,
  `src/lib/metadata-worker.ts`, `src/lib/scanner/progress.ts`,
  `src/lib/scanner/validation.ts`, `src/lib/scanner/filesystem.ts`,
  `src/lib/scanner/watcher.ts`, `src/lib/scanner/types.ts` — phase modules,
  incremental watcher, and seams
- `src/lib/scanner/native-discover.ts`, `src/lib/scanner/native-discover-contract.ts`,
  `src/lib/native/sidecar.ts` — native record adapter, shared contract and
  generic sidecar transport
- `native/foleyard-discover/` — Rust sidecar crate, protocol doc and tests
- `src/lib/scanner.ts` — legacy/coordinating scanner surface
- `src/hooks/use-scan-polling.ts` — client polling
- `src/app/library/use-settings-scan.ts` — settings scan controls
- `packages/yard-core/src/services/library/scan-types.ts` — status/summary shapes,
  `SUPPORTED_AUDIO_EXTENSIONS`

## Examples

No runnable example covers scanning; `core/query-library` queries
post-scan state against the checkout.

## Related documentation

- `docs/library.md` — roots and file identity
- `docs/metadata.md` — what extraction produces
- `docs/development.md` — expected-failures ledger (B03, I03, B06)
- `docs/filesystem.md` — root readability and grants
