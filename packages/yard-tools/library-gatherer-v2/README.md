# Library Gatherer v2

Port of the Library Gatherer tool onto the v2 extension engine (G5, issue
#180). Displayed as **Library Gatherer**. Bundled internal port,
disabled by default, explicit enable/disable, own settings namespace
(`library-gatherer-v2.*`). The retired v1 Library Gatherer's enablement
and approvals were adopted once onto this port, and its listed settings
were copied into this namespace before the v1 rows were deleted.

Pull sounds from scattered folders, drives, packs, and project folders
into one main Foleyard library.

## Layout

- `src/definition.ts` — v2 definition: id `library-gatherer-v2`, four
  commands (`.preview-gather`, `.gather`, `.list-shelf`,
  `.dismiss-source`, global scope), two settings, four contributions
  (palette ×2, settings, shelf). Permissions: `library:read`,
  `library:write`, `files:read`, `files:copy`, `settings:read`,
  `settings:write`. No `requiredCapabilities`.
- `src/policy.ts` — pure gather policy: audio-extension matching, flat
  output-name planning with folder-name prefixing and case-insensitive
  dedupe (`name.ext`, `name 2.ext`, …), shelf display helpers, and the
  parallel-array result shape. No services, no filesystem, no v1
  imports.
- `src/handlers.ts` — `preview-gather` (bounded source walk, no side
  effects), `gather` (source-copy op + library-mutation insert, job
  with progress and cancellation), and the shelf pair `list-shelf` /
  `dismiss-source`. No v1 imports, no direct filesystem imports, no
  recursive copy.

## Run-mode contract

- **preview-gather** — immediate. Lists readable source grants
  (bounded, cancellable), filters audio files, and plans flat output
  names. No side effects, no destination needed.
- **gather** — job (also runs in `direct` execute with progress/cancel
  as no-ops). Copies each planned file into the destination grant
  through the source-copy op (never overwrites: an existing name is
  skipped or fails with a reason, per `skip-duplicates`) and inserts
  index records via the library-mutation op. Cancellation disposes
  job-owned copies and settles honestly.
- **list-shelf** — immediate. Reads the folders recorded by the latest
  preview/gather walk from this extension's state and returns a
  `V2ShelfPage` (one row per source folder, with a Gather and a
  Dismiss verb). No walk, no writes, no grants needed to list.
- **dismiss-source** — immediate. Hides one folder from the shelf for
  the scan it came from; a newer scan records a newer timestamp and the
  folder returns. Nothing on disk changes.

## Policies

- **Sources are readable grants.** External folders arrive as source
  grants (E1 #176); expired or foreign grants deny with a reason.
- **Bounds.** Up to `MAX_SOURCE_LISTINGS` (5,000) directory listings per
  preview/gather walk and `MAX_GATHER_FILES` (500) files copied per
  gather; exceeding either sets `truncated` with a reason.
- **Flat destination.** The copy op forbids path separators, so v2
  gathers into one flat folder — grouping shows up in the name
  (`<folder> - <file>`) when `preserve-folder-names` is on, not as a
  subfolder.
- **Conflicts fail with reasons, never overwrite.** Planned names
  dedupe case-insensitively within the run; destination collisions
  skip (when `skip-duplicates`) or fail with a reason.
- **Listing cost.** The source walk asks the folder-listing op for byte
  sizes (`withSizes`) because the preview reports each file's size; the
  op fills them with a bounded stat fan-out. One authorized listing per
  folder is reused across the walk's pages, so a 10k-file folder is
  read and sized once instead of once per 500-entry page.

## Shelf (`library-gatherer-v2.shelf-sources`)

The shelf lists the source folders that the **latest real scan** found,
one row per grant root: path label, audio-file count, and detail lines
for the destination, folder-name policy, size, duplicate skips, and
scan time.

- **Where rows come from.** The tool has no persistent folder watcher
  and source grants expire on restart, so the shelf cannot discover
  folders on its own. Every `preview-gather` and `gather` walk records
  what it actually saw (canonical root path, grant id, audio count,
  size) in the extension's `latest-source-scan` state; `list-shelf`
  reads that. Preview merges newly scanned folders with previously
  known ones; a gather removes the folders whose files all landed or
  were already present as duplicates. This is the "latest run held by
  the tool" rule, not a fixture.
- **Gather.** The row verb is the real `.gather` command with that
  folder's source grant. A shelf verb cannot open the desktop folder
  picker, so the verb reuses the **last destination grant** a gather
  actually wrote to. Before the first gather there is no destination:
  the row still offers Gather, and the command reports that a
  destination must be chosen in the Library Gatherer dialog. Grants are
  session-scoped, so after a restart the reused grant is gone and the
  command asks for a new destination. The verb is declared
  `destructive` so the shared renderer shows the inline confirmation;
  the contract's confirmation text is the declared label ("Gather"),
  not a per-row "Copy N" — the count is the row's status. Shelf verbs
  invoke the execute path, so this run is direct (progress and cancel
  are no-ops); use the dialog's **Gather into library** button when a
  large copy should run as a cancellable background job.
- **Dismiss.** `dismiss-source` persists
  `{ path, dismissedAt }` in the extension's `dismissed-sources` state
  and hides the row for that scan. A later scan has a newer
  `scannedAt`, so the folder reappears: dismissal is a "not this scan"
  action, not an uninspectable permanent block.
- **Enabled and approved only.** The shelf contribution resolves
  through the shared availability evaluator, so it mounts only while
  the extension is enabled and every declared permission is approved.

## Before/after parity

| v1 workflow | v2 behavior | Notes |
| --- | --- | --- |
| Preview gather | Same, via `preview-gather` | Bounded walk, audio filter, planned names; no side effects |
| Gather into library | Same, via `gather` + destination grant | Source-copy op + library-mutation insert; job with progress + cancellation |
| Source folders | Readable source grants | v1 took raw paths; v2 requires authorized grants (expired/foreign deny) |
| Preserve folder names | Same, own namespace | `library-gatherer-v2.preserve-folder-names`; flat prefix, not subfolders |
| Skip duplicates | Same, own namespace | `library-gatherer-v2.skip-duplicates`; collisions skip or fail with reason, never overwrite |
| Audio extensions | Same set | wav, aif/aiff, mp3, flac, ogg, m4a, aac |
| `gather.preview` / `gather.write` capabilities | Permission-only | Matches the make-pack-v2 precedent |

Explicitly unsupported / deliberately changed: raw-path sources (grants
required), recursive folder-structure output (flat destination with
name prefixes), overwriting existing destination files, silent v1→v2
settings migration, a background folder watcher, a "new since last
scan" diff (the row count is every audio file the latest walk would
gather), and a per-row "Copy N" confirmation label (the shelf contract
confirms with the declared verb label).

## Use it

1. Settings → Extensions → **Library Gatherer** → enable.
2. Approve the declared permissions.
3. Open the Tools card (Gather) or run Preview Library Gather
   (palette) with source grants, then Gather Library with a
   destination grant.
4. The Sources shelf then lists the folders that scan found. Run a row's
   Gather verb to reuse the last destination, or Dismiss it for that
   scan.
