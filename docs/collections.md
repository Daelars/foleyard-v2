# Collections

> Feature status: shipped
> Contract: internal
> Owner: `src/lib/database/collection-repository.ts` + `src/app/library/use-collections.ts`
> Applies to: docs manifest ID (`collections`); development checkout when unbuilt

## What it does

Organizes Audio files into named Collections (regular with explicit
membership, smart with saved filter criteria), plus tags, favorites, and
the Sound Shelf — a bundled extension surface distinct from Collections.

## Responsibilities and boundaries

- Regular Collection: explicit `fileCollections` membership rows managed
  by the user. Smart Collection: a saved `{ q }` filter
  (`extractSmartQuery` in `src/lib/smart-collection-filter.ts`) evaluated
  at read time; conversion between them is unchunked and non-atomic
  (finding B09).
- Tags are named labels on files (`fileTags`); favorites are a boolean on
  the file row (`isFavorite`, toggled via `toggleFavorite`/`setFavorites`).
  Renaming a tag retires the old name as an alias (`tagAliases`), and
  merging moves every attachment and alias into the target before deleting
  the source. Aliases resolve for extensions that write tags by name.
- Sound Shelf is a bundled yard-tools v2 extension
  (`packages/yard-tools/sound-shelf-v2/`, store `v2shelf:sound-shelf-v2`
  in `src/lib/extensions-v2/shelf.ts`), not a Collection type: it
  stages working sets with its own store and events. Do not conflate them.
  Its V8 sidebar shelf (`sound-shelf-v2.shelf`) lists the shelved sounds
  with Play and Unshelve row verbs plus a destructive Clear shelf tail;
  every verb runs through the normal v2 command preflight.
- Collection terminology throughout; "playlist" is avoided per domain language.

## Runtime behavior

`POST/GET /api/collections` and `GET /api/tags` serve the organization
surface (`src/app/api/collections/route.ts`, `src/app/api/tags/route.ts`).
The Organize view (`view:organize`) lists tags and Collections over those
routes: create, rename, colour, merge tags, edits a smart Collection's
saved `{ q }` filter, converts it to regular, deletes. `GET /api/tags`
carries each tag's attached-sound count and retired names, and
`PATCH /api/tags` accepts `mergeInto` as well as `name` and `color`.
Persistence lives in `src/lib/database/collection-repository.ts` and
`src/lib/database/tag-repository.ts`, implementing the `yard-core`
`CollectionRepository` / `TagRepository` contracts
(`packages/yard-core/src/repositories/*`, services in
`packages/yard-core/src/services/organization/*`). Client state is held in
`src/app/library/use-collections.ts` (Collections), `src/app/library/use-tags.ts`
(tags), `src/app/library/use-favorites.ts` (favorites),
`src/app/library/use-library-organization.ts` (combined organizing surface),
and `src/app/library/use-shelf-v2.ts` (Sound Shelf). Smart counts are derived
in `src/app/library/smart-collection-counts.ts`; bulk operations in
`src/app/library/use-bulk-actions.ts`. The smart-collections-v2 tool
(`packages/yard-tools/smart-collections-v2/`) assists criteria workflows;
its save-search replaces the retired v1 tool. The V8 sidebar shelf
(`smart-collections-v2.shelf-collections`) lists saved smart Collections
with their real matching-file counts and stored `{ q }` criteria. The
shelf resolves the whole rendered page with one batched count
(`countSmartMany`: one criteria read plus one filename count per distinct
query), so identical saved searches share a count and a shelf mount no
longer costs two statements per Collection; Delete is
`smart-collections-v2.delete-collection` through the same v2
permission preflight. Deleting a Collection removes membership rows,
never audio files (see the limitations below).

## Contracts

- Internal repository contracts: `CollectionRepository`, `TagRepository`,
  `FavoriteRepository` in `packages/yard-core/src/repositories/*`;
  organization services (`collection-service`, `tag-service`,
  `favorite-service`) in `packages/yard-core/src/services/organization/*`.
- Smart filter JSON: `{ q?: string }`; invalid JSON or blank `q` yields null
  (no filter). No public/stable API beyond the app routes.

## Failure behavior and limitations

- B03 (expected-to-fail, #137): collection-branch counts disagree with
  the file list — smart/Collection counts are untrusted.
- B09 (expected-to-fail, #137): smart conversion is unchunked and
  non-atomic — large conversions can partially apply.
- B02 (expected-to-fail, #136): distinct recordings can inherit tags.
- B04 (expected-to-fail, #140): a late tag failure can erase a newer edit.
- Deleting a Collection removes membership rows, never audio files (file
  deletion is a separate destructive path — see `docs/filesystem.md`).

## Source map (real file paths)

- `src/lib/database/collection-repository.ts` — Collection persistence
- `src/lib/database/tag-repository.ts` — tag persistence, aliases, merge, counts
- `src/app/api/collections/route.ts`, `src/app/api/tags/route.ts` — route surface
- `src/app/(v8-redesign)/components/organize.tsx` — Organize view
  (`view:organize`) and its V8 stylesheet; props in
  `src/components/organize/types.ts`
- `src/app/library/use-collections.ts`, `src/app/library/use-tags.ts`,
  `src/app/library/use-favorites.ts`, `src/app/library/use-library-organization.ts`,
  `src/app/library/use-bulk-actions.ts`, `src/app/library/smart-collection-counts.ts`,
  `src/app/library/use-shelf-v2.ts` — client state
- `src/lib/smart-collection-filter.ts` — `extractSmartQuery`
- `packages/yard-core/src/repositories/collection-repository.ts`,
  `tag-repository.ts`, `favorite-repository.ts` — contracts
- `packages/yard-core/src/services/organization/*` — organization services
- `packages/yard-tools/sound-shelf-v2/` — Sound Shelf bundled extension
- `src/lib/extensions-v2/shelf.ts`, `src/lib/shelf-events.ts` —
  shelf store and events
- `packages/yard-tools/smart-collections-v2/` — criteria workflow tool

## Examples

No runnable example covers Collections; the v2 extension examples live
under `examples/extensions-v2/`.

## Related documentation

- `docs/search.md` — predicates smart Collections reuse
- `docs/metadata.md` — Settings Metadata tab management
- `docs/library.md` — file identity underneath membership rows
- `docs/filesystem.md` — destructive file deletion vs Collection removal
