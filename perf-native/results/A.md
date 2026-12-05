# Workstream A: production discover/rescan prototype

## Scope and environment

- Fixture: `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\fixtures\discover` (the supplied 100,000-file tree; no regeneration). It contains 42,000 files matching production's seven audio extensions and 58,000 other files. Supported audio bytes: 0.
- Production Node path: bundled `streamAudioFileBatches`, `RealFileSystemSeam.stat`, and `mapConcurrent(..., 32)` from `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\node\production.mjs`.
- Rust: `rustc 1.95.0 (59807616e 2026-04-14)`, release build. Node: `v24.14.0`. Windows x64, AMD Ryzen 7 5700X 8-Core Processor.
- Production filter: `.mp3`, `.wav`, `.ogg`, `.flac`, `.aiff`, `.m4a`, `.aac` (case-insensitive, matching production). Canonical records are sorted relative paths using `/`, with `<rel>\t<size>\t<Math.trunc(mtimeMs)>` lines hashed by SHA-256.
- Measurements below are from one locked invocation with 1 warmup and 5 measured samples per implementation. The harness p95 uses nearest-rank (the maximum with five samples). Windows filesystem/cache conditions varied during earlier parity-debug runs; only the final parity-qualified run is reported.

## Commands

Build (not timed):

```powershell
Set-Location 'C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\discover-rust'
cargo build --release
```

All measured runs, including warmups, were run under the shared mutex:

```powershell
Set-Location 'C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2'
powershell -NoProfile -ExecutionPolicy Bypass -File benchmarks/cross-lang/run-timed.ps1 -Command "node perf-native/node/discover-production.mjs"
```

## Results

All times are milliseconds. Production component medians/p95s are computed from five raw samples; the production total is the sum of walk and stat per sample. The overall production `samplesMs` also includes small JS orchestration overhead and is not used for the component comparison.

| Path | Walk median / p95 | Stat median / p95 | Total median / p95 | Output hash | Matches Node? |
|---|---:|---:|---:|---|---|
| Production Node discover | 735.038 / 756.129 | 1,263.233 / 1,314.232 | 2,147.561 / 2,228.994 | `f802f86493a55ef0c10461954ae43f3555c355a460f21c8dfa9b94f8f21a4752` | baseline |
| Rust release standalone | — | — | 305.433 / 326.362 | `f802f86493a55ef0c10461954ae43f3555c355a460f21c8dfa9b94f8f21a4752` | yes |
| Rust sidecar, spawn + protocol + parse | — | — | 468.635 / 529.639 | `f802f86493a55ef0c10461954ae43f3555c355a460f21c8dfa9b94f8f21a4752` | yes |

This is the current coherent run after the UTF-16 sort change; all three paths
come from one JSON, `perf-native/results/raw/a/discover-production-current.json`.
An earlier quiet run before that change measured Node 2,023.038 / 2,048.168,
Rust standalone 261.771 / 263.499 and sidecar 411.452 / 415.756; its raw
standalone JSON was not saved, which is why the table now uses the auditable
run. Windows cache/AV variance moves these medians by 10-20%.

Counts were 100,000 tree files, 42,000 production audio records, and 0 total audio bytes. Rust and Node canonical hashes matched exactly. The sidecar wrote 2,233,333 UTF-8 bytes of tab-separated records to stdout. Sidecar end-to-end median minus standalone median estimates 163.202 ms of process launch, stdout transfer, and JS parse/hash overhead. This is an estimate across separate paths in the same invocation, not a separately instrumented IPC-only measurement.

Raw component samples (ms) are in
`perf-native/results/raw/a/discover-production-current.json`. The harness
computes the production total as walk + stat per sample; `samplesMs` also
includes small JS orchestration overhead and is not used for the component
comparison.

## Integration notes

- **N-API addon:** Rust can return records directly to Node without spawning or serializing stdout. It removes the measured sidecar launch/transfer/parse overhead, but needs addon build and packaging across supported platforms and a clear policy for panics/native worker cancellation.
- **Sidecar:** The measured protocol is line-oriented UTF-8 TSV (`relative path`, `size`, integer `mtime`), about 2.23 MB for this fixture. Its estimated ~163 ms overhead is modest beside the ~2.1 s Node production total at this size. The prototype uses synchronous process launch and buffers all stdout, so this result does not represent a streaming production adapter or an isolated IPC cost.
- **Rescan semantics:** `reconcile.ts` uses `size` and `Math.trunc(mtimeMs)` (plus prior metadata/ownership/removal state) to decide whether to touch or upsert. This prototype matched those canonical stat values on the shared fixture. A native discovery result can feed the existing Node reconciliation decisions; it does not replace their DB state checks.
- **Failure behavior:** Production Node reports directory walk errors through `onError`, skips failed stats, and continues. The Rust prototype now skips unreadable directories and failed file metadata and continues too (only a failed root is fatal); it still does not propagate per-directory/per-file error counts to Node. Production integration must retain those failures and scan error counts.
- **Cancellation and backpressure:** Neither cancellation nor bounded streaming was measured. The current sidecar buffers the full result, and the Node scanner yields batches of 500. A real adapter needs cancellation propagation, bounded record batches, and cleanup of a cancelled child or native task.
- **Node responsibilities:** Database reads/writes, unchanged-row touches, upserts/removal reconciliation, metadata queue admission, metadata extraction, and progress/error reporting remain in Node. No production behavior was changed.

## Review caveats (added after independent review)

- The Node `totalMs` excludes the final path sort (it is done later, inside the hash), while the Rust standalone total includes its sort. That asymmetry is small but favours Node; the sidecar total also excludes nothing.
- Sorting now compares UTF-16 code units in both `discover-rust` and the contract harness, matching Node's `<` / `Array.prototype.sort()` order. The ASCII fixture is unaffected. Residual risk: non-Unicode names still pass through `to_string_lossy`, which can encode differently from Node's replacement behaviour.
- Pre-1970 mtimes are converted with signed truncation instead of clamping to 0, so they stay negative like `Math.trunc(mtimeMs)` on POSIX. Verified against Node v24.14.0 on Windows: libuv reports a 1960 file's mtime as a positive 2096 date (its seconds wrap through an unsigned 32-bit value), so the signed Rust value intentionally differs from Windows Node for pre-1970 files. Replicating the Windows wrap would match Node there but give wrong timestamps; this remains a documented divergence.
- Unreadable directories and failed entry/metadata reads are skipped and the walk continues, like production's `onError`; only a failed root is fatal. The prototype does not surface the skipped-error count to Node.
- Verified on Windows: `fs.readdir({ withFileTypes: true })` reports both symlinks and junctions as `isSymbolicLink: true` with `isFile()`/`isDirectory()` false, so production neither includes symlinked files nor descends junctions. Rust's `DirEntry::file_type().is_file()/is_dir()` has the same result, so `is_file()` matches production and was not changed.
- The current auditable run measured Node at 2,147.561 ms median (735 ms walk, 1,263 ms stat), Rust at 305.433 ms and the sidecar at 468.635 ms. The earlier quiet run (2,023 / 261.771 / 411.452) and a confirmation run (2,665 ms Node, 3,837 ms outlier) show 10-20% Windows cache/AV variance; the table uses the current run because its raw JSON is committed.
- Raw JSON for the current run: `perf-native/results/raw/a/discover-production-current.json`. The earlier confirmation run is `raw/a/discover-production.json`. The fixture lives in the gitignored harness tree; those JSON audit copies are the committed evidence.

## Unverified

- No addon-equivalent in-process parser benchmark was run; the requested minimum sidecar estimate is reported above.
- No parallel Rust walker (`rayon`/`jwalk`) was attempted.
- The single fixture does not establish behavior for permission failures, symlinks, junctions, changing files during a scan, cancellation, or other OS/filesystem timestamp implementations.
- Rust's Windows `DirEntry::metadata` cached-metadata behavior was used as specified, but syscall counts were not independently profiled.
- This is discovery plus stat only; DB work, metadata parsing/queueing, and full rescan reconciliation are excluded from timing.
