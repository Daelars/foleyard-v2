# Workstream B: production peaks and Rust prototype

Machine: Windows x64, AMD Ryzen 7 5700X, rustc 1.95.0, Node production bundle from this checkout. Fixture root: `C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\fixtures\peaks`. Fixture bytes: 80,640,132 across the three supplied WAVs. No fixture was regenerated. Every timed invocation below used `benchmarks/cross-lang/run-timed.ps1`; each harness used one warmup and five measured runs. P95 is the maximum of five samples (nearest-rank p95).

## Timings

All times are milliseconds. Production Node and prototype Rust rows have per-file median/p95; totals cover the three files sorted by name. Rust `read` is the recommended prototype path. Contract Rust is the existing generic reference; its harness reports total only.

| Implementation | long 5m stereo16 | mono 1m 16-bit | short 1m stereo24 | Total |
|---|---:|---:|---:|---:|
| Production Node `generateWaveform` | 153.3 / 158.8 | 18.5 / 19.0 | 223.2 / 236.1 | 392.5 / 413.9 |
| Rust specialized, single read | 106.3 / 107.9 | 14.3 / 14.7 | 24.7 / 25.0 | 144.6 / 147.0 |
| Rust specialized, mmap | 114.4 / 119.1 | 14.8 / 15.4 | 27.3 / 28.5 | 156.6 / 162.2 |
| Existing contract Rust generic path | n/r | n/r | n/r | 159.4 / 179.7 |

The 24-bit file improved from 223.2 ms to 24.7 ms median: 9.0x faster, 88.9% lower elapsed time. Total improved 2.7x (63.2% lower). The existing Rust generic path's total median was 159.4 ms, 2.5x faster than production Node. mmap was slower than one `fs::read` on this fixture and machine.

## Parity

SHA-256 of concatenated little-endian float32 peaks (file order: `long-5m-stereo16.wav`, `mono-1m-16.wav`, `short-1m-stereo24.wav`):

`sha256:86546006c014dbbe84fb7531b7feefba67c9dccb5811a9e3ca8b024e02f395f0`

| Implementation | Hash | Match |
|---|---|---|
| Production Node | above | reference |
| Rust specialized single read | above | PASS, byte-identical |
| Rust specialized mmap | above | PASS, byte-identical |
| Existing contract Rust generic | above | PASS, byte-identical |
| Rust batch IPC output | above | PASS, byte-identical |

The Rust prototype accumulates `f64` samples frame ascending then channel ascending, uses explicit 16-bit decoding and sign-extends three-byte 24-bit PCM before dividing by `2^23`; it normalizes the 512 per-bin means with the 0.001 floor. No SIMD/reordered reduction was used.

## Timed commands

Builds (not timed):

```powershell
cargo build --release # from C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\benchmarks\cross-lang\bench-rust
cargo build --release # from C:\Users\doddg\.t3\worktrees\v2\perf-native-discover-pe-2a253efac0bf5be2\perf-native\peaks-rust
```

Timed commands, each invoked as `powershell -NoProfile -ExecutionPolicy Bypass -File benchmarks/cross-lang/run-timed.ps1 -Command "<command>"` from the workspace root:

```powershell
node perf-native/node/peaks-production.mjs
perf-native/peaks-rust/target/release/peaks-rust.exe benchmarks/cross-lang/fixtures/peaks read
perf-native/peaks-rust/target/release/peaks-rust.exe benchmarks/cross-lang/fixtures/peaks mmap
benchmarks/cross-lang/bench-rust/target/release/bench-rust.exe peaks --fixtures benchmarks/cross-lang/fixtures --out perf-native/results/contract-rust-peaks.json --runs 5 --warmup 1
node perf-native/node/peaks-ipc.mjs
```

The standalone Rust binary itself runs one warmup and five repetitions and reports per-file and total median/p95. Raw harness samples for the contract Rust run are in `perf-native/results/raw/b/contract-rust-peaks.json`.

## Raw evidence

The runners print JSON; the committed audit copies from the parity rerun are
`perf-native/results/raw/b/peaks-production.json`, `peaks-rust-read.json`,
`peaks-rust-mmap.json`, and `peaks-ipc.json` (transcoded from UTF-16LE
PowerShell output to UTF-8; JSON values unchanged). Fixture and harness paths
in the timed commands are gitignored, so the JSON is the auditable evidence. The rerun reproduced the same
hash: production 396.5 ms, Rust read 149.3 ms, IPC 165.0 ms. The README numbers
above come from the earlier quiet run (392.5 / 144.6 / 160.5 ms); both runs
have the same ordering and the same outputHash.

## Integration observations

Measured one Rust process for a three-file batch, returning 3 x 512 packed float32 values to Node over stdout (6,144 bytes), then hashing in Node. End-to-end median/p95: 160.5 / 166.3 ms; parity PASS. Compared with the same Rust batch's 144.6 ms median, process launch plus output transfer is about 15.9 ms, including result handling and run-to-run noise. That is about 4% of the current three-file production baseline, but this batch measurement does not isolate startup from the Rust calculation. A per-file sidecar request could pay startup repeatedly; the batch result does not verify that cost.

A sidecar can keep Rust out of the production runtime bundle, but should batch work or keep a worker alive if request frequency makes process startup material. An napi-rs addon would avoid process and IPC overhead but adds native packaging/build and ABI lifecycle work. Either integration must respect the waveform cache's concurrency/slot limit, propagate cancellation into in-flight work or terminate/recycle a worker, and leave compressed formats on the current ffmpeg decode path. No production integration, slot-limit inspection, cancellation behavior, or compressed-format path was changed or benchmarked here.
