import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import path from 'node:path';
const exe = path.resolve('perf-native/peaks-rust/target/release/peaks-rust.exe');
const root = path.resolve('benchmarks/cross-lang/fixtures/peaks');
function once() {
  const t = performance.now();
  const child = spawnSync(exe, [root, 'ipc'], { windowsHide: true, maxBuffer: 1024 * 1024 });
  if (child.status !== 0) throw new Error(child.stderr || `Rust exited ${child.status}`);
  const hash = createHash('sha256');
  if (child.stdout.length !== 3 * 512 * 4) throw new Error(`unexpected IPC bytes ${child.stdout.length}`);
  hash.update(child.stdout);
  return { ms: performance.now() - t, hash: `sha256:${hash.digest('hex')}`, payloadBytes: child.stdout.length };
}
once();
const results = Array.from({ length: 5 }, once);
const sorted = results.map(x => x.ms).sort((a,b) => a-b);
if (results.some(x => x.hash !== results[0].hash)) throw new Error('unstable output hash');
console.log(JSON.stringify({ implementation:'Rust process + binary float32 stdout batch IPC + hash', warmup:1, runs:5,
  medianMs:sorted[2], p95Ms:sorted[4], payloadBytes:results[0].payloadBytes, floats:3*512, outputHash:results[0].hash }, null, 2));
