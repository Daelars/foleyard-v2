/**
 * Deterministic fixture helpers. Every generator is seeded: no real library
 * data, no downloads, and the same command produces the same bytes.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import ffmpegStatic from "ffmpeg-static";

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(text: string): number {
  let state = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    state ^= text.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return state >>> 0;
}

export function rngFor(seed: string | number): () => number {
  return mulberry32(typeof seed === "number" ? seed : seedFrom(seed));
}

export async function ensureDir(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

export function ffmpegPath(): string {
  if (!ffmpegStatic) throw new Error("ffmpeg-static did not resolve a binary on this platform");
  return ffmpegStatic;
}

export function runFfmpeg(args: readonly string[]): void {
  const result = spawnSync(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`ffmpeg exited ${result.status}: ${result.stderr || result.stdout}`);
  }
}

/**
 * Write a deterministic PCM16 WAV. Samples are a sum of three sines whose
 * phases come from the seed, so no RNG state can make two calls disagree.
 */
export async function writePcm16Wav(
  file: string,
  options: {
    seconds: number;
    sampleRate?: number;
    channels?: number;
    seed?: string;
    frequency?: number;
  },
): Promise<void> {
  const sampleRate = options.sampleRate ?? 48_000;
  const channels = options.channels ?? 1;
  const seed = rngFor(options.seed ?? path.basename(file));
  const baseFrequency = options.frequency ?? 180 + Math.floor(seed() * 700);
  const phaseA = seed() * Math.PI * 2;
  const phaseB = seed() * Math.PI * 2;
  const phaseC = seed() * Math.PI * 2;
  const frames = Math.round(options.seconds * sampleRate);
  const bytesPerSample = 2;
  const dataBytes = frames * channels * bytesPerSample;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  header.writeUInt16LE(channels * bytesPerSample, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);

  await ensureDir(path.dirname(file));
  const { createWriteStream } = await import("node:fs");
  const out = createWriteStream(file);
  out.write(header);
  const chunkFrames = Math.min(frames, sampleRate);
  for (let start = 0; start < frames; start += chunkFrames) {
    const count = Math.min(chunkFrames, frames - start);
    const buffer = Buffer.allocUnsafe(count * channels * bytesPerSample);
    let offset = 0;
    for (let frame = 0; frame < count; frame += 1) {
      const t = (start + frame) / sampleRate;
      const tone =
        0.22 * Math.sin(2 * Math.PI * baseFrequency * t + phaseA) +
        0.12 * Math.sin(2 * Math.PI * (baseFrequency * 1.5) * t + phaseB) +
        0.06 * Math.sin(2 * Math.PI * (baseFrequency * 2.25) * t + phaseC);
      for (let channel = 0; channel < channels; channel += 1) {
        const value = Math.max(-1, Math.min(1, tone + (channel % 2 === 1 ? 0.01 : 0)));
        buffer.writeInt16LE(Math.round(value * 32767), offset);
        offset += 2;
      }
    }
    await new Promise<void>((resolve, reject) => {
      out.write(buffer, (error) => (error ? reject(error) : resolve()));
    });
  }
  await new Promise<void>((resolve, reject) => {
    out.end((error?: Error | null) => (error ? reject(error) : resolve()));
  });
}

export async function sha256File(file: string): Promise<string> {
  return `sha256:${createHash("sha256").update(await readFile(file)).digest("hex")}`;
}

export async function directoryStats(directory: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const pending = [directory];
  while (pending.length > 0) {
    const current = pending.pop()!;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
      } else if (entry.isFile()) {
        files += 1;
        try {
          bytes += (await stat(full)).size;
        } catch {
          // A file removed between readdir and stat is not part of the fixture.
        }
      }
    }
  }
  return { files, bytes };
}

export async function writeText(file: string, text: string): Promise<void> {
  await ensureDir(path.dirname(file));
  await writeFile(file, text, "utf8");
}
