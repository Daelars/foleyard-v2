# Drop Rules v2

Port of the Drop Rules tool onto the v2 extension engine (D6, issue
#181). Displayed as **Drop Rules**. Bundled internal port, disabled
by default, explicit enable/disable, own settings namespace
(`drop-rules-v2.*`). The retired v1 Drop Rules' enablement and approvals
were adopted once onto this port, and its listed settings were copied
into this namespace before the v1 rows were deleted.

Control what happens when a sound leaves Foleyard: copy, rename, and
mark sounds as used.

## Layout

- `src/definition.ts` - v2 definition: id `drop-rules-v2`, six
  commands (`.preview`, `.apply`, `.prepare-drag` drop scope;
  `.open-settings`, `.list-shelf`, `.undo-drop` global), five
  settings, nine contributions
  (palette ×4, drop-menu ×3, settings ×1). Permissions:
  `library:read`, `files:read`, `files:copy`, `files:write`,
  `files:delete`, `drop:read`, `drop:modify`, `settings:read`. No
  `requiredCapabilities`.
- `src/policy.ts` — pure rename-pattern expansion (`{name}`,
  `{index}`, `{ext}`, `{format}`, `{date}`, `{time}`), sanitizing,
  in-run unique-name planning, and the `MAX_DROP_FILES` (100) bound.
- `src/handlers.ts` - preview (immediate, no side effects), apply
  (review plan in `direct` mode; copy + used report in `apply`/`job`
  modes), prepare-drag (batched staging for one drag), open-settings
  (immediate settings surface), list-shelf (bounded recent-drop
  history as a `V2ShelfPage`), undo-drop (delete one copy through the
  authorized output-delete op). No v1 imports, no direct filesystem
  access, no raw staging paths.

## Run-mode contract

- **preview** — immediate. Plans output names for the dropped Library
  IDs; unknown IDs report as missing with a reason, never silent
  empty. No side effects, no destination needed.
- **apply** — `direct` returns a review plan (file table + notices);
  `apply`/`job` copy each planned file into the destination grant
  through the authorized copy op and write `foleyard-used.json` when
  `mark-used` is on. Cancellation disposes job-owned partials and
  settles cancelled, never as a misleading success.
- **prepare-drag** — stages every sound in one drag into the staging
  grant, in input order, and returns one drag path per file. A file
  that needs no copy or rename hands back its Library path unstaged.
  A failed stage reports that file and its reason without stranding
  the rest; the desktop app falls back to the raw indexed path for
  just those files. Failures never strand files silently. When the
  rules would stage copies but the call carried no staging grant, the
  result is `needsStaging: true` with no paths: the caller mints a
  grant and retries, so a client without a grant never looks like a
  broken drag. Optional `stagingSubdirectory` names one folder inside
  the granted root, so a single session grant serves many drags and
  staged names never collide across them.
- **open-settings** - immediate. Returns the five setting IDs so the
  settings surface can open.
- **list-shelf** - immediate. Reads the bounded, persisted recent-drop
  history (newest first) and returns a `V2ShelfPage`; nothing is
  written.
- **undo-drop** - immediate. Deletes the copy one recorded drop made
  through `files.deleteOutput` while that drop's destination grant is
  still live, then removes the row. A missing/expired grant or a copy
  that is already gone fails with a reason and keeps the row.

## Policies

- **Drop payload arrives as input.** Drop-scope availability (a
  validated OS drop through the real `V2DropMenu` adapter) is enforced
  by the host; the payload itself (Library IDs + destination/staging
  grants) arrives as command input and each ID is resolved against the
  Library index at run time.
- **Never overwrite.** Planned names dedupe within the run; a
  destination collision fails that file with a reason while the rest
  still process. Unrelated destination contents are never deleted.
- **Staging is grant-scoped.** Drag-out copies land in the staging
  grant via the copy op — never a raw configured path, and only owned
  job output is ever disposed on cancellation. One grant covers one
  staging root for the app session; each drag writes into its own
  `stagingSubdirectory` folder inside that root, still authorized
  against the grant root. The app mints the grant only when a drag
  needs staging, so a disabled or unapproved Drop Rules never creates
  a directory or a grant.
- **Used report is bookkeeping.** `foleyard-used.json` is written
  through the output-text op; if a previous report already occupies
  the name, the drop still succeeds and the collision is recorded as a
  warning with a reason.
- **Bounds.** At most `MAX_DROP_FILES` (100) sounds per
  preview/apply/prepare-drag; larger drops reject with a reason instead
  of truncating silently.

## Before/after parity

| v1 workflow | v2 behavior | Notes |
| --- | --- | --- |
| Preview Drop Rules | Same, via `preview` | Planned names + missing with reasons; no side effects |
| Apply Drop Rules | Same, via `apply` + review | `direct` previews a review plan; `apply`/`job` copy through the destination grant |
| Prepare Drag | Same, via `prepare-drag` + staging grant | One batched call prepares the whole drag; per-file unstaged fast path when no copy/rename is needed |
| Configure Drop Rules | Same, via `open-settings` + settings surface | Returns the five setting IDs |
| Copy on drop | Same, own namespace | `drop-rules-v2.copy-on-drop` |
| Rename on drop + pattern | Same, own namespace | `drop-rules-v2.rename-on-drop`, `drop-rules-v2.rename-pattern` (`{name}`, `{index}`, `{ext}`, `{format}`, `{date}`, `{time}`) |
| Prepared drag folder | **Changed** | v1 took a raw staging path; v2 stages into a staging grant (grant-scoped, only owned output disposed). The setting remains as the display name for the staging grant |
| Mark used report | Same intent, via output-text op | `drop-rules-v2.mark-used`; `foleyard-used.json` in the destination; a colliding previous report warns instead of failing the run |
| Missing sources | Explicit, with reasons | v1 warned per file; v2 reports missing IDs and skips them, never silent empty |
| `drop.preview` / `drop.write` capabilities | Permission-only | Matches the make-pack-v2 precedent |
| Contributions | drop-menu (v1 surface) plus palette + settings | Resolved through the generic drop-menu adapter |

Explicitly unsupported / deliberately changed: raw-path staging
directories (grant-scoped staging instead), overwriting existing
destination files, distinguishing unreadable files (no `stat` op —
absent files report as missing), and silent v1→v2 settings migration.

## Shelf

`drop-rules-v2.shelf-drops` is the V8 sidebar shelf. Its list command is
`drop-rules-v2.list-shelf`; rows are the copies a completed `apply` made,
newest first, with the source filename as the label and a `Copied` (same
name) or `Renamed` (pattern changed the name) status word. Detail lines
show the output name, the drop time and whether the used report was
written.

- **Real data, not fake state.** History is written only after a
  successful `apply`/`job` execution, from the copies that actually
  landed. A `direct` review plan records nothing. It is bounded to 20
  entries and stored in this extension's state.
- **Delete copy.** The single verb is `drop-rules-v2.undo-drop`, declared
  destructive, so the shared inline confirm asks before it runs. It
  deletes one file inside the destination grant recorded with the drop;
  it never touches Library files, directories, or the grant root.
- **What undo cannot do.** Destination grants are in-memory and expire on
  restart, and the recorded grant ID is only a reference. Undo therefore
  works while the drop's grant is live; afterwards the row stays visible
  and the verb fails with the grant's typed reason. The row is not
  silently removed. The shared `foleyard-used.json` report is not
  rewritten either: a collision stops a later report, so deleting it
  would change another drop's record.
- **Preview tail.** The tail names the real
  `drop-rules-v2.preview` command, the same one the Drop Rules preview
  dialog runs. A shelf tail invokes a command with no input, and preview
  is `drop` scope, so the host must supply the preview dialog's
  selection/drop context (as the palette bridge does); a bare execute
  call denies with the typed drop-context reason.
- **Drag-out staging is not listed.** `prepare-drag` copies are
  short-lived staging output that the tool cleans up on its own timer,
  not user-visible drop results.

## Use it

1. Settings → Extensions → **Drop Rules** → enable.
2. Approve the declared permissions (including `files:delete`, which
   Delete copy needs).
3. Drop sounds onto the Library drop zone and pick Preview/Apply, or
   run Prepare Drag from the palette with a staging grant.
