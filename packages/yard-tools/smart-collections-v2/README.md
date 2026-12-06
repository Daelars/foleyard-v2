# Smart Collections v2

Port of the Smart Collections tool onto the v2 extension engine (C3,
issue #178). Displayed as **Smart Collections**. Bundled internal
port, disabled by default, explicit enable/disable, own settings
namespace (`smart-collections-v2.*`). The retired v1 Smart Collections'
enablement and approvals were adopted once onto this port; saved
searches share the collections table, so adopted Collections read the
same.

Save any search as a live-updating Collection: files matching the query
appear automatically.

## Layout

- `src/definition.ts` — v2 definition: id `smart-collections-v2`, three
  commands (`.save-search`, `.list-shelf`, `.delete-collection`, all
  global scope), no settings, four contributions (palette, sidebar,
  settings, shelf). Permissions: `collections:read`,
  `collections:write`, `library:read` (matching v1). No
  `requiredCapabilities`: the host exposes its derived capability set
  and these commands need none of the desktop-only ones.
- `src/handlers.ts` — the save-search handler serializes the query
  into the v1 filter shape (`{"q": query}`) and creates the Collection
  through the v2 collections op (E1 #176). The shelf handler lists
  saved smart Collections with their real matching-file counts
  (`collections.countSmartMany`, one batched read resolved by the app
  filter service) and the stored criteria; Delete deletes only smart
  Collections. No v1 imports, no repository access, and no filter
  evaluation — query validity and matching stay with the app filter
  service.

## Run-mode contract

`save-search` and `list-shelf` settle immediately (`immediate`
outcome). Creating a smart Collection is a low-risk, reversible
mutation (delete the Collection to undo), so no plan/grant/job
machinery is involved. `delete-collection` is destructive: the V8 shelf
renders the shared inline confirm from the declared verb before sending
the row input, and the command also requires `confirm: true`. Deleting
a Collection removes only the saved search, never sounds.

## Policies

- **Query validation, never a silent empty Collection.** The
  application collections adapter validates the query against the
  app-owned filter service (`extractSmartQuery`). An invalid query
  fails with a reason (`input-invalid`); the Collection is never
  created. The handler defers entirely to the port — it never guesses
  whether a query matches.
- **Filter shape.** The stored filter is JSON `{"q": <query>}`,
  identical to v1, so a v2-saved Collection reads the same as a v1 one
  through the shared filter service.
- **Input guards.** A blank name or blank query is rejected before the
  op is touched; the name is capped at 120 characters (the core op
  bound).
- **Persist before notify.** The op persists the Collection first and
  the adapter emits `contributions-changed` afterwards, so the sidebar
  re-reads and shows the new Collection.
- **Permissions first.** `collections:write` (plus `library:read`) is
  required; an unauthorized handler stays confined. The shelf list only
  needs `collections:read`.
- **Real counts, no fake state.** Shelf counts come from the app
  repository through `collections.countSmartMany`: one criteria read for
  the rendered page and one filename count per distinct saved query, so
  duplicated criteria share a count and every real match is counted once.
  The handler never evaluates the filter itself.
- **Only saved searches.** `delete-collection` refuses a regular
  Collection and refuses a missing `confirm`; the shelf only lists rows
  with `isSmart`.

## Before/after parity

| v1 workflow | v2 behavior | Notes |
| --- | --- | --- |
| Save Search as Smart Collection | Same, via `save-search` | Input `{ name, query }`; stored filter `{"q": query}` (identical to v1) |
| Filter storage | Same JSON shape | Shared with v1 through the app filter service |
| Query validation | Explicit, with a reason | v1 stored any string; v2 rejects a query the search box would not accept, never a silent empty Collection |
| Invalid input | Rejected with a reason | Blank name/query rejected before the write |
| Permissions | `collections:read/write`, `library:read` | Matches v1; enforced first |
| Contributions | sidebar + settings (v1 surfaces) plus palette and shelf | Resolved through the generic v2 contribution points |
| Shelf | Saved smart Collections with real counts and `{ q }` criteria | List command returns a `V2ShelfPage`; Delete maps to `delete-collection` with inline confirm |
| Result shape | `{ collectionId, name, query }` | Validated against the command result schema |
| `collections.write` capability | Permission-only | Matches the make-pack-v2 precedent; the host exposes its derived capability set and these commands need none of the desktop-only ones |

Explicitly unsupported: `update-search` as a command (v1 exposed only
`save-search` as a command too), advanced filter shapes beyond the
shared `{ q }` query, and silent v1→v2 migration (existing v1
Collections are untouched and still work through the shared filter
service).

## Use it

1. Settings → Extensions → **Smart Collections** → enable.
2. Approve the declared permissions.
3. Run a search, then Save Search from the sidebar or palette,
   name it, and confirm. The Collection appears and updates live.
4. The V8 sidebar's Smart Collections shelf lists saved smart
   Collections with their matching counts. Expand a row to see its
   `Name contains` criteria; Delete asks inline and removes only the
   saved search.
