import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Deterministic mock results so the viewer renders before real benchmarks run.
 * 5 benchmarks x 3 languages x 3 snapshots = 45 files. The latest snapshot is
 * written to mock/results/<language>/<benchmark>.json; the two older ones go to
 * mock/history/ and feed the history sparklines.
 */

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(scriptDir, '..');
const mockDir = path.join(uiDir, 'mock');

const MACHINE = {
  os: 'win32',
  arch: 'x64',
  cpu: 'AMD Ryzen 7 5700X 8-Core Processor',
};

const RUNTIMES = {
  node: 'node v24.14.0',
  rust: 'rustc 1.95.0',
  go: 'go version go1.24.4 windows/amd64',
};

const LANGS = ['node', 'rust', 'go'];

const SPECS = {
  discover: {
    fixture: { path: 'benchmarks/fixtures/discover', files: 100000, bytes: 0 },
    checksum: 'files=100000',
    base: { node: 214.5, rust: 68.4, go: 112.7 },
    rss: { node: 96, rust: 18, go: 32 },
  },
  metadata: {
    fixture: { path: 'benchmarks/fixtures/metadata', files: 10000, bytes: 219600000 },
    checksum: 'files=10000,failed=100',
    base: { node: 741.8, rust: 312.6, go: 388.2 },
    rss: { node: 120, rust: 24, go: 38 },
  },
  peaks: {
    fixture: { path: 'benchmarks/fixtures/peaks', files: 3, bytes: 62345678 },
    checksum: 'files=3,peakSum=124.318',
    base: { node: 889.3, rust: 412.7, go: 506.9 },
    rss: { node: 184, rust: 42, go: 58 },
  },
  ingest: {
    fixture: { path: 'benchmarks/fixtures/db', files: 100000, bytes: 24805376 },
    checksum: 'rows=100000,dbBytes=24805376',
    base: { node: 2765.9, rust: 1842.6, go: 2104.3 },
    rss: { node: 210, rust: 55, go: 72 },
    phases: true,
  },
  browse: {
    fixture: { path: 'benchmarks/fixtures/db', files: 100000, bytes: 24805376 },
    checksum: 'rows=100000,dbBytes=24805376',
    base: { node: 244.7, rust: 124.8, go: 108.4 },
    rss: { node: 96, rust: 28, go: 34 },
  },
};

const SNAPSHOTS = [
  { day: 0, factor: 1.065 },
  { day: 1, factor: 1.028 },
  { day: 2, factor: 1 },
];

const round1 = (value) => Math.round(value * 10) / 10;

function rngFor(text) {
  let state = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    state ^= text.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function outputHash(benchmark) {
  return `sha256:${createHash('sha256').update(`foleyard-benchmark:${benchmark}`).digest('hex')}`;
}

function runAt(dayIndex, languageIndex) {
  const day = 27 + dayIndex;
  const minute = 3 + languageIndex * 5 + dayIndex * 3;
  return new Date(Date.UTC(2026, 10, day, 9, minute, 0)).toISOString();
}

function resultFor(benchmark, language, snapshot, languageIndex) {
  const spec = SPECS[benchmark];
  const rng = rngFor(`${benchmark}:${language}:${snapshot.day}`);

  const jitter = 0.994 + rng() * 0.012;
  const median = round1(spec.base[language] * snapshot.factor * jitter);
  const runs = [0.987, 1, 1.012].map((offset) => {
    const ms = round1(median * offset);
    const cpuMs = round1(ms * (0.93 + rng() * 0.035));
    const rssMiB = Math.round(spec.rss[language] * (0.97 + rng() * 0.06));
    return { ms, cpuMs, rssMiB };
  });

  const sorted = [...runs].map((run) => run.ms).sort((a, b) => a - b);
  const medianMs = sorted[1];
  const p95Ms = sorted[2];

  const notes = [];
  if (spec.phases) {
    const insert = round1(medianMs * 0.755);
    const touch = round1(medianMs * 0.132);
    const analyze = round1(medianMs - insert - touch);
    notes.push(`phase:insert=${insert}`, `phase:touch=${touch}`, `phase:analyze=${analyze}`);
  }

  return {
    benchmark,
    language,
    implementation: `bench-${language} 0.1.0`,
    runAt: runAt(snapshot.day, languageIndex),
    machine: { ...MACHINE, runtime: RUNTIMES[language] },
    fixture: { ...spec.fixture },
    warmup: 1,
    runs,
    medianMs,
    p95Ms,
    outputHash: outputHash(benchmark),
    checksum: spec.checksum,
    notes,
    error: null,
  };
}

async function main() {
  await rm(mockDir, { recursive: true, force: true });

  let written = 0;
  for (const benchmark of Object.keys(SPECS)) {
    for (const [languageIndex, language] of LANGS.entries()) {
      for (const snapshot of SNAPSHOTS) {
        const result = resultFor(benchmark, language, snapshot, languageIndex);
        const isLatest = snapshot.day === SNAPSHOTS[SNAPSHOTS.length - 1].day;
        const directory = isLatest
          ? path.join(mockDir, 'results', language)
          : path.join(mockDir, 'history', language);
        const filename = isLatest
          ? `${benchmark}.json`
          : `${benchmark}-2026-11-${27 + snapshot.day}.json`;
        await mkdir(directory, { recursive: true });
        await writeFile(path.join(directory, filename), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
        written += 1;
      }
    }
  }

  console.log(`Wrote ${written} mock result files to ${path.relative(uiDir, mockDir)}`);
}

await main();
