# Native discovery sidecar

## Decision

Discovery runs in a Rust sidecar process (`foleyard-discover`) for local
Windows x64 roots when `FOLEYARD_NATIVE_DISCOVER` enables it. The sidecar does
enumeration and file metadata only. Validation, database reconciliation,
metadata extraction, progress and error accounting stay in Node. The Node
walker remains a permanent fallback and is the only path for UNC roots.

The flag is read once per process:

| Value | Behavior |
| --- | --- |
| unset / `0` | Node walker only (default) |
| `shadow` | Run native and Node for the same root, compare canonical hashes and error counts, apply only Node |
| `1` / `on` / `true` | Native discovery with fail-closed Node fallback |

## Why a sidecar, not a napi-rs addon

The scanner runs in two runtimes: the packaged app starts the Next.js server
inside the Electron main process (Electron 41 / Node 24), while development
starts the same code in a plain Node process. A `.exe` is one artifact for
both; an addon needs a per-runtime build and asar unpacking. More importantly,
the walker touches arbitrary user paths, junctions, ACLs and locked files. An
addon panic, OOM or stack overflow takes down the server and the UI. A child
process can die and be reported without killing the app, and cancellation is a
`kill()`. The measured spawn + transfer + parse cost (about 163 ms on 42,000
records against a 2.1 s Node discovery baseline) is a one-time per-scan cost,
not per file.

The transport is deliberately generic (`src/lib/native/sidecar.ts`): binary
resolution (env override, packaged `resources/native`, dev build), async
spawn/lifecycle, line streaming, stderr tail, stdin liveness, exit tracking and
kill. Discovery is one command on that transport; a later native peaks PR can
send framed JSON requests on the same process without a new packaging or
crash-handling design.

## Node is the mtime oracle

The database stores `Math.trunc(stat.mtimeMs)`. A native value that differs
would cause churn whenever the scan alternates between native and Node. The
sidecar therefore implements Node/libuv compatibility, not a corrected Unix
timestamp.

On Windows, libuv stores the seconds part in a 32-bit field, so seconds wrap
modulo 2^32; sub-second 100 ns ticks are preserved. A 1960 file reads as
2106-02-06, and a 2106-02-07T06:28:16 file reads as 1970-01-01. Rust reads the
raw FILETIME and reproduces the wrap exactly. The prototype's signed pre-1970
value is not shipped. On POSIX Node is signed and truncates toward zero; that
branch is unit-tested even though only Windows packages ship.

The parity gate compares native values to a Node-generated table on the same
machine; no "correct" timestamp is hard-coded.

## Paths, symlinks and extensions

Production uses `readdir(..., { withFileTypes: true })` and accepts only
`isFile()`. Symlinks, junctions and reparse points report neither file nor
directory and are skipped; the walker never follows links. Rust uses
`DirEntry::file_type()` and applies the same rule.

Relative paths use `/`, preserve the exact on-disk name (no case folding or
Unicode normalization), and are percent-escaped on the wire. Extension
matching follows `createExtensionMatcher`: the substring after the last `.` is
lowercased and compared to the extension list Node passes in. `.mp3` matches,
`foo.` does not, `a.b.c.FLAC` matches `flac`.

## Errors and fallback

- An unreadable directory or a depth rejection reports a walk error, keeps
  scanning, marks the root unhealthy and suppresses removal reconciliation
  for that root, exactly like production's `onError`.
- A file whose metadata cannot be read becomes an `S` record: it is added to
  `seenPaths`, counted as an error, and never upserted, so it is not removed.
- A root that cannot be read reports a root error and marks the root
  unhealthy.
- A sidecar failure before any batch is applied disables native for the
  process and immediately runs the Node walker for that root.
- A failure after a batch is applied keeps the applied batches, marks the
  root unhealthy (no inline re-walk, no removals), increments one error,
  disables native for the process, and finishes the scan. The next scan uses
  Node.
- UNC roots always use Node. Missing, unreadable or wrong-architecture
  binaries are treated as unavailable with one log line.

Batches are `R`/`S` records accumulated by Node to the existing 500-record
discovery batch, so database writes and metadata-queue admission keep their
current shape. `R` records use the directory-entry size and mtime, so a file
deleted between enumeration and reconciliation can be one scan stale; the next
scan marks it removed. This is accepted and documented rather than solved with
a per-file fresh stat.

## Packaging and rollout

The crate lives in `native/foleyard-discover`; the release binary is staged to
`native/bin/win32-x64` and shipped through electron-builder `extraResources`
to `resources/native`. Windows x64 is the only shipping target. The build is
static-CRT, uses `panic = "abort"` (the process boundary is the isolation), and
is unsigned like the rest of the installer. `FOLEYARD_SKIP_NATIVE=1` creates
an empty staging directory for local builds that only need the fallback.

Stages: land dark with the flag off and verify the packaged exe; run shadow on
internal libraries until the canonical hash matches; opt-in beta; then default
on for Windows x64. The flag is the rollback; no migration is needed because
the native path writes the same rows as Node.
