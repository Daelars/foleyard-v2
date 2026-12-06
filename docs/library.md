# Library

> Feature status: shipped
> Contract: internal
> Owner: `packages/yard-core` (domain) + `src/lib/database/*` (SQLite implementation)
> Applies to: docs manifest ID (`library`); development checkout when unbuilt

## What it does

The Library is the user's indexed set of local audio files plus
organization data. Users configure Library roots (local directories),
browse indexed audio files, and remove entries. Scanning reconciles the
filesystem with the index (see `docs/scanning.md`); this guide covers
roots, file identity, browsing, and removal.

## Responsibilities and boundaries

- `packages/yard-core/src/domain/audio-file.ts` defines the Audio file
  record language; `src/lib/database/*` implements persistence over
  SQLite/Drizzle. Yard Tools build against `yard-core` contracts, never
  storage directly.
- The Library indexes local files only. There is no external loading,
  cloud library, or public SDK.
- Domain term is Collection, never playlist.

## Runtime behavior

Roots are stored through the settings repository and read back via
`getLibraryRoots()` for every scan, browse, stream, and waveform call.
Validation (`src/lib/scanner/validation.ts`) normalizes the candidate,
checks readability, and samples audio files before a root is saved.
Browsing reads through `src/lib/database/files/reads.ts` (Drizzle),
filtered by query, favorites, Collection, tag, directory, and library
root, with pagination. The All files view lists every indexed file across
the roots; its table-head folder toggle instead lists the library root
(and, per folder, its subfolders) through `/api/directories`, which
derives folders from the files' paths. A file page also carries each
file's tag attachments and regular-collection membership (`collections`)
so the Dossier can render the selected row without extra requests. The
page is a row projection: `createdAt` is not sent, `removedAt` only
accompanies `showRemoved=true`, and `path` remains for the row's Copy path
action and the Dossier sleeve. Opening a file that is not on the page (a
Similar match) hydrates the full record through `/api/files?ids=`.
Removal is soft by default (`removedAt` set); permanent delete disposes of the
file through the OS Recycle Bin / Trash where the runtime provides one and
unlinks otherwise (see `docs/filesystem.md`), then marks it removed. A scan only
rewrites a row when the file changed (size or mtime), its ownership or directory
moved, it was removed, or its metadata needs repairing, so `lastScannedAt` on a
row is the time the row was last written rather than the last time the file was
seen. The
`use-library-files.ts` hook loads and coordinates the file list on the
client: one request per list query (a repeated ask for the same query is a
no-op, while scan settle and Retry force a refresh), the scope's real total
for the header, and an inline error with Retry when `/api/files` fails, so a
failed read never renders as an empty library. The sidebar's All files badge
reports the same library population as the header, uncapped.

## Contracts

- `AudioFileRepository` / `SettingsRepository` interfaces in
  `packages/yard-core/src/repositories/*`, implemented by the SQLite
  repositories wired in `src/lib/db.ts`.
- `ScanFileRecord` / `PathValidation` shapes in
  `packages/yard-core/src/services/library/scan-types.ts`.

## Failure behavior and limitations

- Root outside readable storage or containing no audio: validation fails,
  root not saved.
- Removed-then-rescanned files can reappear (finding B10,
  expected-to-fail): removal is undone by rescan.
- Collection-branch counts disagree with the main list (finding B03,
  expected-to-fail); root ownership is order-dependent across multiple
  roots (finding I03, expected-to-fail).

## Source map (real file paths)

- `packages/yard-core/src/domain/audio-file.ts` — Audio file domain record
- `packages/yard-core/src/services/library/scan-types.ts` — scan/file record shapes,
  `SUPPORTED_AUDIO_EXTENSIONS`
- `src/lib/database/file-repository.ts` — file repository facade
- `src/lib/database/files/reads.ts` — Drizzle browse/search reads
- `src/lib/database/files/writes.ts` — index writes
- `src/lib/database/files/batch.ts`, `src/lib/database/files/context.ts` — batching/context
- `src/lib/database/collection-repository.ts`, `src/lib/database/tag-repository.ts`,
  `src/lib/database/browse-repository.ts` — organization + browse stores
- `src/lib/database/connection.ts`, `src/lib/database/migrations.ts`,
  `src/lib/database/settings-repository.ts` — connection, migrations, settings
- `src/lib/db.ts` — wires SQLite implementations to `yard-core` contracts
- `src/lib/schema.ts` — Drizzle schema
- `src/app/library/use-library-files.ts` — client file-list hook
- `src/app/(v8-redesign)/components/file-table/*` — library table, breadcrumb,
  rows, folder rows, row menu and their V8 styles
- `src/app/(v8-redesign)/components/bulk-bar.tsx` — bulk actions pill
- `src/app/(v8-redesign)/components/dossier/dossier-pane.tsx` — selected-file detail pane

## Examples

The runnable-in-repository example `core/query-library` exercises a
library query against the checkout; `examples/extensions-v2/minimal`
covers extension authoring instead.

## Related documentation

- `docs/scanning.md` — how roots get reconciled into the index
- `docs/search.md` — query, pagination, sort, LIKE escaping
- `docs/filesystem.md` — grants, readable/writable resolution, permanent delete
- `docs/collections.md` — Collections, tags, favorites
