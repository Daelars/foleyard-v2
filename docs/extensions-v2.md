# Extension authoring (v2 API)

> Feature status: internal (bundled only)
> Contract: internal, API version 2
> Owner: `packages/yard-core/src/extensions-v2/` + `src/lib/extensions-v2/`
> Applies to: docs manifest ID (`extensions-v2`); development checkout when unbuilt

## What it does

The v2 extension API lets a bundled package add a workflow by shipping
one definition and one registration call. The definition declares
identity, commands, settings, contributions, and permissions. The host
supplies validation, authorized operations, execution tracking,
persistence, and standard UI. There is no marketplace, no external
code loader, and no public stability promise. API version, extension
package version, product version, and runtime schema version stay
separate (see `packages/yard-core/src/extensions-v2/version.ts`).

Version 1 of the extension API was retired: its packages, routes,
commands, settings and events are gone, and v2 is the only extension
engine. See `docs/extensions-v2-migration.md` for the retirement
record.

## Responsibilities and boundaries

- `packages/yard-core/src/extensions-v2/` owns framework-free
  contracts: definitions, registry, catalog, invocation, availability,
  permissions, grants, filesystem guards, operations, jobs, plans,
  settings/state stores, events, contributions, transport.
- `src/lib/extensions-v2/` owns application adapters: host
  composition, Library ports over repository contracts, node file
  ports,   settings/state rows, archive codec, shelf/recent sources,
  policy persistence, job wiring, UI resolvers.
- `src/app/api/extensions-v2/` owns thin HTTP wrappers over the
  transport codec. One host execution path serves HTTP and direct
  invocation.
- `src/components/extensions-v2/` owns shared data shapes and the
  renderer-neutral resolver; the promoted surface renders the actual UI
  through route-local adapters in `src/app/(v8-redesign)/components/`.
  There is no generic form, preview or result renderer.
- Extensions never import React, Next routes, Electron, database
  handles, application internals, raw filesystem/process/network
  access, or v1 extension modules. `node scripts/check-v2-boundaries.cjs`
  enforces this in CI.

## Runtime behavior

### Definitions and registration

A definition carries `id`, `name`, `version`, `apiVersion: 2`,
`description`, `permissions`, `commands`, `settings`,
`contributions`, and `docsRefs`. The registry validates duplicate
IDs, namespace ownership, malformed defaults, unsupported API
versions, unresolved command references, unknown permissions, and
unsupported contribution/scope types, and rejects incompatible
definitions with actionable diagnostics. Catalogs are serializable by
construction; `assertJsonSerializable` throws on function leakage
with JSON paths.

Bundled packages use explicit static registration. There is no
installer:

```ts
import { createMinimalDefinition, registerMinimalHandlers } from "@foleyard/minimal";
import { getAppV2Host, registerV2Extension } from "@/lib/extensions-v2/host";

registerV2Extension(createMinimalDefinition());
registerMinimalHandlers(getAppV2Host());
```

Registration never enables and never approves. New extensions stay
disabled and denied until explicit enable + approval. Bundled
registration is isolated per port: a malformed definition is reported
and skipped instead of aborting the route bundle that imported the host.

`unregisterV2Extension(extensionId)` is the supported unload operation
for bundled code (there is no hot reload and no third-party unload path).
It removes the definition, its command handlers, its enablement row and
its pending UI, and requests cancellation of its live jobs; subsequent
`execute` calls fail as unknown, and a later re-registration must call
`registerHandler` again because stale handlers are never retained.

### Lifecycle hooks

A definition may declare `lifecycle` with `onEnabled` and `onDisabled`
command references (both must point at commands in the same definition;
the registry rejects unresolved references).

- Hooks run on enable and disable **after** enablement is persisted and
  **before** the `contributions-changed` notification; the PATCH route
  awaits that ordering.
- Hooks execute through the normal host path as that extension (single
  invocation, availability and permissions apply). They are not exempt
  from permission checks.
- Hook failures are isolated and reported to the server log; the
  enablement change stands and the caller never sees a rejection, so a
  broken hook cannot leave enablement and persisted state disagreeing.

### Invocation, availability, transport

Every run gets a `vinv_` invocation ID. Availability is one pure
function (`evaluateV2Availability`) used by renderer reads and
execution preflight alike: enabled state, scope context, selection,
input, unknown-capability denial, and granted permissions. Unknown
required capabilities deny. The host rechecks at execution start.

Routes (all under `src/app/api/extensions-v2/`, envelopes
`{ ok, error }`):

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/extensions-v2` | GET | serializable catalog: effective (granted) permissions plus the declared set requirements are evaluated against |
| `/api/extensions-v2/availability` | GET | availability with reasons, never executes |
| `/api/extensions-v2/execute` | POST | immediate or reviewed execution |
| `/api/extensions-v2/plans/:planId` | GET | review a prepared plan |
| `/api/extensions-v2/plans/:planId/apply` | POST | apply a reviewed plan |
| `/api/extensions-v2/jobs` | POST / GET | submit work (202) / poll history |
| `/api/extensions-v2/jobs/:jobId` | GET | poll one job |
| `/api/extensions-v2/jobs/:jobId/cancel` | POST | request cancellation |
| `/api/extensions-v2/extensions` | GET | enablement + effective permissions |
| `/api/extensions-v2/extensions/:id` | PATCH | `{ enabled: boolean }` |
| `/api/extensions-v2/extensions/:id/approvals` | POST / DELETE | approve / revoke permissions |
| `/api/extensions-v2/grants` | POST | bridge a picked folder into a grant ID |
| `/api/extensions-v2/settings/:id` | GET | declarations + values + diagnosis |
| `/api/extensions-v2/settings/:id/:settingId` | PUT | validated write |
| `/api/extensions-v2/settings/:id/reset` | POST | reset one setting |

Limits: 256 KiB body, 64 KiB input, 500 selection IDs. Status map:
200 immediate/review, 202 job, 400 invalid, 403 disabled/denied,
404 unknown/unresolvable, 413 over limits, 500 host faults.

Handlers see an engine-owned `runMode`: `direct` previews without
side effects, `apply` runs after a reviewed plan, `job` runs in the
background. Handlers never branch on client input flags.

### Permissions and operation services

Deny by default. Effective permissions are declared intersected with
explicitly approved, in declaration order. The catalog reports the
same effective set execution enforces. Grants are destination-scoped,
expire on restart, and never reach handlers as tokens. Read paths and
mutations both need authorization. Filesystem guards enforce
canonical-path containment, traversal and link-escape denial, and
existing-ancestor resolution; job-owned cleanup removes only resources
the current job owns.

These services are built for trusted bundled code. They are not a
sandbox against hostile JavaScript. Do not claim untrusted extension
isolation.

### Jobs, plans, settings, events

Jobs (`vjob_` IDs) move through queued, running,
cancellation-requested, succeeded, failed, cancelled, and
interrupted. Concurrency is bounded (max 2). Cancellation is
cooperative: the host records request vs stop times and never reports
stopped while work still writes. Restart marks live jobs interrupted
with known outputs; filesystem effects never replay. Duplicate
invocation keys return the existing job.

Job persistence is coalesced (#258): state transitions and terminal
records persist immediately, while per-file progress ticks persist at
most once per two seconds, so a 500-file job performs a bounded number
of snapshot writes. Batched writes through the tag operation
(`attachMany`) land in one transaction per chunk and are idempotent per
`(file, tag)` pair, so a retried job cannot duplicate attachments.

Batch reads and writes avoid per-row database work: `library.getFiles`
resolves many ids in one bounded round-trip (`src/lib/database/files/by-ids.ts`),
and `attachMany` accepts the resolved live set so membership writes do
not re-read each file. Folder listings follow the same rule: the op
returns each page from one authorized directory read, reuses that read
for the invocation's later pages, and fills file sizes only when the
caller opts in (`withSizes`), with a bounded stat fan-out. Every folder
is still canonicalized immediately before it is read; only the Library
root path is resolved once per invocation. Extension state is stored one key per row
(`v2state:<id>:key:<key>`) rather than as one whole-extension blob, so
writing a small key never rewrites a 100 KB candidate queue; the legacy
`v2state:<id>` blob is migrated on first read. Post-scan Auto Tag uses
that shape to record one coverage snapshot per scan batch after every
chunk job settles, not one per 500-file job.

Plans (`vplan_` IDs) bind extension, command, validated
targets/options, authorization context, expiry, and invocation.
Single use, 15-minute default TTL capped at 1 hour. Apply revalidates
targets, grants, permissions, and availability.

Settings are author-declared and validated with reset semantics.
Workflow state is versioned with transactional migrations; a failed
migration preserves prior data or disables with a diagnosis. The host
owns job records separately. Persist precedes notify on every write.

Events are five typed contracts only: `settings-changed`,
`state-changed`, `approvals-changed`, `job-transition`,
`contributions-changed`. Only the host emits. Handlers never receive
the bus. Per-chunk job progress is never an event.

### Contribution points

Nine declared types resolve through the shared availability evaluator
with stable `v2:{ext}:{contrib}` keys, `order ?? 100` ordering and a
keep-both collision rule. These points mount in the workspace:

- `command-palette` → palette entries (`v2tool:` ids)
- `file-context-menu` and `folder-context-menu` → the file-table row menu
- `selection-actions` → the selection bulk bar
- `drop-menu` → the Library drop zone
- `sidebar` → the extension panel rail (`xl` and wider)
- `shelf` → the V8 extension shelf (`ExtensionShelf`), resolved by
  `resolveV2Shelves` and never mounted generically by the legacy rail

`toolbar` and `settings` are declared vocabulary with no generic mount:
each extension's settings and tool surfaces are hand-built route-local
dialogs (`make-pack-v2`, `folder-janitor-v2`, `library-gatherer-v2`,
`auto-tag-v2`, `drop-rules-v2`, `smart-collections-v2`), and previews
and results are rendered by those dialogs, not by generic components.
A contribution only renders while its extension is enabled and
approved; disabling removes its UI and listeners.

### Extension shelves

A `shelf` contribution is a list contract over commands, not a second
action channel. The contribution's `commandId` is a **list command**
whose immediate result is a `V2ShelfPage`; `shelf.verbs` declares the
verb commands a row may reference, and `shelf.tail` (optional) is the
whole-shelf verb. The list result is validated by the host before it
reaches a renderer (`result-invalid` on a malformed page), and rows can
only reference declared verbs.

```ts
contributions: [
  {
    id: "my-tool.shelf",
    type: "shelf",
    commandId: "my-tool.list-shelf",
    title: "Queue",
    order: 10,
    shelf: {
      visibleRows: 3,
      emptyText: "Nothing queued",
      verbs: [
        { commandId: "my-tool.accept", label: "Accept", icon: "check" },
        { commandId: "my-tool.remove", label: "Remove", icon: "trash", destructive: true },
      ],
      tail: { commandId: "my-tool.clear", label: "Clear queue", destructive: true },
    },
  },
],
```

The list command returns:

```ts
{
  items: [
    {
      id: "row-1",                         // unique per page
      label: "sunset",
      status: { tone: "info", label: "3 hits" }, // or `value: "0:12"`
      lines: [{ id: "from", label: "From", value: "filename token" }],
      verbs: [
        // `input` is sent to the command unchanged and revalidated there.
        { commandId: "my-tool.accept", input: { word: "sunset" } },
      ],
    },
  ],
  total: 12, // badge count and the "Show N more" denominator
}
```

Rules and limits:

- Row ids and detail-line ids are unique within a page; labels are
  non-empty. Tones are `info`, `warn`, `danger`, `success`, `muted`.
- At most 100 rows, 12 detail lines per row, and 8 verbs per row.
  Verb `input` is JSON and limited to 4 KiB.
- `visibleRows` defaults to 3 and is capped at 20. The renderer reveals
  the rest behind "Show N more"; `total` supplies the badge count even
  when the list command caps its page.
- A verb's confirmation comes from the declared verb
  (`destructive: true`) or the command's own `destructive` flag. A
  destructive verb renders the shared inline confirm; it never opens a
  dialog.
- Every verb is invoked as `POST /api/extensions-v2/execute` with the
  row's `input`. Ownership, enablement, approvals, capabilities,
  availability and grant checks run exactly as for a palette command.
  There is no shelf-specific bypass.
- `state-changed`, `contributions-changed`, `approvals-changed` and
  `job-transition` are the refresh hints. The renderer rereads the list
  command; an event is never shelf state.
- Badge: `total` (or the returned row count when absent). The running
  pip comes from `GET /api/extensions-v2/jobs/summary`
  (`V2JobManager.listJobsByExtension`), not from the shelf command.

Shipped references:

- Auto Tag contributes `auto-tag-v2.shelf-candidates`. Its rows are
  pending tag candidates; `auto-tag-v2.promote-candidate` is Accept and
  `auto-tag-v2.dismiss-candidate` is Reject. There is no snooze.
- Sound Shelf contributes `sound-shelf-v2.shelf`. Its rows are the
  shelved Library sounds with duration, folder and format; Play is
  `sound-shelf-v2.play` (it resolves the live sound so the shell can
  audition it through the renderer-owned `playback.preview` capability)
  and Unshelve is `sound-shelf-v2.unshelve`. Clear shelf is the
  destructive tail verb and maps to `sound-shelf-v2.clear`, which asks
  inline before it runs. Reading the shelf is batched: one liveness
  query repairs the whole scratchpad (a 2,000-id shelf is no longer
  2,000 lookups), and only the visible page's rows are resolved.
- Folder Janitor contributes `folder-janitor-v2.shelf-findings`: rows
  are the latest scan's tiny, empty and unusual-format sounds. Remove is
  `folder-janitor-v2.remove-finding` and the tail **Remove all** is
  `folder-janitor-v2.remove-all-findings`; both are destructive and mark
  Library index rows removed, never unlink files. Empty folders and
  duplicates stay in the reviewed report because a shelf verb must return
  an immediate value. Folder Janitor has no ignore store, so it ships no
  Keep verb.
- Library Gatherer contributes `library-gatherer-v2.shelf-sources`.
  Its rows are the source folders the latest `preview-gather`/`gather`
  walk recorded; the Gather verb is the real `.gather` command and
  Dismiss is `.dismiss-source`. The list command does not walk the
  filesystem, so the shelf appears only after a real scan and reuses the
  last destination grant (a shelf verb cannot open the desktop picker).
  Dismiss lasts for that scan; a newer scan shows the folder again.
- Make Pack contributes `make-pack-v2.shelf-packs`: its rows are the
  last 20 finished packs (real export facts recorded in extension state),
  `make-pack-v2.forget-pack` is a destructive Forget verb that removes
  the record but never the files, and the **New pack** tail names
  `make-pack-v2.from-selection` — a renderer-owned UI intent the V8
  sidebar routes to the Make Pack dialog instead of executing headless.
  The running pip is the job summary; a live job is never a row.
- Smart Collections contributes
  `smart-collections-v2.shelf-collections`. Its rows are saved smart
  Collections with their real matching-file counts and the stored
  `{ q }` criteria as an expandable line; Delete is
  `smart-collections-v2.delete-collection` and confirms inline before
  it runs. Deleting a saved search never deletes sounds.

Shipped reference: Drop Rules contributes
`drop-rules-v2.shelf-drops`. Its rows are the copies the tool's `apply`
made, newest first, marked Copied or Renamed. The destructive
`drop-rules-v2.undo-drop` verb ("Delete copy") deletes that copy through
the authorized output-delete op and forgets the row; it only works while
the destination grant the drop used is still live (grants are
process-scoped and expire on restart). History is bounded to 20 entries
and persisted in extension state. The tail is the real
`drop-rules-v2.preview` command; a host must supply the preview dialog's
selection/drop context, because a shelf tail invokes a command with no
input.


## Contracts

- Internal, API version 2, standing internal and bundled-only.
- `ExtensionV2Definition`, `V2ExecuteRequest`, `V2ExecutionResult`,
  `V2JobRecord`, `V2PlanRecord`, `V2EventPayload` in
  `packages/yard-core/src/extensions-v2/`.
- No external compatibility promise in either direction.

## Failure behavior and limitations

- Unknown capabilities deny; invalid contexts fail predictably.
- Missing, expired, or foreign grants deny.
- Altered, expired, or replayed plans reject per the documented retry rules.
- No generic undo. Reversible application changes, job-owned
  temporary cleanup, and irreversible file effects stay distinct.
- Two extensions cannot read each other's state; cross-namespace
  access is rejected by the core services.

## Source map (real file paths)

- `packages/yard-core/src/extensions-v2/{version,definition,registry,catalog}.ts` — contracts and discovery
- `packages/yard-core/src/extensions-v2/{invocation,selection,availability,transport}.ts` — invocation path
- `packages/yard-core/src/extensions-v2/{permissions,grants,filesystem,operations}.ts` — authorization
- `packages/yard-core/src/extensions-v2/{jobs,plans,extension-data,events,contributions}.ts` — lifecycle and UI data
- `packages/yard-core/src/extensions-v2/shelf-contract.ts` — shelf page types and validation
- `src/lib/extensions-v2/host.ts` — application host composition
- `src/app/api/extensions-v2/` — HTTP wrappers
- `src/components/extensions-v2/` — shared data shapes and resolver
- `packages/yard-tools/make-pack-v2/` — reference extension
- `scripts/scaffold-extension-v2.cjs` — scaffolding CLI
- `examples/extensions-v2/minimal/` — minimal runnable example

## Author examples

Each example lists prerequisites, exact commands, expected output,
and provenance. Provenance is checkout-matched internal API version 2
unless stated otherwise.

### 1. Add a command

Prerequisites: repo checkout, `bun install` done.

```bash
node scripts/scaffold-extension-v2.cjs --name my-tool
bunx vitest run packages/yard-tools/my-tool --no-coverage
```

Expected: the scaffold writes the package files (`package.json`,
`src/definition.ts`, `src/handlers.ts`, `src/index.ts`), a vitest
suite, and a README; the generated suite passes 3/3. The definition holds one global
command (`my-tool.describe`), one setting, and palette plus settings
contributions. Remove the directory when done experimenting; bundled
packages register through explicit static registration (see above),
never through an installer. Provenance: scaffold CLI R9, API v2.

### 2. Run the minimal example

Prerequisites: `bun install` at the repo root.

```bash
bun run example:v2-minimal
```

Expected: four cases pass (serializable catalog round-trip, enabled
echo `"greeter: hello (runMode=direct)"`, disabled
`extension-disabled`, mistyped `input-invalid`). Source:
`examples/extensions-v2/minimal/run.ts`. Provenance: API v2,
`ExtensionV2Host` direct execution.

### 3. Render a standard form

Prerequisites: dev server (`bun run dev`).

Declare an object input schema on the command. Command inputs are
validated by the execution envelope and surfaced by the client adapter
that invokes the command. Exercise the same catalog and execution path
through the HTTP wrappers under `/api/extensions-v2`.
Expected: mistyped input returns 400 `input-invalid`; valid input
reaches the handler. Provenance: API v2 input contracts.

### 4. Add a sidebar list

Prerequisites: same as 3.

Declare a `sidebar` contribution pointing at a global command. The
surface's extension panel rail
(`src/app/(v8-redesign)/components/extensions/sidebar-panels.tsx`)
resolves items through the shared availability evaluator and renders one
panel per contributing extension. Shipped references: Make Pack's
`make-pack-v2.side-shelf`, Sound Shelf's `sound-shelf-v2.side-list`,
Auto Tag's status/candidate entries and Library Gatherer's
`library-gatherer-v2.shelf-sources` shelf. Expected: the panel appears
when the extension is enabled and approved, and vanishes on disable or
approval revocation. Provenance: API v2 contribution contracts.

### 5. Add a setting

Prerequisites: dev server, extension enabled.

```bash
curl '/api/extensions-v2/settings/make-pack-v2'
curl -X PUT '/api/extensions-v2/settings/make-pack-v2/make-pack-v2.include-manifest' \
  -H 'Content-Type: application/json' -d '{"value":false}'
curl -X POST '/api/extensions-v2/settings/make-pack-v2/reset' \
  -H 'Content-Type: application/json' -d '{"settingId":"make-pack-v2.include-manifest"}'
```

Expected: GET returns declarations with values and a diagnosis;
PUT validates against the declaration (bad values return 400);
reset restores the default. Settings live namespaced per extension;
one extension cannot touch another's. Provenance: API v2 authored
settings, app `settings-state.ts` over the existing settings table
(no new migration). The self-contained version of this flow — authored
setting plus contribution resolution — is the runnable example at
`examples/extensions-v2/settings/` (`bun run example:v2-settings`).

### 6. Run a guarded operation

Prerequisites: none beyond the checkout; this is a host unit pattern.

Write the handler against `context.operations.library` /
`context.operations.files` only. A handler that skips its own
permission check still cannot read or write: every service method
rechecks the effective set, and unapproved calls fail with
`permission-denied`. The operations suite
(`packages/yard-core/src/extensions-v2/operations.test.ts`) holds the
conformance cases, including bounded 5,200-record paging and
owned-only cleanup. Expected: undeclared access fails closed; no
overwrites outside job-owned output. Provenance: API v2 operation
services.

### 7. Run a job with progress and cancellation

Prerequisites: dev server, Make Pack enabled and approved (see
`docs/extensions-v2-make-pack.md`).

```bash
curl -X POST /api/extensions-v2/jobs \
  -H 'Content-Type: application/json' \
  -d '{"extensionId":"make-pack-v2","commandId":"make-pack-v2.from-shelf","input":{"grantId":"<grant>"}}'
curl '/api/extensions-v2/jobs/<jobId>'
curl -X POST '/api/extensions-v2/jobs/<jobId>/cancel'
```

Expected: submit returns 202 with a `vjob_` ID; status polls show
queued, running, then a terminal state with partial outcomes;
cancel moves running work to cancellation-requested and settles
cancelled after owned cleanup. Duplicate invocation keys return the
existing job. Reload-safe: poll by ID after reconnect. Provenance:
API v2 jobs, app `jobs.ts` with settings-table snapshot persistence.

### 8. Subscribe to events

Prerequisites: renderer context.

```ts
import { getV2Events } from "@/lib/extensions-v2/events";

const unsubscribe = getV2Events().subscribe("job-transition", (payload) => {
  void fetch(`/api/extensions-v2/jobs/${payload.jobId}`).then(refresh);
});
// Call unsubscribe() on unmount or disable; the bus holds no other refs.
```

Expected: transition-only delivery with sequence numbers for gap
detection; progress stays memory-only and never fires. Recovery is
always a reread of the owning store. Renderers subscribe through
`subscribeV2Events` (`src/lib/extensions-v2/event-client.ts`), which
streams the same payloads from `GET /api/extensions-v2/events` and
shares one `EventSource` across subscribers. Provenance: API v2 typed
bus.

### 9. Migrate workflow state

Prerequisites: an extension with a `V2WorkflowStateStore` envelope.

```ts
await store.migrateTo(2, {
  1: (data) => ({ ...data, packName: String(data.name ?? "") }),
});
```

Expected: transactional per-version steps; failure preserves prior
data and disables with an actionable diagnosis; reset recovers.
Legacy unversioned blobs read as version 0. Provenance: API v2
`extension-data.ts`.

### 10. Add a shelf

Prerequisites: a global list command and one command per verb.

Declare the `shelf` contribution shown under “Extension shelves” and
return a `V2ShelfPage` from the list command. Rows may reference only
the declared verbs, and each row supplies the verb's command input.

```ts
// definition.ts
{ id: "my-tool.list-shelf", title: "Queue", description: "...", scope: "global" }
```
```ts
// handlers.ts
return immediateV2Result({
  items: [{ id: "row-1", label: "sunset", verbs: [{ commandId: "my-tool.accept", input: { word: "sunset" } }] }],
  total: pending.length,
});
```

Mount it with `<ExtensionShelf catalog={catalog} uiState={uiState}
extensionId="my-tool" />` (or use `useV2Shelf` when the sidebar owns
the row). Expected: the shelf appears only while enabled and approved;
rows cap at `visibleRows`; destructive verbs confirm inline; a verb
runs through `/api/extensions-v2/execute`; the badge count is `total`
and a live job shows the pip from `/api/extensions-v2/jobs/summary`.
Provenance: API v2 shelf contract, Auto Tag and Folder Janitor
references.

## Related documentation

- `docs/extensions-v2-migration.md` — v1 retirement record
- `docs/extensions-v2-make-pack.md` — reference extension walkthrough
- `docs/extensions-v2-troubleshooting.md` — failure diagnosis
- `docs/commands.md` — the full command inventory
- `docs/runtime.md` — runtime identity and command inventory
- `docs/architecture/extensions.md` — end-to-end execution traces
