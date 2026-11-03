# Folder Janitor v2

Port of the Folder Janitor tool onto the v2 extension engine (J4, issue
#179). Displayed as **Folder Janitor**. Bundled internal port,
disabled by default, explicit enable/disable, own settings namespace
(`folder-janitor-v2.*`). The retired v1 Folder Janitor's enablement and
approvals were adopted once onto this port, and its listed settings
were copied into this namespace before the v1 rows were deleted.

Find duplicate sounds, empty files, empty folders, tiny junk files,
unusual formats, and missing files, then clean up.

## Layout

- `src/definition.ts` — v2 definition: id `folder-janitor-v2`, seven
  commands (`.scan-library`, `.scan-folder`, `.remove-files`,
  `.delete-folders`, `.list-shelf`, `.remove-finding`,
  `.remove-all-findings`), two settings, six contributions including the
  V8 shelf. Permissions: `library:read`, `library:write`, `files:read`,
  `files:delete`, `settings:read`, `settings:write`. No
  `requiredCapabilities`.
- `src/policy.ts` — pure issue derivation from Library index metadata
  (duplicate, empty/`broken`, tiny, unusual format), format/threshold
  parsing, path normalization, shelf label/size/directory helpers, and
  the parallel-array report shape.
- `src/handlers.ts` — scan orchestration (index paging + bounded folder
  walk), `remove-files` (index mutation), the destructive
  `delete-folders` plan contract, the shelf list/remove commands, and
  the latest-scan persistence the shelf reads. No v1 imports, no
  `node:fs`, no recursive `rmdir`.

## Run-mode contract

- **scan-library / scan-folder** — run as jobs: they page the Library
  index and walk folders through the bounded listing op, reporting
  progress and honoring cancellation. They also run in `direct`
  execute (progress/cancel become no-ops). Read-only: no plan needed.
  Each completed scan persists its file findings for the shelf
  (`latest-shelf-scan` in extension state).
- **remove-files** — immediate. Marks the selected index IDs removed
  (`library:write`); reversible at the index level.
- **delete-folders** — destructive: `direct` previews a review plan;
  `apply` deletes each empty folder only after the host records the
  review stamp. A client `confirmed` flag is never sufficient.
- **list-shelf / remove-finding / remove-all-findings** — the V8 shelf.
  `list-shelf` is read-only and returns a `V2ShelfPage`; the two remove
  commands are immediate and destructive (`library:write`), and go
  through the same execute preflight as every other command.

## V8 shelf

The `folder-janitor-v2.shelf-findings` contribution lists the most
recent scan as shelf rows: `Tiny` (`tiny-file`), `Empty` (`broken`, an
empty audio file) and `Format` (`weird-format`). Each row shows the
containing folder, size and reason, and carries one Remove verb whose
input is the exact `remove-finding` call (`{ fileIds }`). The shelf tail
is **Remove all**, which marks every sound the latest scan lists as a
shelf finding removed from the index. Both removes are destructive, so
the shared `<ExtensionShelf>` renders the inline confirmation before
invoking them.

Details and limits:

- **Latest scan only, held by the tool.** The scan result was not
  persisted before this shelf; `scan-library` and `scan-folder` now
  store the file findings they found under `latest-shelf-scan`. The
  shelf answers from that snapshot between runs; a new scan replaces
  it. Nothing re-runs a scan to render the shelf.
- **Index removal, not disk deletion.** `remove-finding` and
  `remove-all-findings` call the same `libraryMutations.markRemoved`
  operation as `remove-files`. They mark rows removed from the Library
  index and never unlink a file, so no new filesystem path or grant is
  involved. Removed sounds drop out of the stored snapshot, so a
  refreshed shelf matches the index.
- **What stays out.** Empty folders need the reviewed `delete-folders`
  plan (a shelf verb must return an immediate value), duplicates need a
  keep-one decision, and `missing-file` has nothing left to remove.
  Those findings remain in the scan report, not in the shelf.
- **No Keep.** Folder Janitor has no ignore/exclusion store today, so
  the shelf does not offer Keep; persist an ignore only when the tool
  gains one. Rows only offer Remove.
- **Snapshot shelf costs one batched lookup.** `list-shelf` resolves
  every stored finding id in one `library.getFiles` call instead of one
  `library.getFile` per id, then slices the page from the live
  findings. The shelf lists on mount and on every v2 event, so the old
  per-id loop cost one index query per stored finding on each render.
- **Bounds.** The snapshot keeps at most `MAX_SHELF_FINDINGS` (500)
  file findings; `list-shelf` returns at most 100 rows and reports the
  full live count as `total`, so the badge stays honest when the page
  is capped.

## Policies

- **Index-derived issues (no disk stat).** Duplicates (same name +
  size), empty files (`broken`), tiny files, and unusual formats come
  straight from the index — the v2 op surface has no per-file `stat`,
  and reading whole files to size them would be wrong for a scan.
- **Empty folders + missing files from the folder walk.** The bounded
  listing op walks each Library root (or the one scanned folder). A
  folder with no files and only empty subfolders is itself empty
  (matching v1). An indexed file not seen while its tree was **fully**
  walked is reported missing — never on an aborted or budget-capped
  walk, so a partial scan cannot invent false "missing" reports
  (`truncated: true` flags that case).
- **Bounds.** Up to `MAX_SCAN_RECORDS` (50,000) index records and
  `MAX_FOLDER_LISTINGS` (5,000) directory listings per scan; exceeding
  either sets `truncated`.
- **Listing cost.** The walk asks the listing op for names and kinds
  only (`withSizes: false`): it never uses byte sizes, so it does not
  pay one stat per file. The op serves a folder's pages from one
  authorized read, and every folder is still canonicalized
  (`realpath` + containment) immediately before it is read, so a
  directory swapped for a link is denied; only the Library root path is
  resolved once per walk. A folder the guards refuse (a dangling link,
  for example) still marks the whole walk incomplete, exactly as
  before: `truncated: true` and no missing-file pass.
- **Destructive deletes are contained.** `delete-folders` runs through
  the authorized delete op: the folder must sit strictly inside a
  Library root (never a root itself) and must still be empty at delete
  time (rechecked). Source grants never authorize deletion. A
  non-empty or vanished folder fails with a reason; other folders in
  the batch still process.
- **Honest settling.** Cancelling a scan settles it cancelled with no
  partial writes. Cancelling `delete-folders` stops further deletions;
  folders already removed stay removed (a completed `rmdir` has no
  partial state to roll back).

## Before/after parity

| v1 workflow | v2 behavior | Notes |
| --- | --- | --- |
| Scan Library Mess | Same, via `scan-library` (job) | Progress + cancellation; report shape is parallel arrays |
| Scan Folder Mess | Same, via `scan-folder` (folder scope) | Folder comes from the invocation, authorized via the listing op |
| Duplicate / tiny / weird-format / empty-file | Same, from index metadata | Deterministic order; no disk read |
| Empty-folder detection | Same, via the bounded listing op | v1 used recursive `fs.readdir`; v2 uses the authorized folder walk |
| Missing-file detection | Same intent, from the folder walk | v1 used `fs.stat` per file; v2 infers absence from a completed walk and suppresses on a partial walk |
| `broken` (unreadable, not-a-file) | **Partial** | v1 read each file to tell unreadable/non-file from missing; v2 reports empty files as `broken` and absent files as `missing-file`, but cannot distinguish an unreadable-but-present file (no `stat` op) — recorded limitation |
| Remove Files from Index | Same, via `remove-files` | `library:write` (v1 used `files:write`); unknown IDs reported, never fail the batch |
| Delete Empty Folders | Same, via `delete-folders` + review | v1 deleted on call; v2 requires the review stamp and rechecks containment + emptiness at delete time |
| V8 sidebar shelf (new) | Latest scan's tiny/empty/format sounds, Remove per row and Remove all | Immediate `remove-finding` / `remove-all-findings` mark index rows removed; folder deletes stay in the reviewed report |
| Settings (threshold, formats) | Same, own namespace | `folder-janitor-v2.*`; per-run input can override |
| `janitor.scan` / `library.write` / `files.delete` capabilities | Permission-only | Matches the make-pack-v2 precedent |

Explicitly unsupported / deliberately changed: distinguishing an
unreadable present file from a missing one (no `stat` op in the v2
surface); recursive folder deletion (only empty folders, one at a
time); and silent v1→v2 settings migration.

## Use it

1. Settings → Extensions → **Folder Janitor** → enable.
2. Approve the declared permissions.
3. Open the report from the Tools card (Scan & clean), Scan Library
   (palette), or Scan Folder (folder menu); review the
   report. Remove indexed files (row/bulk menu) or delete empty folders
   — deletes preview first and require confirmation.
4. After a scan, the V8 sidebar's Folder Janitor shelf shows the same
   tiny, empty and unusual-format sounds. Remove a row (inline confirm)
   or **Remove all**; both mark index rows removed.
