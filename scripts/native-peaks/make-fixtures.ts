/**
 * Deterministic WAV fixtures for `scripts/native-peaks/benchmark.ts`.
 *
 * The baseline is a stereo 24-bit file because PCM24 is the slowest format in
 * the Node reader; mono 24-bit and PCM16 stereo/mono round out the matrix.
 * Every sample comes from a fixed-seed mulberry32 PRNG plus fixed sine tones,
 * so repeated runs produce byte-identical files.
 */
import { createHash } from "node:crypto";
import { mkdir, open, rm } from "node:fs/promises";
import path from "node:path";

export type FixtureFormat = {
  channels: number;
  bits: number;
  sampleRate: number;
  durationSeconds: number;
};

export type FixtureFile = {
  name: string;
  path: string;
  bytes: number;
  sha256: string;
  format: FixtureFormat;
};

export type FixtureSet = {
  dir: string;
  files: FixtureFile[];
  /** Removes the generated directory. Never call for a caller-supplied set. */
  cleanup: () => Promise<void>;
};

export type MakeFixturesOptions = {
  dir?: string;
  seed?: number;
};

type FixtureSpec = {
  name: string;
  format: FixtureFormat;
  frequencies: [number, number];
};

const DEFAULT_DIR = path.resolve("benchmarks", "native-peaks", "fixtures");
const DEFAULT_SEED = 0x5eed2026;
const HEADER_BYTES = 44;

// 32.4 MB total at 48 kHz. Keep every file at 30 s or more and the total well
// under 100 MB; the stereo 24-bit file intentionally dominates.
const SPECS: FixtureSpec[] = [
  {
    name: "stereo24-60s-48k.wav",
    format: { channels: 2, bits: 24, sampleRate: 48_000, durationSeconds: 60 },
    frequencies: [110, 220],
  },
  {
    name: "mono24-45s-48k.wav",
    format: { channels: 1, bits: 24, sampleRate: 48_000, durationSeconds: 45 },
    frequencies: [97, 193],
  },
  {
    name: "stereo16-30s-48k.wav",
    format: { channels: 2, bits: 16, sampleRate: 48_000, durationSeconds: 30 },
    frequencies: [130, 260],
  },
  {
    name: "mono16-30s-48k.wav",
    format: { channels: 1, bits: 16, sampleRate: 48_000, durationSeconds: 30 },
    frequencies: [82, 164],
  },
];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function sampleAt(
  frame: number,
  channel: number,
  sampleRate: number,
  frequencies: [number, number],
  random: () => number,
): number {
  const seconds = frame / sampleRate;
  const envelope = 0.72 + 0.24 * Math.sin(2 * Math.PI * 0.11 * seconds + channel * 1.3);
  const first = frequencies[channel % frequencies.length];
  const tone =
    0.6 * Math.sin(2 * Math.PI * first * seconds + channel * 0.9) +
    0.22 * Math.sin(2 * Math.PI * frequencies[1] * 2.01 * seconds + channel * 1.7);
  const noise = (random() * 2 - 1) * 0.16;
  const value = envelope * tone + noise;
  // Leave headroom under full scale; both readers stay on the same path.
  return value > 0.98 ? 0.98 : value < -0.98 ? -0.98 : value;
}

function quantize(sample: number, bits: number): number {
  if (bits === 16) {
    return Math.max(-32_768, Math.min(32_767, Math.round(sample * 32_767)));
  }
  return Math.max(-8_388_608, Math.min(8_388_607, Math.round(sample * 8_388_607)));
}

function wavHeader(
  dataBytes: number,
  channels: number,
  bits: number,
  sampleRate: number,
): Buffer {
  const blockAlign = channels * (bits / 8);
  const header = Buffer.alloc(HEADER_BYTES);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bits, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

async function writeAll(
  handle: Awaited<ReturnType<typeof open>>,
  buffer: Buffer,
  position: number,
): Promise<void> {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesWritten } = await handle.write(
      buffer,
      offset,
      buffer.length - offset,
      position + offset,
    );
    if (bytesWritten <= 0) {
      throw new Error("Short write while generating a WAV fixture");
    }
    offset += bytesWritten;
  }
}

async function writeFixture(
  filePath: string,
  spec: FixtureSpec,
  seed: number,
): Promise<FixtureFile> {
  const { channels, bits, sampleRate, durationSeconds } = spec.format;
  const bytesPerSample = bits / 8;
  const frameBytes = channels * bytesPerSample;
  const frames = sampleRate * durationSeconds;
  const dataBytes = frames * frameBytes;
  const header = wavHeader(dataBytes, channels, bits, sampleRate);
  const hash = createHash("sha256").update(header);
  const random = mulberry32(seed);
  const framesPerChunk = 4096;
  const chunk = Buffer.alloc(framesPerChunk * frameBytes);
  const handle = await open(filePath, "w");

  try {
    await writeAll(handle, header, 0);
    let frame = 0;
    let position = HEADER_BYTES;
    while (frame < frames) {
      const framesInChunk = Math.min(framesPerChunk, frames - frame);
      let offset = 0;
      for (let index = 0; index < framesInChunk; index += 1) {
        for (let channel = 0; channel < channels; channel += 1) {
          const sample = sampleAt(
            frame + index,
            channel,
            sampleRate,
            spec.frequencies,
            random,
          );
          const value = quantize(sample, bits);
          if (bits === 16) {
            chunk.writeInt16LE(value, offset);
          } else {
            chunk.writeIntLE(value, offset, 3);
          }
          offset += bytesPerSample;
        }
      }
      const bytes = offset;
      const view = chunk.subarray(0, bytes);
      await writeAll(handle, view, position);
      hash.update(view);
      position += bytes;
      frame += framesInChunk;
    }
  } finally {
    await handle.close();
  }

  return {
    name: spec.name,
    path: filePath,
    bytes: HEADER_BYTES + dataBytes,
    sha256: `sha256:${hash.digest("hex")}`,
    format: spec.format,
  };
}

/**
 * Writes all fixtures under `dir` (default `benchmarks/native-peaks/fixtures`).
 * Existing contents are removed first so the output is always deterministic.
 * The caller decides whether to invoke `cleanup`.
 */
export async function makeFixtures(
  options: MakeFixturesOptions = {},
): Promise<FixtureSet> {
  const dir = path.resolve(options.dir ?? DEFAULT_DIR);
  const seed = options.seed ?? DEFAULT_SEED;

  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const files: FixtureFile[] = [];
  for (let index = 0; index < SPECS.length; index += 1) {
    const spec = SPECS[index];
    // A separate stream per fixture, still fully determined by the base seed.
    const fixtureSeed = (seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0;
    files.push(await writeFixture(path.join(dir, spec.name), spec, fixtureSeed));
  }

  return {
    dir,
    files,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true });
    },
  };
}
