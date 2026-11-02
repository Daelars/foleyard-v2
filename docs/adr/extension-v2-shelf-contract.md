# Extension v2 shelf contract

Date: 2026-11-02. Status: accepted. Context: V8 redesign, sidebar shelves.

## Decision

Extension API version 2 gains an additive `shelf` contribution. It is a
list contract over commands, not a second action channel:

- The contribution's `commandId` is a list command. Its immediate result
  is a `V2ShelfPage` (rows, optional status/value, detail lines, verbs,
  optional `total`). The host validates the page against the declared
  verb IDs before any renderer sees it, failing with `result-invalid`.
- `shelf.verbs` is the whitelist of verb commands a row may reference;
  `shelf.tail` is an optional whole-shelf verb; `shelf.visibleRows`
  defaults to 3 and is capped at 20.
- A row verb names a declared command plus the exact `input` to send.
  Invocation is `POST /api/extensions-v2/execute`, so ownership,
  enablement, approvals, capabilities, availability and grants are
  rechecked by the existing preflight. There is no shelf-specific
  bypass and no new permission.
- `destructive` on a declared verb (or the command's own flag) drives
  the shared inline confirmation. The renderer never opens a dialog to
  confirm a shelf verb.
- The badge count is the page `total` (else the returned row count).
  The running pip comes from a new per-extension rollup over the
  existing bounded v2 job history
  (`V2JobManager.listJobsByExtension`, `GET /api/extensions-v2/jobs/summary`).
- Refresh uses the existing typed event contracts. Renderers receive
  them over `GET /api/extensions-v2/events` (server-sent events) and
  reread the list command; an event is never shelf state.

The contract is additive within API version 2: existing definitions,
catalogs, and contributions remain valid, and `apiVersion` stays `2`.

## Consequences

- Rows are data only. Definitions carry no React, icons as components,
  or executable renderer code; `V2ShelfVerbIcon` is a closed name
  vocabulary the renderer maps to its own icons.
- A shelf's data and verbs are bounded (100 rows, 12 lines per row,
  8 verbs per row, 4 KiB verb input), so a malformed or hostile page
  cannot grow the renderer without limit.
- `total` lets an extension cap its page without lying about the badge;
  "Show N more" reveals the rows the page returned.
- The legacy `sidebar` contribution remains a command reference and is
  untouched. The V8 sidebar mounts `shelf` contributions with
  `<ExtensionShelf>`; the legacy extension rail keeps rendering
  `sidebar` panels.
- Auto Tag v2 is the reference shelf: `auto-tag-v2.shelf-candidates`
  lists pending candidates; Accept is `auto-tag-v2.promote-candidate`
  and Reject is `auto-tag-v2.dismiss-candidate`. There is no snooze.
- Folder Janitor v2 is the destructive reference:
  `folder-janitor-v2.shelf-findings` lists the latest scan's file
  findings; Remove is `folder-janitor-v2.remove-finding` and the tail
  Remove all is `folder-janitor-v2.remove-all-findings`. Both mark
  Library index rows removed through `library:write`; reviewed folder
  deletes stay out of the shelf because verbs return immediate values.

## Alternatives considered

- A separate `shelves` definition field: rejected because it would
  bypass the catalog contribution, availability, and stable-key
  contracts every other UI point shares.
- A shelf-only execution route: rejected; it would duplicate preflight
  and risk a permission bypass.
- Per-row command labels/destructive flags in result data: rejected in
  favor of a declared verb table, so labels and confirmation policy are
  validated at registration and cannot drift per row.
