# Native discover: production plan

Status: plan / historical-planning material, not shipped behavior. Nothing in
this document is implemented in `src/`. It is the brief for a **new PR off
`development`** (working name `feat/native-discover`), not for the perf branch
`perf/native-discover-peaks-rust`.

Base: current `development`. Evidence: `RESULTS.md`,
`perf-native/README.md`, `perf-native/results/{A,B,C,C-addendum,D}.md`,
`perf-native/discover-rust`, `perf-native/bench-rust`,
`perf-native/node/discover-production.mjs`, and the production path in
`src/lib/scanner/*`, `packages/yard-core/src/services/library/scan-types.ts`,
`electron/main.cjs` + `electron/main/next-server*.cjs`,
`electron-builder.yml`, `.github/workflows/*.yml`, `next.config.ts`,
`scripts/performance/*`.

No new measurements were taken for this plan. Every number below is quoted
from the reports above and labelled measured / inferred / unverified.

---

## 0. Recommendation in one page

Ship a **Rust sidecar process** first (not a napi-rs addon), behind a flag,
with the existing Node walker as a permanent fallback. The sidecar does
enumeration plus metadata only; DB reconciliation, metadata extraction,
progress and error accounting stay in Node, exactly as today.

Why sidecar:

1. **The scanner runs in two different runtimes.** In a packaged app the
   Next.js server starts *inside the Electron main process*
   (`electron/main.cjs` → `next-server.cjs` → `startProductionServer` in
   `next-server-adapter.cjs`), so Electron 41 / Node 24.15.0 / N-API 10. In
   `scripts/dev-desktop.cjs` the same server code runs in a plain `node`
   process (CI uses Node 22). A `.exe` works in both; an addon is a per-runtime
   artifact and dev/prod ABI parity becomes its own project.
2. **Crash isolation.** The walker touches arbitrary user paths, junctions,
   ACLs, network shares and AV-locked files. A panic, OOM or stack overflow in
   an in-process addon kills the Next server and the UI with it. A child
   process can die, be killed, and be reported without taking the app down.
3. **Cancellation is a `kill()`.** There is no scan-cancel API today; on app
   quit or a scan failure the adapter must be able to stop filesystem work
   immediately. Cooperative cancellation inside an addon is extra state, and
   `worker_threads.terminate()` does not guarantee native code stops.
4. **The measured overhead is affordable at the target size.** 163.2 ms of
   sidecar spawn/transfer/parse on 2.23 MB / 42,000 records against a 2,147.6
   ms production Node baseline. Even after the discovery phase is
   parallelized (Section 8), that is a one-time per-scan cost, not per file.
5. **Packaging risk is already solved twice in this repo.** The app already
   ships `ffmpeg-static` as an external binary and `better_sqlite3.node` as an
   unpacked native module; `electron-builder.yml` already has
   `asarUnpack: **/*.node` and `extraResources`. A sidecar adds one
   `extraResources` entry and one CI build step, not a new ABI pipeline.

Do **not** build both. Design the adapter as a source that can be replaced,
and revisit napi-rs only if the trigger in Section 1.4 fires.

The plan is deliberately skeptical of the prototype numbers: the 74.6 ms and
305.4 ms figures do not include the DB, metadata queue or progress work that
production does, and the 4.6x headline is discovery-only.

---

## 1. Sidecar vs napi-rs addon

### 1.1 What the three measured numbers actually contain

All from `perf-native/results/A.md`, one warm-cache run, 100,000-file fixture,
42,000 files matching the production extension list, 0 usable audio bytes
(the fixture audio files are empty).

| Path | Median / p95 ms | Included | Not included |
| --- | ---: | --- | --- |
| Production Node discover | 2,147.6 / 2,229.0 | `streamAudioFileBatches` walk 735.0 ms (`readdir` with `Dirent`) + 42,000 `fs.stat` via `mapConcurrent(32)` 1,263.2 ms | final sort, hash, DB, metadata queue, progress |
| Rust standalone (`discover-rust --bench`) | 305.4 / 326.4 | **serial** walk, per-entry `metadata()` (size + mtime), UTF-16 sort of 42,000 rows | spawn, serialization, hash (hash is outside the timer) |
| Rust sidecar end-to-end | 468.6 / 529.6 | `spawnSync` + full stdout buffer + `trimEnd/split/split/Number` into 42,000 JS objects | hash (outside the timer), DB, metadata queue |

The ~163.2 ms difference is a **difference of medians**, not an instrumented
IPC measurement (`A.md` says so). It covers process creation, writing
2,233,333 bytes of UTF-8 TSV, and the JS line parser. It is dominated by the
42,000-line JavaScript parse, not by 2.2 MB of pipe traffic: 2.2 MB at
163 ms is only ~14 MB/s, which is far below pipe throughput. A binary or
array-based encoding would cut most of it; the prototype's TSV does not.

Two corrections to the report wording:

- The sidecar timer does **not** include the canonical hash. In
  `perf-native/node/discover-production.mjs`, `runs()` records elapsed before
  calling `fields(final)`, and `hash()` runs in `fields`. The 468.6 ms is
  spawn + transfer + parse only.
- The 305.4 ms standalone is **serial**. The contract harness in
  `perf-native/results/D.md` is **parallel over top-level directories** and
  hashes only relative paths: 255.1 ms baseline, 48–51 ms parallel before the
  UTF-16 comparator, 74.6 ms after it. Its per-entry `metadata()` is used for
  size but the mtime is not in the hash. So the 74.6 ms and 305.4 ms are not
  two versions of the same computation; parallelization is most of the
  difference. That is also the cheapest remaining optimization for the
  production shape (Section 8).

### 1.2 Why the sidecar wins here (and where it does not)

**Packaging.** The sidecar is one MSVC-built `.exe` plus a version resource,
shipped outside the ASAR in `resources/native/`. It is the same artifact for
dev Node 22/24 and Electron 41. The addon must be built per platform/arch,
declared in Next's `serverExternalPackages` (or tracing includes), unpacked
from the ASAR, and loaded by whatever runtime happens to host the server.
Electron 41 has Node-API 10, so a `napi-rs` addon is ABI-stable across Electron
updates — better than the `better-sqlite3` situation, which needs
`@electron/rebuild` and `scripts/rebuild-traced.cjs`. But it is still a second
native build system inside the Next build.

**Crash isolation.** This is the decisive operational argument. An addon runs
inside the process that also serves the UI, the HTTP API and the SQLite
connection. `panic = "abort"` (the profile used by the prototype) exits the
whole app. A sidecar's worst case is a failed scan and a log line; already
applied batches are committed, and removal reconciliation is suppressed for
that root (Section 6). The addon alternative would need `panic = "unwind"` +
`catch_unwind`, which still does not cover OOM, stack overflow, or a bad
`unsafe` block.

**IPC cost vs in-process.** In-process removes the spawn (~10–15 ms, inferred
from `B.md`: 160.5 ms batch IPC vs 144.6 ms same batch standalone) and the
2.23 MB parse. It does **not** remove the need to materialize 42,000 JS path
strings, because `getFilesByPaths` needs them for SQL parameters. Expected
addon total is therefore ~320–380 ms (inferred, **unmeasured**; `A.md`
explicitly says no addon-equivalent parser benchmark was run), not 305 ms.
The realistic saving is ~90–150 ms of the 163 ms at this size.

**Windows / Electron constraints.**

- A console-subsystem child spawned with `windowsHide: true` shows no window.
  Use async `child_process.spawn`, never `spawnSync`: the prototype's
  `spawnSync` blocks the server event loop for the whole scan.
- The exe must live outside the ASAR; `process.resourcesPath` is only defined
  in Electron, not in the dev `node` server, so the adapter needs a documented
  resolution order (Section 5).
- Windows Defender/EDR sees a new unsigned exe. First launch can be slower;
  sign it if/when the app signs anything (today `electron-builder.yml` and
  `release.yml` have no signing configuration).
- Orphan safety: keep the child's stdin pipe open and have the Rust side exit
  on stdin EOF. Electron does not automatically kill children when the main
  process dies.

**Progress and backpressure.** The sidecar streams; a blocked stdout pipe
backpressures the Rust walker while Node is doing SQLite/metadata work. That
is the behaviour the current batch loop already wants. An addon would have to
reimplement this with a `ThreadsafeFunction` or a worker thread, and a worker
that owns the native call cannot share the synchronous `better-sqlite3`
connection, so discovery and reconcile would be split across threads for no
functional gain.

**Blocking the event loop.** A synchronous addon call would freeze the server
for the duration of the walk (hundreds of ms). The async addon path runs on
the libuv threadpool, which `fs` also uses; a long scan can starve unrelated
file IO. The sidecar uses its own process.

### 1.3 The numbers, restated honestly

| Claim | Verdict |
| --- | --- |
| "Rust discover is 7.0x faster than production Node" | True for the measured discovery+stat shape on this fixture/machine. It is **not** a scan speedup: production also does DB and metadata work. |
| "The sidecar is 4.6x faster end to end" | True for the **discovery harness only**. The production scan total is larger than 2.15 s, so the scan-level ratio is smaller. Must be measured (Section 8). |
| "The sidecar costs 163 ms" | Directionally true at 42k records; it is a median difference, includes a JS parser, and is not linear-verified. |
| "An addon would be 305 ms" | False as stated. It would avoid spawn and most parsing; the enumeration and string materialization remain. Expect 320–380 ms, unmeasured. |

### 1.4 Revisit trigger for napi-rs

After the parallel walker lands and the E2E benchmark exists, if **sidecar
spawn + transfer + parse is more than ~50% of the native end-to-end time**, or
if real libraries above ~300k files show IPC dominating the scan, evaluate a
napi-rs addon or a binary (length-prefixed) protocol. Do not pre-build it.
Changing the wire encoding is a protocol version bump; changing the transport
is an adapter swap behind the same seam.

---

## 2. IPC / serialization contract

One child process **per root per scan**. Roots are few, spawn is cheap
relative to a scan, and a per-root process makes root-failure mapping simple.
The process is spawned from the Next server (Electron main when packaged, the
dev `node` process in development).

### 2.1 Invocation

```
foleyard-discover --protocol 1 --root <ABSOLUTE_ROOT> --max-depth <N> --extensions <list>
```

- `--root`: the already-normalized `validation.normalizedPath` from
  `validateLibraryRoot`. Use `std::env::args_os()` (not `args()`), because a
  Windows path is not guaranteed to be valid UTF-8 on other platforms.
- `--max-depth`: from `streamAudioFileBatches` options, default 128.
- `--extensions`: comma-separated, lowercase, no dots, **passed from Node**
  from `SUPPORTED_AUDIO_EXTENSIONS`. Do not hardcode the list in Rust: it is a
  `yard-core` contract and will drift.
- stdin: kept open as a liveness channel. EOF means "parent is gone, exit
  now".
- stdout: protocol only. stderr: bounded diagnostics (last ~8 KB), never
  parsed.
- Spawn with `windowsHide: true`, `stdio: ["pipe", "pipe", "pipe"]`.

### 2.2 Output lines (UTF-8, LF, no BOM)

Line 1, one JSON object:

```json
{"kind":"header","protocol":1,"program":"foleyard-discover","version":"0.1.0","buildId":"<git-sha>","root":"C:\\Music","order":"walk","maxDepth":128}
```

Then zero or more record lines. Prefix-tagged TSV, because a path can begin
with any character and the parser must not guess:

```
R\t<rel>\t<size>\t<mtimeMs>
S\t<rel>\t<errno>
E\t<scope>\t<errno>\t<relpath>\t<message>
Z\t<status>\t<records>\t<statErrors>\t<walkErrors>\t<truncated>
```

| Field | Type | Encoding and constraints |
| --- | --- | --- |
| `rel` | string | Path relative to `--root`, `/` separators, **never** absolute, no leading `/`, no empty segment, no `..` segment, no NUL. Escaped: `%`→`%25`, TAB→`%09`, LF→`%0A`, CR→`%0D` (single pass; `%` first). Backslash is literal. |
| `size` | `u64` | Decimal, no sign, no leading zeros except `0`. Must be ≤ `Number.MAX_SAFE_INTEGER` when parsed. |
| `mtimeMs` | `i64` | Decimal **signed** integer milliseconds (Node `Math.trunc(stat.mtimeMs)` semantics). Optional leading `-`, no `+`, no fraction, no leading zeros except `0`. Pre-1970 is negative where Node is negative (Section 4). |
| `errno` | string | Node-style code (`EACCES`, `EPERM`, `ENOENT`, `UNKNOWN`) or `OTHER`; free-form in `E` messages. Must not contain TAB/LF/CR; percent-escape the same set. |
| `scope` | enum | `dir` (readdir/deep failure), `entry` (dirent/file-type failure), `root` (root read failure). Stat failures use an `S` line, not an `E` line. |
| `status` | enum | `ok` (no errors of any kind), `partial` (completed with errors), `failed` (root could not be read; may still have emitted records). |
| counts | `u64` | Exact event counts. `records` must equal the number of `R` lines; `statErrors` must equal the number of `S` lines; `walkErrors` may exceed the number of `E` lines because `E` is capped. |

`truncated` is `0` or `1`: `1` means `E` lines were capped (100). Counts stay
exact.

Record semantics:

- `R` = audio file with usable metadata. Node adds it to `seenPaths`, calls
  `onDiscover`, and upserts/touches it without a further `stat`.
- `S` = the file was discovered but its metadata could not be read. Node adds
  it to `seenPaths`, calls `onDiscover`, increments the error count, and does
  **not** upsert or touch. This mirrors production, which adds the path to
  `seenPaths` **before** `stat` and then skips the failed file
  (`reconcile.ts` lines 24–33).
- `E` = a walk/dir/entry failure. `relpath` is root-relative for `dir`/`entry`
  and empty for `root`; `message` is percent-escaped the same way as `rel`.
  Node routes `dir` and `root` to `onError` (which marks the root unhealthy);
  `entry` goes to the error count only (Section 3).
- `Z` is written exactly once, after all records, even when a root fails, if
  the process is still alive. A missing `Z` is a truncated stream.

### 2.3 Order, batching, sorting

- Production **does not require a sorted stream**. The current walk order is
  already unspecified (DFS over `readdir` order). Do not sort in the sidecar
  in the default mode: the global UTF-16 sort costs ~23 ms at 100k and delays
  the first batch until the whole walk finishes. Sort only in the parity
  harness, in Node, where `<` is native.
- Node accumulates `R`/`S` lines into batches of **500** (the existing
  `DISCOVERY_BATCH_SIZE`) and calls the reconcile variant per batch. This
  preserves the current DB write shape and the metadata-queue admission
  cadence.
- `arrivals`/auto-tag job order becomes walk order instead of Node's
  `readdir` order. Both are unspecified today; this is not a contract change.
  If a determinism-sensitive consumer appears, sort per batch in Node, not
  globally in Rust.
- `--order sorted` exists only for tests/debugging and is not used by the app.

### 2.4 Versioning and failure markers

- `protocol` is an integer, currently `1`. Node has one supported constant and
  no negotiation. Any mismatch → do not parse further, fall back, log once.
- The header is required within **10 s** of spawn (AV first-run can be slow).
- Exit codes: `0` = protocol completed (including `Z status=failed`); `2` =
  usage/unsupported arguments; `70` = panic after the header (panic hook
  writes a short `E ... root` line first when possible). Any nonzero exit is a
  transport failure to Node.
- A malformed line, a count mismatch, an out-of-root path, or a `Z` without a
  header is a **protocol failure**. Node never trusts partial parsed state
  from that line onward.
- Handle `EPIPE`/`BrokenPipe` on stdout by exiting quietly with `0`-ish
  status, not by panicking. A killed parent must not produce a panic dump.

### 2.5 Node-side adapter shape

New `src/lib/scanner/native-discover.ts`:

```ts
type DiscoveredRecord =
  | { kind: "file"; path: string; size: number; mtimeMs: number }
  | { kind: "seen"; path: string }; // stat failed

streamDiscoveredRecordBatches(root, options): AsyncGenerator<DiscoveredRecord[], void, void>
```

The adapter reconstructs the absolute path as
`path.join(root, ...rel.split("/"))` and then asserts it is inside `root`.
It never uses `path.resolve` on the wire path (that would allow `..` escapes),
and it rejects absolute/`..` segments before joining. `path.join` on Windows
reproduces the exact strings production stored (`readdir` + `join`).

`FileSystemSeam` gains an optional record-based capability; `ScanRunner` picks
native only when `fs` is the real seam and the flag is on. Fake seams in tests
keep the Node path.

---

## 3. Error handling

The production rules being preserved (`src/lib/scanner/discovery.ts`,
`reconcile.ts`, `scan-runner.ts`):

1. `readdir` failure or max-depth rejection → `onError(dir, error)` →
   `discoveryFailed = true`, `incrementScanErrors()`; the walk continues.
2. An unreadable file **metadata** during reconcile → `incrementScanErrors()`
   only; it does **not** make the root unhealthy, and the path was already
   added to `seenPaths`, so the file is not marked removed.
3. A root that cannot be read → `onError(root, error)` → unhealthy, continue
   with the next root. (`validateLibraryRoot` runs first; a root that fails
   there never reaches discovery.)
4. Any `onError` at all makes `healthyRoots` exclude the root, which suppresses
   `markRemovedFiles` for that root. This is the safety property that prevents
   a permission failure from deleting index rows.

Native mapping:

| Native event | Node action | Root healthy? |
| --- | --- | --- |
| `E scope=dir` | `onError(dir, synthesizedError)` | no |
| `E scope=root` | `onError(root, synthesizedError)` | no |
| `E scope=entry` | `incrementScanErrors()` | **yes** (per-file class) |
| `S` line (stat failed) | add to `seenPaths`, `onDiscover`, `incrementScanErrors()` | **yes** |
| `Z status=partial` | nothing extra (errors already counted) | no (if any walkErrors) |
| `Z status=failed` | `onError(root, error)` | no |
| process crash / missing `Z` | see Section 6 | no |

Consequences that must be tested, because they are easy to get wrong:

- `S` lines exist so that a stat failure does not turn into a removal. The
  prototype's current "skip the file" behaviour would diverge here.
- A stat failure must not set `discoveryFailed`; only dir/root failures do.
- Error counts must equal the number of `onError`/`S` events. Do not
  double-count when a root also gets a synthesized error at `Z`.
- `E` detail lines are capped; counts are not. The UI only exposes counts, so
  detail is for logs.

What is reported: `ScanStatus.errors`/`failed`, the per-root healthy set (via
the existing suppression of removals), and one structured log line per scan
(Section 9). What is swallowed: the message text of most per-file errors
(bounded sample only), and individual stat failures that production also
swallows into the count.

---

## 4. Symlinks, paths and mtime

### 4.1 Symlinks and junctions

Production uses `fs.readdir(..., { withFileTypes: true })` and only accepts
`entry.isFile()`; symlinks and junctions report `isSymbolicLink: true` with
`isFile()`/`isDirectory()` false on Windows (verified in `A.md`). Therefore
production **never includes symlinked files and never descends a junction or
symlink**. The Rust walker uses `DirEntry::file_type()` (lstat semantics, no
follow) and skips anything that is not `is_file()`/`is_dir()`. This matches and
must not change. Do not add `follow_links`.

`entry.metadata()` is only called after `is_file()` is true, so it does not
follow a link either. On POSIX the same rule applies: symlink to a file is
skipped.

### 4.2 Path strings

- `rel` is relative to the normalized root, uses `/`, preserves the exact
  on-disk name (no case folding, no short-name expansion, no Unicode
  normalization).
- Windows filenames are UTF-16. Rust converts with `to_string_lossy`; Node
  decodes `readdir` names to JS strings. For valid Unicode these agree. For
  unpaired surrogates they may not (Rust `U+FFFD`, Node may preserve or also
  replace). This is a known residual risk from `A.md`; the parity gate must
  include a name with an unpaired surrogate (created with the `\\?\` prefix if
  the filesystem allows it). If the two runtimes cannot agree, switch the wire
  format for `rel` to UTF-16 code units or WTF-8 in protocol v2 **before**
  shipping; do not paper over it in the hash.
- Extension matching must follow `createExtensionMatcher`, not
  `Path::extension()`. Node takes the substring after the **last** `.` and
  lowercases it. Consequences: a file named exactly `.mp3` matches production
  (`lastIndexOf(".") === 0`), `foo.` does not (`"."`), and `a.b.c.FLAC`
  matches `.flac`. `Path::extension()` returns `None` for `.mp3`, so using it
  would be a parity bug. Implement the last-dot rule over the encoded OS
  string (ASCII case-insensitive) and add fixtures for `.mp3`, `foo.`, and
  `a.b.c.FLAC`.

### 4.3 mtime: Node is authoritative

The DB stores `Math.trunc(stat.mtimeMs)` as an integer
(`reconcile.ts` line 44; `ScanFileRecord.mtimeMs` in `scan-types.ts`).
Change detection compares the stored integer with the new value, and
`waveform-cache.ts` uses raw `stat.mtimeMs` in its identity. A native value
that differs from Node's causes:

- a one-time unnecessary upsert and metadata refresh for affected files, and
- **repeated churn** whenever the scan alternates between native and Node
  (fallback), because each writer sees the other's value as a change.

Therefore: **Node/libuv `fs.stat` is the contract oracle.** The native side
implements a `node_mtime_ms()` compatibility function, not a "correct Unix
timestamp" function. Specifically:

- Post-1970: milliseconds with `Math.trunc` toward zero, derived from the same
  seconds/nanoseconds split Node uses. Compute seconds and sub-second
  separately in `f64`; do **not** convert the full epoch-nanosecond count to
  `f64` first, because at 2026 epoch magnitudes the double has ~256 ns
  granularity and can round across a millisecond boundary where the split
  computation does not.
- Pre-1970 on POSIX: signed negative, truncating toward zero (matches
  `Math.trunc`).
- Pre-1970 on **Windows**: Node/libuv reports the timestamp through an
  unsigned 32-bit seconds value (a 1960 file reads as a ~2096 date; `A.md`
  documents this empirically). Reproduce Node's observed value, including the
  wrap. Do not "fix" it to a true 1960 timestamp while Node is the fallback:
  the DB would alternate. A one-time correct-timestamp migration is a separate
  decision that must change both paths and the waveform identity together.
- Derive the exact expression from a Node-generated table on Windows, not from
  a prose formula. The test asserts `native === node` for a matrix of dates
  (1960, 1969-12-31T23:59:59.999, 1970-01-01, 2038, sub-millisecond values,
  a far-future value), not `native === expected`.

The prototype currently returns signed pre-1970 values on Windows
(`discover-rust/src/main.rs` comment lines 41–45). That is a deliberate
divergence and **must be removed in the production crate**.

### 4.4 Metadata freshness

On Windows, `DirEntry::metadata()` is served from the directory enumeration
(no extra syscall). That is a large part of the measured win: production does
`readdir` **plus** 42,000 `stat` calls; the native walk does one pass. It also
means the size/mtime can be a few microseconds older than a separate `stat`
would return, and on SMB/network shares the cached directory metadata may be
staler. This is acceptable for a scanner (the next scan corrects it), but the
plan must:

- verify it on local NTFS in parity, and
- **not enable native discovery on UNC/network roots** in the first release
  unless shadow data shows no mismatch; otherwise use a per-root Node fallback
  or add a `--fresh-stat` mode (which would re-create the 1.26 s stat cost).

A file deleted between enumeration and reconciliation is the related race.
Production lists it, then `fs.stat` fails in `processDiscoveredBatch`, so it
counts an error, stays in `seenPaths`, and is not upserted. Native may emit an
`R` record from cached directory metadata before the delete is visible. The
row is then one scan stale (the next scan marks it removed). This is accepted
and documented rather than solved with a fresh stat per file.

---

## 5. Windows packaging and build

### 5.1 Repository layout

```
native/foleyard-discover/
  Cargo.toml            # bin crate, Cargo.lock committed
  src/main.rs
  build.rs              # stamps build id/version resource
  tests/
native/bin/win32-x64/   # gitignored build output
scripts/native-discover/build.cjs
scripts/native-discover/parity.mjs
scripts/native-discover/make-fixture.mjs
```

Release profile: `opt-level = 3`, `lto = "fat"`, `codegen-units = 1`,
`panic = "abort"`, `strip = "symbols"`, static CRT
(`+crt-static`) so the exe does not need a VC++ redistributable. Pin the
toolchain with `rust-toolchain.toml` (the measurements used 1.95.0; pin an
exact stable and bump deliberately). Never commit `target/`; add
`native/bin/` and `native/**/target/` to `.gitignore` in the implementation PR.

Use `panic = "abort"` here (unlike an addon): the process boundary is the
isolation, and a panic hook that writes a short diagnostic to stderr is enough.

### 5.2 Where it ships

Add to `electron-builder.yml`:

```yaml
extraResources:
  - from: staged-docs/foleyard-docs
    to: foleyard-docs
  - from: native/bin/win32-x64
    to: native
```

Packaged location: `path.join(process.resourcesPath, "native", "foleyard-discover.exe")`.
It is outside the ASAR, so it can be executed. Do not put it in the ASAR and
rely on unpacking; `extraResources` is the explicit boundary.

Resolution order in the adapter:

1. `FOLEYARD_NATIVE_DISCOVER_PATH` (dev/QA override).
2. `process.resourcesPath/native/foleyard-discover.exe` when
   `process.resourcesPath` is defined (Electron).
3. `<repo>/native/bin/win32-x64/foleyard-discover.exe` for the dev Next
   process, rooted at `process.cwd()`.
4. Otherwise unavailable → Node path, log once.

`build:desktop`, `release:build` and `release` must run
`node scripts/native-discover/build.cjs` before `electron-builder` (same place
as `clean-binary.cjs` / `rebuild-traced.cjs`). A clean checkout building a
desktop app now needs Rust; document that, and provide
`FOLEYARD_SKIP_NATIVE=1` for local builds that only need the fallback. When
skipped, create the empty `native/bin/win32-x64` directory so packaging still
succeeds; the release workflow asserts the exe exists (like the docs-manifest
assertions in `release.yml`) so a release cannot silently ship without it.

### 5.3 Signing

There is no code-signing configuration today (`electron-builder.yml` has no
certificate settings; `release.yml` has no `CSC_*`). Match the current
posture: the exe is unsigned like the installer. If signing is introduced,
sign the sidecar with `signtool` **after** `cargo build` and **before**
packaging; electron-builder does not sign `extraResources`. Add a Windows
version resource (`VERSIONINFO` with product name, version, company) either
way — unsigned spawned binaries without version metadata look worse to EDR.

### 5.4 CI

Add a job `native-discover` on `windows-latest` (separate from `check` so the
existing job stays fast):

- `dtolnay/rust-toolchain` with the pinned toolchain;
- `Swatinem/rust-cache` scoped to `native/foleyard-discover`;
- `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
  `cargo test --locked`;
- `cargo build --release --locked` and stage the exe;
- `node scripts/native-discover/parity.mjs --files 5000` (generated fixture);
- the same parity run under the app runtime:
  `ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe scripts/native-discover/parity.mjs --files 5000`
  (Electron is a devDependency, so it is installed by `bun install`).

`release.yml` builds the native exe before `release:build` and asserts:

- `native/bin/win32-x64/foleyard-discover.exe` exists;
- `foleyard-discover --version` prints the expected version/protocol/build id;
- the packaged installer contains `resources/native/foleyard-discover.exe`
  (inspect `dist-electron/win-unpacked` before NSIS, or the unpacked app
  after packaging).

Platform policy:

- **Windows x64 first.** `electron-builder.yml` only declares `win: nsis`, so
  that is the only shipping target.
- **Windows arm64**: not shipped today. If it is added, build a second exe and
  enable native only when `process.arch` matches; otherwise Node fallback.
- **macOS/Linux**: no packaging exists; do not build. The Node fallback is the
  portability story.

---

## 6. Fallback to the Node path

The Node path is permanent. Native discovery is a capability, not a
replacement. The adapter is "fail closed to Node".

### 6.1 Capability resolution

- At first scan, check the exe exists and is executable. Cache
  `nativeAvailable` for the process; do not re-probe every scan (repeated
  probes hit AV).
- Missing/unreadable/wrong-arch exe → `nativeAvailable = false`, one log line,
  Node path. No user-visible error.

### 6.2 Startup failure (before any batch is applied)

Cases: `spawn` returns `ENOENT`/`EACCES`/`UNKNOWN`, no header within 10 s,
header protocol mismatch, or the process dies before the first `R` batch.

Action: kill/discard, mark native unavailable for the process, run the **Node
walker for that root immediately**, log `fallback=startup reason=...`. This is
safe because no native batch touched the DB or counters.

### 6.3 Failure after a batch has been applied

Cases: crash mid-scan, missing `Z`, malformed line, count mismatch, path
outside the root, `Z status=failed` after some records.

Action:

- Keep the batches already reconciled; they are real rows and real
  `seenPaths`. Upserts are idempotent.
- Mark the root **unhealthy**, so `markRemovedFiles` does not run for it.
  Without this, a partial `seenPaths` would mark live files as removed.
- Do **not** run an inline Node re-walk of that root in the same scan.
  Re-walking would double `discovered`/`added`/`updated` counts and
  double-count errors. Abort this root, increment one error, finish the scan
  (`errors > 0`), and let the next scan use Node.
- Disable native for the rest of the process so the user's immediate retry
  uses Node.
- Keep other roots going; a failure on one root is not a scan failure.

Invalid/partial output is never "repaired" by guessing. Any record line that
fails validation invalidates the stream from that point; the already-applied
prefix stays as above.

### 6.4 Process lifetime

- Kill the child on scan end, scan failure, and app quit
  (`process.on("exit")` synchronous kill, plus stdin close).
- The sidecar exits on stdin EOF if the parent dies unexpectedly.
- Never leave an orphan scan process running against a library after the app
  closes; it would hold directory handles and compete with the next launch.

### 6.5 What "partial results" means to the user

The scan summary shows `errors > 0` and no removals for the affected root.
Already-added/updated files are correct. The next scan reconciles the rest.
No special UI is needed; this is the same visible outcome as a permission
error today.

---

## 7. Parity test gate

A faster run with a different hash is FAILED (`perf-native/README.md` rule).
The gate is a merge blocker for the discover PR.

### 7.1 What must match

For each root and fixture, after sorting both sides in Node with the JS
comparator (`a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0`):

1. `rel` strings are byte-for-byte identical after `/` normalization.
2. `size` is identical.
3. `mtimeMs` is identical, including sign, truncation and the Windows
   pre-1970 wrap.
4. The canonical hash is identical:
   `sha256(records.map(r => `${r.rel}\t${r.size}\t${r.mtimeMs}`).join("\n"))`.
5. `records`, `statErrors`, `walkErrors`, `discovered` and `indexed` counts are
   identical (Section 3 mapping).
6. The set of `seenPaths` is identical, including stat-failed paths (the `S`
   case), and therefore removal decisions are identical.
7. The healthy/unhealthy root decision is identical for every error fixture.
8. The extension filter matches the Node rule (`.mp3`, `foo.`,
   `a.b.c.FLAC`, uppercase).

Sorting is a test concern only. UTF-16 comparison is `encode_utf16().cmp()` in
Rust if the Rust test computes the hash itself; the production stream is
unsorted. The oracle hash is always computed in Node.

### 7.2 Fixtures

Small, committed generator (`scripts/native-discover/make-fixture.mjs`),
gitignored output:

- ASCII tree with 20 dirs and mixed nesting.
- Non-ASCII names (NFC/NFD pairs), and a name with a character that exposes
  the UTF-16 vs UTF-8 order difference: `U+E000` (private use) vs `U+10000`
  (supplementary) — UTF-16 sorts `U+10000` first, UTF-8/code-point order does
  not.
- `%`, spaces, `#`, `&`, `'`, `(`, `)` in names.
- Names that are exactly `.mp3`, `foo.`, `a.b.c.FLAC`, `UPPER.MP3`
  (`foo.` only on POSIX; NTFS strips trailing dots).
- An empty directory, a root with one file, a root with no audio.
- Depth 130 tree (max-depth error path; files at depth 128 are included,
  descent at 128 is rejected).
- A file symlink and a directory symlink; a Windows junction. All must be
  skipped, and the junction must not be descended.
- A directory made unreadable for the test user (Windows ACL deny; hosted
  runners are admin). Restore after the test.
- A file whose metadata cannot be read (delete it between the list and the
  stat is racy; instead use an ACL deny on the file, or an open handle with a
  deny-read share mode).
- File sizes 0, 1, 4 GiB (sparse where possible).
- mtime matrix (Section 4.3), including pre-1970.
- A name with an unpaired surrogate (best effort, under `\\?\`); if the
  runtimes disagree, stop and fix the wire encoding, do not allowlist it.

The original 100,000-file `benchmarks/cross-lang/fixtures/discover` tree is
**not** in git (gitignored, "must not be regenerated") and its 42,000 audio
files are empty. Use it for a local/manual 100k parity run when present; CI
must generate its own tree.

### 7.3 CI vs local

- CI (`windows-latest`): generated ~5,000-file tree + all edge fixtures,
  under Node 22 **and** under Electron 41 with `ELECTRON_RUN_AS_NODE=1`.
  Target < 60 s for the parity step.
- Local/manual (perf machine): the 100k fixture with the exact command in the
  PR, expected count 100,000 / 42,000 and the hash reported by the PR. This is
  the number reviewers compare with `A.md`.
- No timing requirement in CI. Parity is correctness only; perf numbers come
  from the benchmark (Section 8), not the test.

### 7.4 mtime and UTF-16 canonicalization are part of the gate

- The mtime table is generated by Node on the same machine and compared to the
  native value; do not commit a hard-coded "correct" timestamp table.
- On Windows the expected value for 1960 is Node's wrapped value, not
  `-315619200000`.
- The sort test must use a pair where UTF-8 and UTF-16 order disagree.

---

## 8. End-to-end benchmarking against the production path

The existing numbers are not a scan benchmark. The discover PR must add one
and put the report + raw JSON in the repository (the `benchmarks/` tree stays
gitignored; JSON is mirrored like `perf-native/results/raw/`).

### 8.1 Why the numbers differ (the known gap)

| Number | What it measures | Why it is not the production scan |
| --- | ---: | --- |
| 74.6 ms | contract harness discover (`D.md`) | parallel top-level dirs; hashes **paths only**; no size/mtime hash; no spawn; no DB |
| 255.1 ms | same harness, pre-parallel baseline | serial; still path-only, no DB |
| 305.4 ms | `discover-rust --bench` (`A.md`) | serial; size+mtime; UTF-16 sort included; no spawn; no DB |
| 468.6 ms | sidecar end-to-end (`A.md`) | adds spawn + 2.23 MB TSV + JS parse; no DB; hash outside |
| 2,147.6 ms | production Node discovery+stat (`A.md`) | `readdir` + 42,000 `fs.stat`; no DB, no metadata queue, no progress |
| unknown | **production `ScanRunner` total** | adds `getScanCleanupRows`, `getFilesByPaths`, touch/upsert, metadata admission (capacity 500), extraction, removal, `ANALYZE`, progress |

The production scan can be dominated by DB and metadata work, not discovery.
`metadata-queue.ts` has a 500-waiting-job admission bound; discovery is
**paused** while the queue is full. A native discovery that is 4x faster can
still be hidden behind an unchanged metadata path. The benchmark must show
both the phase split and the total.

### 8.2 Fixture

`scripts/native-discover/make-fixture.mjs --out benchmarks/native-discover/library --files 100000`
(gitignored):

- 100,000 files, 42,000 matching the production extensions, 58,000 other.
- Audio files are small but valid WAVs (44-byte PCM header + a few frames),
  because production metadata extraction must actually run. The shared 100k
  fixture's empty files cannot be used here.
- Two layouts: sharded (20+ top-level dirs, to exercise the parallel walker)
  and flat (one directory with 100,000 files, the worst case for top-level
  parallelism). Report both; do not hide the flat case.
- Controlled mtimes so change detection is deterministic.

### 8.3 Harness

Extend `scripts/performance/` (which already builds the real TypeScript with
Bun and drives the real `ScanRunner`):

`scripts/performance/scan-native.mjs`:

- Same real dependencies as `run.mjs`: `ScanRunner`, `SqliteAudioFileRepository`,
  `createDatabaseConnection`, `extractMetadata`, `RealFileSystemSeam`.
- Variant A: Node seam. Variant B: native seam (`NativeFileSystemSeam`), same
  batch size 500, same metadata queue capacity/concurrency, same DB schema.
- Seed one baseline DB with a Node scan, close it, copy it for each run so the
  unchanged-rescan scenario starts identical.
- Scenarios: new index (empty DB), unchanged rescan, 1% modified (touch 420
  files), and one locked-directory root for the error path.
- ABBA ordering across variants to control Windows cache/AV drift; 1 warmup +
  5 measured runs; report median and p95 (p95 = max of 5, as in the perf
  report). Serialize with the same global mutex idea as `run-timed.ps1` so
  nothing else runs during a sample.
- Record: total; phase durations (validating/discovering/indexing/metadata/
  cleaning); time to first batch; metadata admission stalls; event-loop delay
  p50/p95/max (`monitorEventLoopDelay`); CPU; RSS snapshots; DB row checksum
  (sorted `path,size,mtime`) and counts for both variants.
- Run the same harness under the packaged Electron runtime at least once, not
  only plain Node.

### 8.4 Acceptance thresholds (provisional, to be replaced by the measured report)

- Native walk (spawn to last record, excluding reconcile) at least **3x**
  faster on the 100k sharded fixture, and at least **1.5x** on the flat
  fixture.
- Discovery phase (walk + per-batch DB admission) at least **1.5x** faster on
  sharded and at least **1.2x** on flat.
- Unchanged 100k rescan **total** at least **1.3x** faster.
- New-index 100k scan **total** at least **1.15x** faster (metadata dominates).
- No phase regresses by more than 5%.
- Event-loop p95 is not worse than the Node variant; no single block longer
  than 100 ms caused by parsing a batch.
- Peak RSS no more than Node + 50 MB.
- Exact DB checksum equality.

If the total does not move because metadata/DB dominates, say so in the PR
and scope the feature to "faster discovery", not "faster scans". Do not quote
the 4.6x discovery ratio as a scan result.

### 8.5 What must be measured but is not today

- Parallel production walker (top-level dirs) with size+mtime; the 51 ms
  contract number suggests large headroom, but it is path-only and unverified
  for the production shape.
- Sidecar vs addon at the same workload (only if Section 1.4 fires).
- 1M-file library, UNC/network root, cold cache (documented as warm-cache
  only today), AV interference.
- Packaged-app scan, not just the harness.

---

## 9. Rollout and feature flag

No remote telemetry exists in this app. "Telemetry" here means structured
local logs: in the packaged app the Next server's console is captured into the
desktop log by `electron/main/next-server.cjs`; in development it goes to the
Next/dev terminal. The scan summary (`ScanStatus`) is the other local signal.

Flag: `FOLEYARD_NATIVE_DISCOVER = 0 | shadow | 1` (default `0` in the first
PR), read once per process. Optionally back it with a hidden settings key so a
packaged beta can be switched without an env var; no UI work in v1.

Stages:

1. **Land dark.** Crate, adapter, tests, packaging, flag default `0`. No
   behavior change. Verify the installer contains the exe and the app logs its
   version at startup.
2. **Shadow (internal/dev builds, Windows x64).** Run native and Node walks
   for the same root, compare canonical hashes and error counts, discard the
   native result. Log only aggregate mismatch data. This doubles discovery IO;
   do not enable for users.
3. **Opt-in beta.** Flag `1` for testers. Fallback on any failure. Collect
   logs from real libraries (including network roots if testers have them).
4. **Default on, Windows x64.** Keep the env kill switch. Roll back by
   defaulting the flag to `0` in a patch; no migration is needed because the
   native path writes the same rows as Node.

Log line per scan (single line, structured key=value):

```
native_discover outcome=used|fallback|aborted reason=<start|crash|protocol|root|missing>
root="<path>" protocol=1 build=<id> records=<n> statErrors=<n> walkErrors=<n>
nativeMs=<n> parseMs=<n> fallbackMs=<n> batches=<n>
```

Aggregate counters to watch (from logs, manually in v1): fallback rate,
protocol failures, mismatch count in shadow, error-count deltas vs Node on the
same library, scan p95, app crashes during scans. There is no dashboard; state
that limitation in the PR rather than implying monitoring exists.

Rollback triggers: any mismatch on a real library, any crash attributable to
the sidecar, fallback rate above a few percent, or scan totals worse than
Node. The flag is the rollback; the binary can stay shipped and unused.

---

## 10. Native peaks afterwards

Treat peaks as a second PR after discover ships and the sidecar/flag
infrastructure is proven. Do not bundle it into the discover PR.

### 10.1 What the prototype actually showed

From `RESULTS.md` / `B.md`, three integer PCM fixtures, warm cache, harness
shape:

| Path | 24-bit file | Total (3 files) |
| --- | ---: | ---: |
| Production `generateWaveform` | 223.2 ms | 392.5 ms |
| Rust specialized, single `fs::read` | 24.7 ms | 144.6 ms |
| Rust mmap | 27.3 ms | 156.6 ms |
| Rust batch sidecar + 6,144 B IPC | 24.7 ms | 160.5 ms |

The 24-bit decode is 9.0x faster and the total 2.7x, but this is
**prototype/harness-shaped**: three files, no HTTP route, no cache lookup, no
`stat`/identity check, no ffmpeg path, no slot admission, no large-file RSS.
The production endpoint's latency includes all of those, so the user-visible
gain is smaller than 2.7x. Do not quote the total as an endpoint win.

### 10.2 Reuse vs new work

Reuse: the sidecar protocol/style, build/CI/packaging/signing path, fallback
policy, flag, and parity-fixture generator. New work:

- **Format coverage.** Production `generateWaveform` supports integer PCM
  8/16/24/32 and float 32/64, including `WAVE_FORMAT_EXTENSIBLE`. The
  prototype supports 16/24 only and returns the neutral waveform for
  everything else. Wiring it as-is would flatten 8/32-bit and float files:
  a behavior change, not an optimization. Either implement all formats with
  the same accumulation order, or return `unsupported` per file and let Node
  generate that file. Per-file fallback is acceptable and much smaller.
- **`supported` flag.** Production returns `{ peaks, supported }`:
  `supported: false` for bad/missing input, `true` for valid PCM even with
  zero frames. The prototype returns only peaks. The wire contract must carry
  `ok | unsupported | error` and Node must map it to production's exact
  `neutral()`/`supported` behavior.
- **Chunked read, not whole-file.** The prototype `fs::read`s the whole file.
  A 5-minute 24-bit stereo file is ~86 MB; long/high-rate files are much
  larger. Read in bounded chunks (1–4 MB) with the production frame/bin
  boundaries preserved. Chunk size must not change the result (bin/count
  accumulation is order-sensitive, not chunk-sensitive). mmap was slower and
  adds truncation/SIGBUS-style hazards; keep it rejected.
- **Accumulation order.** Frame ascending, channel ascending, `f64` sums,
  `min(1, abs)`, per-bin mean, divide by max with the 0.001 floor. No SIMD
  reassociation unless proven bit-identical; a different float order changes
  the hash even when it "looks the same".

### 10.3 Transport

Peaks are requested per file from `/api/waveform` and cached
(`waveform-cache.ts`), not scanned in bulk. Per-request process spawn is
acceptable only because the 24-bit decode saving is large, but it is wasteful
for short files (an 18 ms mono file plus ~10–15 ms spawn). Use a **long-lived
worker** (1–2 processes, request IDs, framed in/out) or an addon evaluated
under the Section 1.4 rule. Respect `withGenerationSlot`'s **2 concurrent
generations**; map cancellation to killing/restarting the worker, and keep
compressed formats on the existing ffmpeg path (`decodeWaveform`), including
`.aif/.aiff`, which production currently routes through ffmpeg even though
they are PCM.

Failure handling must match production: missing/short read → `neutral()`
(`supported: false`); a file that changes during generation is detected by
`waveform-cache.ts`'s before/after `stat`, which stays in Node; native errors
must not bypass that check. Native peaks must never throw into the route; the
route's current 500 behavior for generation failure stays as the last resort.

---

## 11. Done criteria for the discover PR

- [ ] `native/foleyard-discover` builds `--locked` on `windows-latest`; fmt,
      clippy `-D warnings`, and unit tests pass; `Cargo.lock` committed;
      toolchain pinned.
- [ ] Adapter implements the record-based seam with a Node variant and a
      native variant; flag default `0`; Node path byte-for-byte unchanged
      when off.
- [ ] `S` (stat-failed) records add to `seenPaths` and increment errors
      **without** marking the root unhealthy; dir/root errors **do** mark it
      unhealthy; removal behaviour is identical on an error fixture.
- [ ] Parity: exact hash and counts on the edge fixture set under Node 22 and
      Electron 41; exact hash on the 100k fixture locally; no allowlisted
      mismatches.
- [ ] mtime table matches Node on Windows including pre-1970; POSIX signed
      negative verified in a unit test.
- [ ] UTF-16 sort divergence fixture (U+E000 vs U+10000) passes.
- [ ] Extension matching follows the Node last-dot rule (`.mp3`, `foo.`,
      `a.b.c.FLAC`).
- [ ] Fallback tests: missing exe, header timeout, version mismatch, crash
      before first batch (inline fallback), crash after first batch (abort +
      unhealthy + no inline re-walk), malformed line, count mismatch.
- [ ] `release:build` produces an installer containing
      `resources/native/foleyard-discover.exe`; release CI asserts it; the
      app logs the sidecar version at first scan; no console window; no orphan
      process after app quit.
- [ ] E2E benchmark report + raw JSON committed: 100k sharded and flat,
      new-index and unchanged, phases, event-loop delay, RSS, DB checksum;
      thresholds from Section 8.4 met or explicitly reported as not met.
- [ ] Shadow run on at least one real library (and one network root if
      available) with zero mismatches before default-on.
- [ ] Docs: update `docs/scanning.md` (discovery path, fallback, flag) and add
      `docs/adr/native-discovery.md` recording sidecar-vs-addon, Node as the
      mtime oracle, symlink policy, and the fallback rules.
- [ ] No `target/`, `native/bin/`, or generated fixtures committed.

---

## 12. Assumptions and open questions

Assumptions:

- Base branch is `development` (per the task); the remote default is `main`,
  so the PR must explicitly target `development`.
- Windows x64 is the only shipping target (`electron-builder.yml` has only
  `win: nsis`).
- There is no remote telemetry, so rollout evidence is local logs plus
  reviewer-run benchmarks.
- The production scan path stays in Node; no DB or schema change is needed.

Open / to verify during implementation:

- Does `to_string_lossy` match Node for unpaired-surrogate filenames on
  Windows? If not, the path encoding must change before the gate can pass.
- Do cached `DirEntry::metadata()` size/mtime values match `fs.stat` on
  quiescent local NTFS in every tested case? On SMB they may not; decide the
  network-root policy from shadow data.
- Exact libuv pre-1970 Windows expression; derive from Node, not prose.
- Real-world share of scan time that is DB/metadata rather than discovery at
  100k and 1M files; this decides whether the feature's honest claim is
  "faster discovery" or "faster scans".
- Whether a parallel production walker should land in the same PR or after
  the sidecar (it changes the measured baseline and may reduce the sidecar's
  relative advantage). Recommended: land serial native first for a clean
  sidecar-vs-Node comparison, then parallelize as a separate measured step.
- Signing policy (none today); decide before default-on if EDR reports appear.

---

## 13. Sources read for this plan

- `RESULTS.md`; `perf-native/README.md`; `perf-native/results/A.md`,
  `B.md`, `C.md`, `C-addendum.md`, `D.md`.
- `perf-native/discover-rust/src/main.rs`;
  `perf-native/bench-rust/src/bench/discover.rs`;
  `perf-native/peaks-rust/src/main.rs`;
  `perf-native/node/discover-production.mjs`,
  `perf-native/node/peaks-production.mjs`.
- `src/lib/scanner/{filesystem,discovery,reconcile,scan-runner,validation,types}.ts`;
  `src/lib/scanner/metadata-queue.ts`; `src/lib/waveform-generator.ts`;
  `src/lib/waveform-cache.ts`;
  `packages/yard-core/src/services/library/scan-types.ts`.
- `electron/main.cjs`; `electron/main/next-server.cjs`;
  `electron/main/next-server-adapter.cjs`; `scripts/dev-desktop.cjs`;
  `electron-builder.yml`; `next.config.ts`;
  `.github/workflows/check.yml`; `.github/workflows/release.yml`;
  `package.json`; `scripts/rebuild-traced.cjs`; `scripts/postinstall.cjs`;
  `scripts/performance/{run.mjs,production.ts,README.md,scan-scale.mjs}`;
  `docs/architecture/desktop.md`; `docs/scanning.md`;
  `docs/adr/filesystem-access.md`; `docs/agents/domain.md`.
