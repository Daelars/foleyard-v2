// Flat-library fixture generator for the scan benchmark.
//
// The `flat10k` scenario needs 10,000 small but valid PCM WAV files in one
// folder: a mix of 44.1/48 kHz, 16/24-bit and mono/stereo, 0.05-0.5 s. They
// are generated once into an ignored folder under benchmarks/scan and reused
// by later runs; the marker file records the generator version and seed so a
// changed fixture definition regenerates instead of mixing shapes.

import fs from "node:fs";
import path from "node:path";

export const FLAT_FIXTURE_VERSION = 1;
export const FLAT_FIXTURE_COUNT = 10_000;
export const FLAT_FIXTURE_MARKER = ".bench-fixtures.json";

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic per-file shape; also used by tests to check the header writer. */
export function flatWavSpecs(seed, count = FLAT_FIXTURE_COUNT) {
  const rng = mulberry32(seed);
  const specs = [];
  for (let index = 0; index < count; index += 1) {
    const sampleRate = rng() < 0.5 ? 44_100 : 48_000;
    const bitsPerSample = rng() < 0.5 ? 16 : 24;
    const channels = rng() < 0.5 ? 1 : 2;
    const seconds = 0.05 + rng() * 0.45;
    const frames = Math.max(1, Math.round(seconds * sampleRate));
    specs.push({ index, sampleRate, bitsPerSample, channels, seconds, frames });
  }
  return specs;
}

/** Canonical 44-byte PCM RIFF header for one spec. */
export function wavHeader(spec) {
  const blockAlign = spec.channels * (spec.bitsPerSample / 8);
  const dataBytes = spec.frames * blockAlign;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(spec.channels, 22);
  header.writeUInt32LE(spec.sampleRate, 24);
  header.writeUInt32LE(spec.sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(spec.bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

function isFlatFixture(dir, seed) {
  try {
    const marker = JSON.parse(fs.readFileSync(path.join(dir, FLAT_FIXTURE_MARKER), "utf8"));
    if (marker.version !== FLAT_FIXTURE_VERSION) return false;
    if (marker.seed !== seed) return false;
    if (marker.count !== FLAT_FIXTURE_COUNT) return false;
    const names = fs.readdirSync(dir);
    return names.filter((name) => name.endsWith(".wav")).length === FLAT_FIXTURE_COUNT;
  } catch {
    return false;
  }
}

/**
 * Create or reuse the flat fixture library. Returns the folder, the seeded
 * spec summary and whether this call generated the files.
 */
export function ensureFlatFixtures(dir, seed) {
  if (isFlatFixture(dir, seed)) {
    return { dir, generated: false, seeds: { seed, count: FLAT_FIXTURE_COUNT } };
  }

  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const specs = flatWavSpecs(seed);
  // One shared zero payload covers every shape; only its header differs.
  const maxDataBytes = Math.max(
    ...specs.map((spec) => spec.frames * spec.channels * (spec.bitsPerSample / 8)),
  );
  const silence = Buffer.alloc(maxDataBytes);

  for (const spec of specs) {
    const header = wavHeader(spec);
    const dataBytes = header.readUInt32LE(40);
    const file = path.join(dir, `flat-${String(spec.index).padStart(5, "0")}.wav`);
    const fd = fs.openSync(file, "w");
    try {
      fs.writeSync(fd, header);
      fs.writeSync(fd, silence, 0, dataBytes);
    } finally {
      fs.closeSync(fd);
    }
  }

  const summary = {
    version: FLAT_FIXTURE_VERSION,
    seed,
    count: FLAT_FIXTURE_COUNT,
    minSeconds: 0.05,
    maxSeconds: 0.5,
    sampleRates: [...new Set(specs.map((spec) => spec.sampleRate))].sort((a, b) => a - b),
    bitsPerSample: [...new Set(specs.map((spec) => spec.bitsPerSample))].sort((a, b) => a - b),
    channels: [...new Set(specs.map((spec) => spec.channels))].sort((a, b) => a - b),
  };
  fs.writeFileSync(path.join(dir, FLAT_FIXTURE_MARKER), `${JSON.stringify(summary, null, 2)}\n`);
  return { dir, generated: true, seeds: summary };
}
