import { createHash } from 'node:crypto';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { generateWaveform } from './production.mjs';

const root = path.resolve('benchmarks/cross-lang/fixtures/peaks');
const files = ['long-5m-stereo16.wav', 'mono-1m-16.wav', 'short-1m-stereo24.wav'].map(n => path.join(root, n));
const hashPeaks = (sets) => {
  const hash = createHash('sha256');
  for (const peaks of sets) for (const peak of peaks) {
    const b = Buffer.allocUnsafe(4); b.writeFloatLE(peak); hash.update(b);
  }
  return `sha256:${hash.digest('hex')}`;
};
async function run() {
  const perFile = [];
  const sets = [];
  const start = performance.now();
  for (const file of files) {
    const t = performance.now();
    const result = await generateWaveform(file);
    perFile.push(performance.now() - t);
    sets.push(result.peaks);
  }
  return { ms: performance.now() - start, perFile, hash: hashPeaks(sets) };
}
const stats = (values) => {
  const a = [...values].sort((x, y) => x - y);
  return { medianMs: a[Math.floor(a.length / 2)], p95Ms: a[Math.ceil(a.length * .95) - 1] };
};
await run();
const runs = [];
for (let i = 0; i < 5; i++) runs.push(await run());
const hash = runs[0].hash;
if (runs.some(r => r.hash !== hash)) throw new Error('unstable output hash');
const perFile = files.map((file, i) => ({ file: path.basename(file), ...stats(runs.map(r => r.perFile[i])) }));
console.log(JSON.stringify({ implementation: 'production generateWaveform', warmup: 1, runs: 5, files: perFile, total: stats(runs.map(r => r.ms)), outputHash: hash }, null, 2));
