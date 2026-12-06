# Extension architecture

> Feature status: shipped
> Contract: internal
> Owner: `src/lib/extensions-v2/host.ts` + `packages/yard-core/src/extensions-v2/host.ts`
> Applies to: docs manifest ID (`architecture/extensions`); development checkout when unbuilt

## What it does

Traces the full path from a tool's static declaration to pixels:
definition → registry → catalog/availability → host → operations →
jobs/plans → UI. Version 1 was removed from the app; the v2 engine is the
only extension runtime. There is no external discovery, loading,
marketplace, or public authoring SDK.

## Responsibilities and boundaries

- Each tool package owns its `definition.ts` (pure data) and
  `handlers.ts` (operations over injected services); handlers never
  import app internals, storage drivers, React, or Electron.
- `packages/yard-core/src/extensions-v2/` owns the framework-free engine:
  registry validation, catalog serialization, availability, permissions
  and grants, host execution, jobs, plans, and the HTTP transport codec.
- `src/lib/extensions-v2/host.ts` composes the production registry and
  per-port handlers behind `getAppV2Host()`.
- The renderer owns all UI: V3 adapters in
  `src/app/(v8-redesign)/components/`, palette entries, context menus,
  dialogs, and panels. Contributions declare intent; the renderer
  resolves items per point through the shared availability evaluator.

## Runtime behavior

End-to-end trace for `POST /api/extensions-v2/execute { extensionId,
commandId, selection, input }`:

1. **Registration.** Each `ensure*V2Registered()` puts its port's
   definition and handlers on the process-wide app host once
   (sound-shelf, folder-janitor, smart-collections, make-pack,
   drop-rules, library-gatherer, auto-tag). Registration never
   enables and never approves.
2. **Transport.** The codec validates the envelope and limits (256
   KiB body, 64 KiB input, 500 IDs), resolves ownership before
   hydration, and returns `{ ok, error }` with the documented status
   map. No command-name dispatch tables: handlers register
   ownership-keyed.
3. **Host.** `getAppV2Host()` runs one shared preflight (enabled,
   ownership, selection boundary over `V2LibraryPorts`, input
   schema, availability, effective permissions, grant re-auth) for
   direct execution, job submit, and plan apply alike, then runs the
   handler with an engine-owned `runMode` and narrow operation
   services. Operation errors map to typed failure codes; a v2
   failure is final and never falls through to another system.
4. **Services.** Handlers use paged and batched Library reads
   (`getFile`, `getFiles`, `listPage`), named selection sources (shelf
   reads `v2shelf:sound-shelf-v2`, recent reads the recent record),
   authorized file/archive output, namespaced settings/state, and job
   reporting — never raw DB, routes, React, or Electron. `getFiles`
   answers many ids through one prepared statement per chunk, and
   attach batches may carry the live set already resolved, so a
   500-file job does not look the same row up once per tag.
5. **UI.** Values, review plans, and job outcomes return typed; the
   route-local adapters render dialogs, progress and results (there is
   no generic form/preview/result renderer). Shelf contributions are
   the one list contract: the list command returns a validated
   `V2ShelfPage`, row verbs are declared command references, and the
   V8 `ExtensionShelf` invokes them through the same execute route.
   Per-item availability comes from the same evaluator as preflight.
   Disable removes contributions and listeners. The `sidebar` point
   mounts as the right-hand panels and, in a build with
   `NEXT_PUBLIC_FOLEYARD_V8_SIDEBAR=1`, as the V8 column's extension
   rows over the same resolved items — no new contribution type and no
   change to the executor.

### Shelf trace

1. The catalog carries the `shelf` contribution (list command, declared
   verbs, tail, `visibleRows`). `resolveV2Shelves` attaches availability
   exactly like every other point.
2. `<ExtensionShelf>` reads the list command through
   `POST /api/extensions-v2/execute`. The host runs the normal
   preflight, then validates the immediate value as a `V2ShelfPage`
   against the declared verb IDs (`result-invalid` otherwise).
3. A row verb is another execute call: the row supplies `input`, the
   command's schema validates it, and enablement, approvals,
   capabilities, availability and grants are rechecked. There is no
   shelf-only action channel.
4. Refresh hints are the existing typed events (`state-changed`,
   `contributions-changed`, `approvals-changed`, `job-transition`),
   delivered to renderers over `GET /api/extensions-v2/events`
   (server-sent events). Every hint triggers a reread of the list
   command.
5. The badge count is the page `total`; the running pip comes from
   `GET /api/extensions-v2/jobs/summary`
   (`V2JobManager.listJobsByExtension`) over the bounded job history.
6. The list command owns where rows come from. Auto Tag reads its
   candidate queue; Folder Janitor reads the latest scan snapshot it
   persisted in extension state, so the shelf renders between scans.
   Rows are live-filtered against the index, and the shelf's remove
   commands edit the same snapshot so the next reread matches.

Shipped shelves use only real tool data: Auto Tag lists pending
candidates, Make Pack lists its bounded finished-pack history
(`make-pack-v2/src/history.ts`) with a destructive Forget verb that
removes the record, never files, Sound Shelf lists shelved sounds whose
Play, Unshelve and destructive Clear tail all run the normal command
preflight, and Smart Collections lists saved searches with their
repository-resolved match counts. New-pack-style dialog intents stay
renderer-owned: the tail names an existing command and the sidebar
routes it to the dialog instead of executing it headless.

Drop Rules is the deletion-shaped reference: `drop-rules-v2.list-shelf`
reads a bounded recent-drop history from extension state, and its
destructive `drop-rules-v2.undo-drop` verb deletes the copy through
`files.deleteOutput` inside the recorded destination grant. Grants are
process-scoped, so a restart expires that access; the verb then reports
the typed grant reason and the row stays.

Module dependency direction (enforced by
`node scripts/check-v2-boundaries.cjs` in CI): definitions →
registry → catalog/availability → host → operations → jobs/plans;
application adapters sit above core and below routes/components;
tool packages import `yard-core` and relatives only.

## Contracts

- Internal, API version 2: definition vocabulary (commands, permissions,
  scopes, settings, contributions including the additive `shelf`
  contribution, value schemas), failure codes, catalog and outcome
  envelopes.
- Shelf pages (`V2ShelfPage`) are data validated by `validateV2ShelfPage`;
  their verbs reference declared commands only and execute through the
  standard command path.
- Destination and source access travel through grant stores; raw paths
  never reach handlers.
- No provider contracts (waveform/metadata/search) exist; extension
  points mark them `unavailable`.

## Failure behavior and limitations

- Envelope failures precede execution; failure codes map through the
  transport status table (400/403/404/413/500).
- Null envelopes and unknown ids fail closed; nothing is fetched or loaded.
- Jobs are host-owned and cooperative; plans require host-stamped review
  and expire. No generic undo.

## Source map (real file paths)

- `packages/yard-tools/*-v2/src/{definition,handlers}.ts`
- `packages/yard-core/src/extensions-v2/{registry,catalog,availability,permissions,grants,host,jobs,plans,transport,operations}.ts`
- `packages/yard-core/src/extensions-v2/shelf-contract.ts` — shelf page contract
- `src/lib/extensions-v2/host.ts` — production registry + enablement
- `src/lib/extensions-v2/{shelves,event-client}.ts` — renderer shelf/event adapters
- `src/components/extensions-v2/extension-shelf.tsx` — V8 shelf component
- `src/app/api/extensions-v2/**/route.ts` — HTTP surface (incl. `events`, `jobs/summary`)
- `src/app/(v8-redesign)/components/extensions/**` — V3 adapters
- `src/components/CommandPalette/` + `src/app/library/use-palette.ts`

## Examples

```bash
# Catalog (effective permissions, serializable)
curl /api/extensions-v2 | jq '.catalog.entries[].id'
# Availability (reasons, never executes)
curl '/api/extensions-v2/availability?extensionId=make-pack-v2&commandId=make-pack-v2.from-shelf'
# Execute
curl -X POST /api/extensions-v2/execute \
  -H 'Content-Type: application/json' \
  -d '{"extensionId":"sound-shelf-v2","commandId":"sound-shelf-v2.list","selection":{"fileIds":[]}}'
# Jobs and plans
curl '/api/extensions-v2/jobs'
# Per-extension job rollup (shelf badge)
curl '/api/extensions-v2/jobs/summary'
# Renderer event stream (SSE; keep open)
curl -N '/api/extensions-v2/events'
```

## Related documentation

- `docs/extensions.md` — tool catalog and permission model
- `docs/extensions-v2.md` — v2 authoring and runnable examples
- `docs/commands.md` — command inventory and failure codes
- `docs/architecture/yard-core.md` — contracts underneath
- `docs/architecture/application.md` — routes and state ownership
- `docs/extensions-v2-migration.md` — v1 retirement record
