# Application architecture

> Feature status: shipped
> Contract: internal
> Owner: `src/app/(v8-redesign)/page.tsx` + `src/app/library/`
> Applies to: docs manifest ID (`architecture/application`); development checkout when unbuilt

## What it does

The renderer is a Next.js app whose root route shell
(`src/app/(v8-redesign)/page.tsx`) composes dedicated hooks in
`src/app/library/` for files, view, selection, organization, bulk actions,
extension catalog/UI, transport, palette, shelf, and settings/scan, plus
explicit dialog mounts for the tool dialogs. Presentation comes from the
Variant I component library (`src/components/variant-i/`) through
route-local adapters in `src/app/(v8-redesign)/components/`. The previous
workspace was deleted, so this surface is the only one. HTTP routes under
`src/app/api/**` are the only server surface; server adapters (transport,
filesystem boundary, extension services) sit between routes and
repositories. There is no public SDK and no external loading.

## Responsibilities and boundaries

- `src/app/(v8-redesign)/page.tsx` owns composition only: hook wiring, view
  memos, dialog mounts. Fetching, polling, and mutation logic live in
  `src/app/library/*` hooks.
- `src/app/library/` hooks each own one slice: `use-library-files`,
  `use-library-view`, `use-library-organization`, `use-selection`,
  `use-bulk-actions`, `use-collections`, `use-tags`, `use-favorites`,
  `use-shelf`, `use-transport`, `use-palette`, `use-extension-catalog`,
  `use-extension-ui`, `use-settings-scan`, plus the Dossier slices
  `use-file-analysis`, `use-file-regions` and `use-blind-compare`.
- Routes own HTTP semantics (method, envelope, status); adapters own
  hydration/authorization; repositories own SQL.
- Presentation comes from the Variant I library plus route-local
  adapters in `src/app/(v8-redesign)/components/`; dialogs and tool flows
  are explicit mounts, not generic extension render targets.

## Runtime behavior

Hook composition (`src/app/(v8-redesign)/page.tsx` → `src/app/library/`):
selection refs break hook-order cycles; cross-hook side effects travel
through explicit callbacks; scan polling (`use-scan-polling`, 2 s) drives
refetch slices (`refetch-map.ts`); shelf changes propagate via the
renderer-local `sound-shelf:changed` event.

Navigation chrome is the icon rail by default. A build with
`NEXT_PUBLIC_FOLEYARD_V8_SIDEBAR=1` mounts V8's workspace column instead
(`src/app/(v8-redesign)/components/sidebar/`, flag read by
`src/lib/v8-flags.ts`): places over the same view state, and an Extensions
section built from today's `sidebar` contributions (`model.ts` through the
shared availability evaluator) with a live pip from the v2 job snapshot
(`use-v2-running-jobs.ts`). Pinned tools are a per-device renderer
preference. The flag is off in the shipped app, so `V3IconRail` is still
the mounted chrome; it is removed only when the column defaults on.

HTTP routes — all internal, read/write over the local index (desktop
helpers grouped):

| Route | Purpose |
| --- | --- |
| `GET /api/files` | paged search/browse with `LIKE` escaping |
| `GET /api/directories` | directory browsing |
| `GET/POST /api/collections` | regular/smart Collections |
| `GET/POST /api/tags` | tags |
| `GET/POST /api/audio` | Range-streamed audio preview; POST records an explicit play as a recent preview |
| `GET /api/waveform` | waveform peaks (FFmpeg for compressed); list rows and the deck |
| `GET/POST /api/analysis` | cached / background peak and LUFS measurement |
| `GET/POST/PATCH/DELETE /api/regions` | saved per-file waveform regions |
| `GET/POST /api/scan` | scan start + status polling |
| `GET/POST /api/settings` | library roots, onboarding |
| `GET /api/extensions-v2` | v2 serializable catalog |
| `GET /api/extensions-v2/availability` | v2 availability with reasons |
| `POST /api/extensions-v2/execute` | v2 immediate/reviewed execution |
| `GET /POST /api/extensions-v2/plans/*` | v2 plan review/apply |
| `GET/POST /api/extensions-v2/jobs*` | v2 job submit/poll/cancel |
| `GET/PATCH /api/extensions-v2/extensions*` | v2 enablement + approvals |
| `POST /api/extensions-v2/grants` | v2 destination-grant bridge |
| `GET/PUT/POST /api/extensions-v2/settings/*` | v2 settings read/write/reset |
| `GET /api/extensions-v2/sources/[source]` | file ids a named Make Pack source (`shelf`, `recent`) resolves to; read-only |
| `GET /api/runtime` | read-only runtime snapshot |
| `GET /api/docs`, `GET /api/docs/[...id]` | version-matched docs |
| `desktop/*` (`file`, `grants`, `path`) | main-process helpers (resolve, grants, path checks) |

Server adapters: `filesystem-boundary.ts` resolves paths
against Library roots and opaque destination grants; `createExtensionServices`
(`src/lib/db.ts`) composes guarded repository services for the host.
The v2 engine composes its own adapters under `src/lib/extensions-v2/`
(host, Library/file/archive/settings ports, shelf/recent sources,
job wiring, UI resolvers) over the same repositories and boundaries.
Version 1 execution routes and adapters were removed; the v2 host is the
only extension execution path.

State ownership: one hook per slice (files, view, selection, organization,
shelf, palette, transport, settings/scan). The page derives memos; dialogs
(`components/dialogs.tsx`, the tool flows, the settings dialog) own their
open/close state. No global store; no EventBus.

## Contracts

- Internal HTTP contracts per route (query/body shapes documented in the
  feature guides). No versioned public API.
- Internal hook contracts: each `use-*` hook returns its slice state +
  actions; `refetch-map.ts` maps scan settle events to refetch slices.
- Internal build flags: `src/lib/v8-flags.ts` reads `NEXT_PUBLIC_*`
  values inlined at build time (server and client agree; unset is off).

## Failure behavior and limitations

- Route failures return JSON errors with status (400 validation, 403 grants,
  404 unknown ids, 500 handler); the UI surfaces them via toasts, not traps.
- Unconfigured library roots: scan/gather/janitor adapters fail fast with
  `No library roots configured` instead of scanning the world.
- Removed files (`removed_at`) are filtered by default; rescan can restore
  rows whose files reappear (known finding B10, expected-to-fail).
- Collection-branch counts can disagree with the main file list (finding
  B03, expected-to-fail).

## Source map (real file paths)

- `src/app/(v8-redesign)/page.tsx` — root composition shell
- `src/app/(v8-redesign)/components/**` — route-local Variant I adapters
- `src/app/(v8-redesign)/components/sidebar/` — V8 column (flagged), extension rows, pin storage
- `src/app/library/use-v2-running-jobs.ts` — v2 job snapshot reduced to running extension IDs
- `src/lib/v8-flags.ts` — build-time V8 rollout flags
- `src/components/variant-i/**` — canonical component library + styles
- `src/app/library/{use-library-files,use-library-view,use-library-organization,use-collections,use-tags,use-favorites,use-selection,use-bulk-actions,use-shelf-v2,use-transport,use-palette,use-extension-ui,use-settings-scan,use-file-analysis,use-file-regions,use-blind-compare,smart-collection-counts,file-query,refetch-map,types}.ts(x)`
- `src/lib/dossier/{client,blind-compare,regions}.ts` — renderer data helpers for the Dossier pane
- `src/app/api/**/route.ts` — HTTP surface
- `src/lib/filesystem-boundary.ts` — path authorization
- `src/lib/db.ts` — service composition + repository wiring

## Examples

Poll a scan to settle, then refetch the affected slice:

```bash
curl -X POST /api/scan
while curl -s /api/scan | grep -q '"running":true'; do sleep 2; done
curl '/api/files?limit=25&offset=0'
```

## Related documentation

- `docs/library.md` — roots, identity, browsing
- `docs/scanning.md` — scan lifecycle and polling
- `docs/architecture/extensions.md` — execution path through the host
- `docs/architecture/yard-core.md` — contracts the adapters implement
- `docs/dossier.md` — analysis, regions and blind compare routes/hooks
