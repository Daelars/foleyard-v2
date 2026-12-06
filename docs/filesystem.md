# Filesystem

> Feature status: shipped (Drop Rules grant bypass fix shipped)
> Contract: internal
> Owner: `src/lib/filesystem-boundary.ts`
> Applies to: docs manifest ID (`filesystem`); development checkout when unbuilt

## What it does

Confines every filesystem touch to configured Library roots (reads) and
explicit session grants (writes): root resolution, readable/writable path
checks, destination grant scoping, permanent deletion, and drag-staging
rules. The design authority is `docs/adr/filesystem-access.md`.

## Responsibilities and boundaries

- Library reads resolve canonical paths under Library roots via
  `resolveExistingPathWithinRoots` (realpath both sides, `path.relative`
  containment, junction escapes rejected).
- Extension/tool output paths resolve against session grants
  (`registerGrant` → opaque token; `resolveWritablePath` walks existing
  ancestors before appending new segments). Grants expire on restart.
- The folder-grant endpoint additionally authenticates the desktop process
  with a startup-shared secret; the app otherwise keeps its
  unauthenticated loopback-server trust model. Checks are not atomic
  against another local process swapping directories between validation
  and use.
- No external storage providers or public SDK: all paths are local.

## Runtime behavior

Readable: `resolveReadablePath` (alias of `resolveExistingPathWithinRoots`)
gates `/api/audio`, `/api/waveform`, and permanent-delete prechecks
against `getLibraryRoots()`. Writable: `resolveWritablePath(candidate,
grantToken)` rejects unknown tokens, then resolves every existing
ancestor before accepting new output segments. `POST /api/desktop/grants`
issues grants via the desktop picker; Gatherer and Make Pack destinations
must present the token. For drag-out the desktop app grants Drop Rules its
own temp staging root (`foleyard-drag-staging`) once per session, and each
drag writes into its own `drag-*` subfolder under that granted root; staged
copies land there and the app sweeps folders older than 24 h when a later
drag stages (a folder a drag is using, links, anything without the `drag-`
prefix, and anything outside that root stay). Only a drag that needs
staging mints the grant: a disabled or unapproved Drop Rules creates no
directory and no grant. Desktop reveal
uses server grants. Permanent deletion (`deleteFiles` with
`permanent: true`) requires an indexed file inside a Library root and disposes
of its bytes through `src/lib/files/disposal.ts`: the packaged desktop runtime
installs Electron's `shell.trashItem` for the bundled server, so files land in
the OS Recycle Bin / Trash, and every other runtime falls back to unlinking.
The DELETE response reports `trashed` and `unlinked` ids separately so the UI
can say which files are recoverable. Janitor folder deletion rechecks
containment and emptiness immediately before removing the folder.

## v2 grants and operation services beside it

v2 reuses the same grant shape through its own storage
(`src/lib/extensions-v2/filesystem.ts`, `V2GrantStore` in core):
`POST /api/extensions-v2/grants` bridges a renderer-picked folder
into a per-extension grant ID; handlers consume the ID, never the
token. Readable Library roots and writable destination grants stay
distinct; missing, expired, or foreign grants deny. Operation
services authorize the actual call, including derived output and
temporary paths, and job-owned cleanup removes only the current
job's resources. The Library Gatherer shelf lists folders from its
latest real scan and reuses the last destination grant for its Gather
verb; that grant still expires on restart, so the shelf asks for a
fresh destination rather than writing without one. `files.deleteOutput`
deletes one file the extension wrote into a live destination grant (a
single name resolved inside the grant root, never a Library file,
directory, or the root itself) and requires `files:delete`; Drop Rules'
undo uses it to delete a drop's copy. The B12 manifest-sidecar class is
fixed by construction (the manifest travels as an in-memory archive
entry, never a predictable dot-tmp file), and the fix is pinned by the
Make Pack integration suite instead of an expected-failure entry.

## Contracts

- Internal: `resolveExistingPathWithinRoots`, `resolveReadablePath`,
  `registerGrant`, `resolveWritablePath` in
  `src/lib/filesystem-boundary.ts`. Grant tokens are opaque, single-app,
  in-memory session secrets — not persisted, not shareable across restarts.

## Failure behavior and limitations

- Destructive outcomes: permanent delete moves files to the OS Recycle Bin /
  Trash when the runtime provides one (packaged desktop does) and otherwise
  unlinks them, which is unrecoverable except from backup. The DELETE response
  separates `trashed` from `unlinked` ids; a refused trash call fails the file
  instead of escalating to unlink. Soft removal (`removedAt`) is the default;
  only explicit permanent delete touches disk bytes.
- Drop Rules "apply now" requires a grant: a write with no writable path
  is rejected via `resolveDropRuleCommand` (finding E04, #135; fixed and
  removed from the ledger).
- Host-enforced service permissions (`guardHostServices`): unpermitted
  `files.markRemoved`/collection/tag/favorite mutations and
  `resolveWritablePath` deny with permission-denied even when the
  extension omits `require()` (finding E01, #135; fixed and removed from
  the ledger). Bundled code is trusted and not sandboxed against direct
  Node imports.
- Export no longer deletes a manifest sidecar (finding B12, #136; fixed
  and removed from the ledger).
- Time-of-check/time-of-use: validation and use are separate steps; a
  hostile local process can replace directories between them.

## Source map (real file paths)

- `src/lib/filesystem-boundary.ts` — grants, readable/writable resolution
- `src/lib/files/delete-files.ts` — soft removal + permanent disposal
- `src/lib/files/disposal.ts` — Recycle Bin / Trash port with unlink fallback
- `src/app/api/desktop/grants/route.ts` — grant issuance
- `src/app/api/desktop/file/route.ts`, `src/app/api/desktop/path/route.ts` —
  desktop file/path surface
- `src/app/api/directories/route.ts` — directory browsing
- `src/lib/directory-navigation.ts` — navigation helpers
- `packages/yard-tools/drop-rules-v2/` — Drop Rules staging + apply-now grant flow
- `packages/yard-tools/folder-janitor-v2/` — Janitor deletion rechecks
- `packages/yard-tools/library-gatherer-v2/`, `packages/yard-tools/make-pack-v2/` —
  grant-scoped destinations
- `docs/adr/filesystem-access.md` — design authority for this guide

## Examples

The runnable-in-repository examples are `core/query-library` and
`extensions-v2/minimal`. Grant flows are otherwise exercised through
the desktop picker and the routes above in a development checkout.

## Related documentation

- `docs/adr/filesystem-access.md` — ADR this guide implements
- `docs/library.md` — roots and removal semantics
- `docs/scanning.md` — root validation and discovery
- `docs/development.md` — expected-failures ledger (8 live entries)
