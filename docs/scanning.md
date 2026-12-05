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
2. **Reconcile** — `reconcile.ts` (`markRemovedFiles`) diffs discovered
   paths against the index: unchanged files skipped, missing files marked
   removed, new/changed files queued.
3. **Metadata-queue** — `metadata-queue.ts` extracts metadata with
   concurrency 16 and write batches of 250 (`METADATA_CONCURRENCY`,
   `METADATA_WRITE_BATCH_SIZE` in `scan-runner.ts`).
4. **Progress** — `progress.ts` (`createScanStatus`/`finishScanStatus`)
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
  `failed`/`errors` without aborting the run; the summary records them.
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
  `src/lib/scanner/metadata-queue.ts`, `src/lib/scanner/progress.ts`,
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
