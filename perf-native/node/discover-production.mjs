import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { mapConcurrent, RealFileSystemSeam } from './production.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../benchmarks/cross-lang/fixtures/discover');
const rust = path.resolve(here, '../discover-rust/target/release/discover-rust.exe');
const exts = new Set(['.mp3', '.wav', '.ogg', '.flac', '.aiff', '.m4a', '.aac']);
const fs = new RealFileSystemSeam();
const pct = (xs, p) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * p) - 1];
const hash = rows => createHash('sha256').update([...rows].sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0).map(x => `${x.rel}\t${x.size}\t${x.mtime}`).join('\n')).digest('hex');

async function production() {
  const t0 = performance.now();
  const paths = [];
  for await (const batch of fs.streamAudioFileBatches(root)) paths.push(...batch);
  const walkMs = performance.now() - t0;
  const ts = performance.now();
  const stats = await mapConcurrent(paths, 32, p => fs.stat(p));
  const statMs = performance.now() - ts;
  const rows = paths.map((p, i) => ({ rel: path.relative(root, p).replaceAll('\\', '/'), size: stats[i].size, mtime: Math.trunc(stats[i].mtimeMs) }));
  return { walkMs, statMs, totalMs: walkMs + statMs, rows };
}

function parseRecords(stdout) {
  return stdout.trimEnd().split('\n').filter(Boolean).map(line => {
    const [rel, size, mtime] = line.split('\t');
    return { rel, size: Number(size), mtime: Number(mtime) };
  });
}
function nativeStream() {
  const result = spawnSync(rust, ['--stream', root], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr || `Rust exited ${result.status}`);
  return { rows: parseRecords(result.stdout), bytes: Buffer.byteLength(result.stdout) };
}

async function runs(label, fn, fields) {
  await fn();
  const values = [];
  const samples = [];
  let final;
  for (let i = 0; i < 5; i++) { const a = performance.now(); final = await fn(); values.push(performance.now() - a); samples.push(final); }
  const result = { label, samplesMs: values.map(x => +x.toFixed(3)), medianMs: +pct(values, .5).toFixed(3), p95Ms: +pct(values, .95).toFixed(3), ...fields(final) };
  if (label === 'node-production') for (const key of ['walkMs', 'statMs', 'totalMs']) {
    const xs = samples.map(x => x[key]); result[`${key}SamplesMs`] = xs.map(x => +x.toFixed(3));
    result[`${key}MedianMs`] = +pct(xs, .5).toFixed(3); result[`${key}P95Ms`] = +pct(xs, .95).toFixed(3);
  }
  return result;
}

const prod = await runs('node-production', production, x => ({ walkMs: +x.walkMs.toFixed(3), statMs: +x.statMs.toFixed(3), totalMs: +x.totalMs.toFixed(3), outputHash: hash(x.rows), files: x.rows.length, audioFiles: x.rows.length, audioBytes: x.rows.reduce((s, r) => s + r.size, 0) }));
const side = await runs('rust-sidecar-end-to-end', () => { const t = performance.now(); const x = nativeStream(); x.elapsed = performance.now() - t; return x; }, x => ({ outputHash: hash(x.rows), files: x.rows.length, audioFiles: x.rows.length, audioBytes: x.rows.reduce((s, r) => s + r.size, 0), protocolBytes: x.bytes }));
const rustProc = spawnSync(rust, ['--bench', root], { encoding: 'utf8', maxBuffer: 1024 * 1024 });
if (rustProc.status !== 0) throw new Error(rustProc.stderr || `Rust bench exited ${rustProc.status}`);
const rustStandalone = JSON.parse(rustProc.stdout);
const nodeRecords = [...(await production()).rows].sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
const rustRecords = [...nativeStream().rows].sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
const firstMismatch = nodeRecords.findIndex((x, i) => x.rel !== rustRecords[i]?.rel || x.size !== rustRecords[i]?.size || x.mtime !== rustRecords[i]?.mtime);
const output = { fixture: root, warmup: 1, measuredRuns: 5, production: prod, rustStandalone, rustSidecar: side, overheadMs: +(side.medianMs - rustStandalone.medianMs).toFixed(3), firstMismatch: firstMismatch < 0 ? null : { index: firstMismatch, node: nodeRecords[firstMismatch], rust: rustRecords[firstMismatch] }, parity: { nodeRust: prod.outputHash === rustStandalone.outputHash, nodeSidecar: prod.outputHash === side.outputHash } };
console.log(JSON.stringify(output, null, 2));
