# Dossier

> Feature status: shipped
> Contract: internal
> Owner: `src/app/(variant-i)/components/dossier/dossier-pane.tsx`
> Applies to: docs manifest ID (`dossier`); the root workspace (`/`)

## What it does

The Dossier is the file detail pane for the selected library row. It opens
beside the table when selection changes and uses the V8 redesign's v4
"variant C (Mixed)" layout: a tone sleeve carrying the filename, waveform and
technical spec, then full-width panels for tags, collection placement,
similar sounds and file actions.

Every value comes from shipped data. The pane adds no fixture state and no
second source of truth.

## Responsibilities and boundaries

- Reads file identity and technical fields from `/api/files`: filename, path,
  format, duration, sample rate, channels, bit depth and size.
- Reads and edits database tags through the existing file-tag API
  (`setFileTag`). Adding a tag attaches an existing tag; the pane never
  creates one and never writes embedded file tags.
- Shows regular-collection membership as reported by `/api/files`
  (`collections`), not a client-side guess.
- Shows similar sounds by invoking the existing
  `auto-tag-v2.find-similar` command, the same command behind the row menu's
  Find similar item. The panel is absent when Auto Tag is disabled; an
  unavailable analysis store renders its reason.
- Renders file actions from the resolved `file-context-menu` contributions.
  Removing from the library arms the shared inline confirm
  (`ConfirmInline`) before the existing removal handler runs.
- The analysis workbench — peak/LUFS readout, saved regions, gain and blind
  A/B — is out of scope here. The pane exposes empty-safe `slots` for those
  sections; see Contracts.

## Runtime behavior

`useSelection` already owns the selected file. The workspace mounts the pane
for a non-null selection; closing it clears the selection. Playback uses the
existing player ref; waveform peaks use the existing `useWaveformPeaks`
client hook and render at the pane's width.

The pane renders on large viewports (`lg` and up). Smaller viewports keep the
table and the bottom player, which already expose the file.

## Contracts

Internal `DossierPaneProps` and `DossierSlots` in
`dossier-pane.tsx`. The analysis branch plugs into three optional slots:

- `slots.levels` — peak and LUFS readout, under the sleeve.
- `slots.regions` — saved regions list, under the level readout.
- `slots.compare` — compare / blind A-B section, above similar sounds.

Each slot is a `ReactNode`. Omitting it renders nothing (no empty wrapper and
no placeholder text), so the pane is complete without the analysis branch.

## Failure behavior and limitations

- Missing metadata fields are omitted from the spec line; nothing is
  invented.
- A similar-sounds failure renders the command's reason or a short
  unavailable line, never a fake match list.
- Adding a tag only attaches a tag that already exists in the library. There
  is no embedded-tag writing API by design (`docs/metadata.md`).
- Collection membership is read-only in the pane. Collections are edited in
  Organize and Settings, and files are filed from the player.
- The pane does not currently show Sound Shelf placement; shelf membership is
  an extension-owned list.

## Source map (real file paths)

- `src/app/(variant-i)/components/dossier/dossier-pane.tsx` — pane, slots, actions
- `src/app/(variant-i)/components/dossier/dossier.css` — sleeve and panel styles
- `src/app/(variant-i)/components/dossier/similar.ts` — find-similar envelope parser
- `src/app/api/files/route.ts` — file page plus tags and collection membership
- `src/lib/database/collection-repository.ts` — `getCollectionsForFiles`
- `src/app/library/use-library-files.ts` — tag attach/detach and removal
- `src/components/AudioPlayer/use-waveform-peaks.ts` — peak fetching

## Related documentation

- `docs/library.md` — file records and browsing
- `docs/metadata.md` — technical metadata and the no-tag-writing rule
- `docs/playback.md` — waveform peaks and streaming
- `docs/collections.md` — collections, tags and favorites
