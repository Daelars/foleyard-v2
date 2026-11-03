# Sound Shelf v2

Port of the Sound Shelf tool onto the v2 extension engine (S2, issue
#177). Displayed as **Sound Shelf**. Bundled internal port, disabled
by default, explicit enable/disable, own settings namespace
(`sound-shelf-v2.*`). The retired v1 Sound Shelf's enablement and
approvals were adopted once onto this port; its contents moved from
`extension:sound-shelf:items` to `v2shelf:sound-shelf-v2` on first boot
when the v2 shelf was empty, and the v1 row was deleted.

A short-term scratchpad of Library sounds while searching — explicit
add/remove/clear/list. Not favorites, not a smart Collection.

## Layout

- `src/definition.ts` — v2 definition: id `sound-shelf-v2`, seven
  commands (`.add-selected`, `.remove-selected`, `.clear`, `.list`,
  `.list-shelf`, `.play`, `.unshelve`), no settings, nine
  contributions (palette ×4, file-context-menu ×2, selection-actions,
  sidebar, shelf). One permission: `library:read` (matching
  v1). No `requiredCapabilities`: the host exposes its derived capability set and these commands need none of the desktop-only ones.
- `src/handlers.ts` — command handlers. Every effect runs through the
  v2 shelf op (E1 #176). No v1 imports, no direct storage access, no
  favorites and no Collections.

## V8 sidebar shelf

`sound-shelf-v2.shelf` is the V8 sidebar shelf contribution (rendered by
`ExtensionShelf`; the sidebar branch owns the mount). Its list command
`sound-shelf-v2.list-shelf` returns a `V2ShelfPage` of the shelved
sounds as rows: the real Library filename as the label, the duration in
the right slot, and Folder/Format detail lines. Every row carries the
verb input explicitly:

- **Play** → `sound-shelf-v2.play` resolves the row's Library sound and
  returns `{ fileId, filename }`. Playback is renderer-owned
  (`playback.preview`), so the shell routes this command to the
  transport instead of playing from the server.
- **Unshelve** → `sound-shelf-v2.unshelve` removes exactly that row.
- **Clear shelf** → `sound-shelf-v2.clear`, the destructive tail verb
  behind the shared inline confirm.

`total` is the repaired shelf size, so the badge and "Show N more" agree
even when `limit` caps the rows. Disabled or unapproved extensions
contribute no shelf, and every verb rechecks enablement, approvals and
`library:read` at execution.

## Run-mode contract

All seven commands settle immediately (`immediate` outcome): there is no
destructive filesystem effect to review, so no plan/grant/job machinery
is involved. `add`/`remove` read the selected sounds from the
invocation; `clear`/`list`/`list-shelf`/`play`/`unshelve` are global.

## Policies

- **Index-backed store.** The shelf holds Library index IDs. `add`
  validates every ID against the index before writing — an ID outside
  the index rejects the whole call and nothing is stored.
- **Self-repair on read.** `list` prunes IDs that left the Library
  index (removed or unknown) and writes the repaired list back, so the
  scratchpad never accumulates dead entries. The pruned IDs are
  reported as `repaired`. Repair is one batched liveness read for the
  whole shelf, not a lookup per stored id, and `list-shelf` resolves
  rows only for the visible page.
- **Persist before notify.** The op commits the row first and emits
  `state-changed` afterwards, so a subscriber that re-reads on receipt
  always observes the triggering change.
- **Per-extension isolation.** The store keys rows per extension ID, so
  one extension can never read or write another's scratchpad.
- **Dedupe.** Re-adding an already-shelved sound is a no-op for that ID
  (`added` counts only new entries); the shelf never doubles an entry.
- **Limits.** 2,000 IDs per shelf (`V2_MAX_SHELF_IDS`), rejected before
  any write.
- **Permissions first.** Every command checks `library:read` before
  touching the store; an unauthorized handler stays confined.

## Before/after parity

| v1 workflow | v2 behavior | Notes |
| --- | --- | --- |
| Add to Shelf (selection) | Same, via `add-selected` (selection scope) | IDs deduped; removed records reject at preflight before writing |
| Remove from Shelf (selection) | Same, via `remove-selected` | Reports removed count and remaining total |
| Clear Shelf | Same, via `clear` | Now behind `library:read` (v1 `clear` skipped the permission check — **fixed**) |
| List Shelf | Same, via `list`, plus read-time repair | v1 returned raw IDs including dead entries; v2 prunes and reports them |
| V8 sidebar shelf | `sound-shelf-v2.shelf` over `list-shelf`; Play, Unshelve, Clear shelf | Play is a renderer-owned audition; Clear is destructive and confirms inline |
| In-memory store | **Persisted** in the `settings` table (`v2shelf:sound-shelf-v2`) | v1 store was ephemeral per host instance and lost on reload — **fixed**; no new migration |
| `shelf.read`/`shelf.write` capabilities | Permission-only (`library:read`) | Matches the make-pack-v2 precedent; the host exposes its derived capability set and these commands need none of the desktop-only ones |
| Contributions | context-menu + sidebar (v1 surfaces) plus palette + bulk bar and the V8 shelf | Resolved through the generic v2 contribution points |
| Result shape | `{ added, removed, total }` / `{ ids, repaired, total }` / `V2ShelfPage` | Validated against the command result or shelf-page contract |

Explicitly unsupported: shelving more than 2,000 sounds in one shelf.

## Use it

1. Settings → Extensions → **Sound Shelf** → enable.
2. Approve the declared permission (`library:read`).
3. Pick sounds, then Add to Shelf from the row menu, bulk bar, or
   palette. Open the Shelf from the sidebar; Remove or Clear as needed.
