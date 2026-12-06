# Foleyard 0.2.0 — V8 redesign

Foleyard 0.2.0 replaces the workspace surface with the V8 design and lands
the work behind it: the shell, library, player, dossier, organize view,
command palette, settings, the seven bundled tools, the v2 extension
runtime, the SQLite schema and the release pipeline — 210 commits of
redesign and platform work.

Nothing in this release changes where your files live or what the library
means. Existing databases are upgraded in place (schema 3) and are copied
before the upgrade runs.

## What you will notice

- **A rebuilt workspace.** The window is now a title bar and a
  places/sidebar column beside a library column and a right-hand column
  that holds the dossier and the player. The canvas is a single dark
  tone, type is Inter and JetBrains Mono, and the palette, menus, dialogs,
  toasts and settings all follow the same grammar.
- **A library column that reads like a table.** Rows carry artwork, tags,
  format and duration; the header states the scope's real file count and
  the folder being browsed; the column resizes from its split rail.
  Folder rows, the All-files toggle, row and folder menus, inline removal
  confirmation and a bulk pill in the player slot replace the old
  toolbar.
- **A player that grows out of its pill.** The transport starts as a pill
  and opens into the deck on the stage, with the bulk actions riding in
  the same chip grammar. Toasts sit one line above whichever pill is up.
- **A dossier pane per file.** The selected sound gets a sleeve, tag and
  metadata panels, and an analysis workbench that shows peak, true peak
  and gated LUFS when a measurement exists and a "measure" action when it
  does not. It never prints a guessed value. Saved in/out regions are
  persisted per file, the gain toggle previews a loudness-matched readout
  without writing anything back, and the blind A/B comparison hides which
  slot is which.
- **An organize view with real list semantics.** Header, filter and rows
  are V8, tags can be merged with retired names resolving to the
  surviving tag, and counts come from the database rather than from the
  page.
- **A command palette with the dialogs behind it.** Palette entries route
  to the same Make Pack and Drop Rules dialogs as the tools, and bound
  keys are shown with each command.
- **A settings dialog with tabs.** About, Appearance, Library, Metadata,
  Extensions and Shortcuts are separate surfaces; extension approval
  details live inside Extensions rather than on their own page. First run
  is shown inline in the empty main area instead of as a separate page.

## Tools and extensions

The seven bundled tools are v2-only and ship disabled: Sound Shelf, Make
Pack, Smart Collections, Folder Janitor, Library Gatherer, Drop Rules and
Auto Tag. Each one now has a shelf in the sidebar once enabled: Sound
Shelf with play and unshelve verbs, Make Pack with finished packs, Smart
Collections with counts and delete, Folder Janitor findings, Library
Gatherer source folders, Drop Rules recent drops with a real delete-copy
undo, and Auto Tag candidates with accept and reject. Enabling a tool and
approving its declared permissions are still two separate steps; disabling
rejects new work, cancels live jobs and removes its UI after owned work
settles.

The version 1 extension system is gone. Its packages, app surface,
component tree and remaining dev-only prototype routes were removed, and
version 1 documentation was retired from the shipped docs set.

## Under the hood

- **Schema 3** adds `file_analysis` (peak, true peak and gated LUFS cache
  keyed by source identity) and `file_regions` (saved in/out regions).
  Measurements are computed from decoded audio in a background route and
  cached with the source's size and mtime, so a changed file is measured
  again.
- **Paging** moved from deep `OFFSET` to keyset cursors, and browse
  indexes cover duration sort and directory navigation.
- **Filename search** is backed by an FTS5 trigram index with the `LIKE`
  fallback for short or non-ASCII queries.
- **Sustained load** work: batched similarity reads, batched tag and job
  writes, an active-files index for extension library paging, bounded
  waveform work, a tuned SQLite connection with a bounded prepared
  statement cache, and one v2 event bus per process.
- **Docs** now come from a single registry (`docs/manifest.json`) with CI
  checks for links, identity and staged output; build provenance is
  written after the production build, and the release cycle is one
  command with one version source.

## Upgrading from 0.1.8

- Your library, settings, Collections and tags are kept. Opening 0.2.0
  copies the database first (see "Database safety" below) and then adds
  the schema 3 tables in place.
- Version 1 extensions no longer load. Re-enable the v2 tool you used and
  approve its permissions in Settings → Extensions.
- Semantic Auto Tagging is opt-in and downloads model weights on first
  use; without it, Auto Tag stays on deterministic rules.

## Database safety

- **A copy is taken before every migration.** A file-backed database is
  copied with `VACUUM INTO` to `foleyard.sqlite.bak-<timestamp>-<version>`
  beside the database, including rows still in the WAL. The newest three
  copies are kept. If the copy cannot be written, the migration does not
  run.
- **An older build refuses a newer database.** If the migration ledger
  records a schema newer than the build implements, Foleyard refuses to
  open or migrate it and says which version it supports. Nothing is
  written, so installing the newer build again recovers the library.

## Known limitations

- The expected-failure ledger in `docs/expected-failures.md` still lists
  known library-correctness gaps (for example Collection-branch counts
  disagreeing with the main list). They are tracked, not fixed here.
- Filename search is substring-only; there is no semantic ranking.
- The analysis workbench shows a request action rather than a value until
  a measurement exists; nothing is estimated client-side.

Full guides ship with the app and are indexed in `docs/index.md`.
