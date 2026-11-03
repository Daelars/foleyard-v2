import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createScratchLibrary, type ScratchLibrary } from "@/test/fixtures";
import { generateWaveform, WAVEFORM_PEAK_COUNT } from "./waveform-generator";

let library: ScratchLibrary;
beforeEach(() => { library = createScratchLibrary("foleyard-waveform-rate-"); });
afterEach(() => { library.dispose(); });

type Format = {
  name: string;
  /** 1 = PCM, 3 = IEEE float. */
  format: number;
  bits: 8 | 16 | 24 | 32 | 64;
  /** Writes one sample at the given byte offset. */
  write: (buffer: Buffer, offset: number, value: number) => void;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const formats: Format[] = [
  {
    name: "PCM 8-bit", format: 1, bits: 8,
    write: (buffer, offset, value) => buffer.writeUInt8(clamp(Math.round(value * 128) + 128, 0, 255), offset),
  },
  {
    name: "PCM 16-bit", format: 1, bits: 16,
    write: (buffer, offset, value) => buffer.writeInt16LE(clamp(Math.round(value * 32768), -32768, 32767), offset),
  },
  {
    name: "PCM 24-bit", format: 1, bits: 24,
    write: (buffer, offset, value) => buffer.writeIntLE(clamp(Math.round(value * 8388608), -8388608, 8388607), offset, 3),
  },
  {
    name: "PCM 32-bit", format: 1, bits: 32,
    write: (buffer, offset, value) => buffer.writeInt32LE(clamp(Math.round(value * 2147483648), -2147483648, 2147483647), offset),
  },
  {
    name: "IEEE float 32-bit", format: 3, bits: 32,
    write: (buffer, offset, value) => buffer.writeFloatLE(value, offset),
  },
  {
    name: "IEEE float 64-bit", format: 3, bits: 64,
    write: (buffer, offset, value) => buffer.writeDoubleLE(value, offset),
  },
];

/** The pre-change generic reduction, kept here so the specialized path is pinned against it. */
function referencePeaks(
  samples: number[][],
  channels: number,
  format: Format,
) {
  const frames = samples.length;
  const peaks = Array<number>(WAVEFORM_PEAK_COUNT).fill(0);
  const counts = Array<number>(WAVEFORM_PEAK_COUNT).fill(0);
  const bytes = format.bits / 8;
  const buffer = Buffer.alloc(frames * channels * bytes);
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      format.write(buffer, (frame * channels + channel) * bytes, samples[frame]![channel]!);
    }
  }
  for (let frame = 0; frame < frames; frame++) {
    const bin = Math.min(WAVEFORM_PEAK_COUNT - 1, Math.floor(frame * WAVEFORM_PEAK_COUNT / frames));
    for (let channel = 0; channel < channels; channel++) {
      const pos = (frame * channels + channel) * bytes;
      const sample = format.format === 3
        ? (format.bits === 32 ? buffer.readFloatLE(pos) : buffer.readDoubleLE(pos))
        : format.bits === 8 ? (buffer[pos]! - 128) / 128
        : buffer.readIntLE(pos, bytes) / 2 ** (format.bits - 1);
      peaks[bin]! += Number.isFinite(sample) ? Math.min(1, Math.abs(sample)) : 0;
      counts[bin]!++;
    }
  }
  for (let index = 0; index < peaks.length; index++) {
    peaks[index] = counts[index] ? peaks[index]! / counts[index]! : 0;
  }
  const maximum = Math.max(...peaks, 0.001);
  return peaks.map((peak) => peak / maximum);
}

function writeWav(format: Format, samples: number[][], channels: number, sampleRate = 8000) {
  const bytes = format.bits / 8;
  const alignment = channels * bytes;
  const dataLength = samples.length * alignment;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(format.format, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * alignment, 28);
  header.writeUInt16LE(alignment, 32);
  header.writeUInt16LE(format.bits, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataLength, 40);
  const body = Buffer.alloc(dataLength);
  for (let frame = 0; frame < samples.length; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      format.write(body, frame * alignment + channel * bytes, samples[frame]![channel]!);
    }
  }
  return Buffer.concat([header, body]);
}

/** Deterministic audio: transients, silence, opposite-phase channels, ±full scale. */
function signal(frames: number, channels: number) {
  const rows: number[][] = [];
  for (let frame = 0; frame < frames; frame++) {
    const row: number[] = [];
    for (let channel = 0; channel < channels; channel++) {
      const phase = channel === 1 ? -1 : 1;
      const burst = frame % 977 < 40 ? 1 : 0.05;
      const value = frame % 1013 < 120 ? 0 : Math.sin(frame / 11 + channel) * 0.6 * burst * phase;
      row.push(frame === 7 ? 1.0 : frame === 8 ? -1.0 : value);
    }
    rows.push(row);
  }
  return rows;
}

const cases = formats.flatMap((format) => [
  { format, channels: 1, frames: 5000 },
  { format, channels: 2, frames: 5000 },
  { format, channels: 2, frames: 5001 },
  { format, channels: 3, frames: 777 },
  { format, channels: 6, frames: 1031 },
]);

it.each(cases)(
  "$format.name with $channels channel(s) and $frames frames matches the generic reduction",
  async ({ format, channels, frames }) => {
    const samples = signal(frames, channels);
    const filePath = path.join(library.root, `parity-${format.bits}-${channels}ch-${frames}.wav`);
    fs.writeFileSync(filePath, writeWav(format, samples, channels));
    const result = await generateWaveform(filePath);
    expect(result.supported).toBe(true);
    expect(result.peaks).toEqual(referencePeaks(samples, channels, format));
  },
);

it("keeps peaks finite for NaN and infinite float samples", async () => {
  const format = formats.find((entry) => entry.bits === 32 && entry.format === 3)!;
  const samples = signal(2048, 2);
  samples[3] = [Number.NaN, Number.POSITIVE_INFINITY];
  samples[1500] = [Number.NEGATIVE_INFINITY, Number.NaN];
  const filePath = path.join(library.root, "non-finite.wav");
  fs.writeFileSync(filePath, writeWav(format, samples, 2));
  const result = await generateWaveform(filePath);
  expect(result.supported).toBe(true);
  expect(result.peaks).toEqual(referencePeaks(samples, 2, format));
  expect(result.peaks.every((peak) => Number.isFinite(peak))).toBe(true);
});

it("spans more blocks than one 64 KiB read for a long 24-bit file", async () => {
  const format = formats.find((entry) => entry.bits === 24)!;
  // 6 bytes per stereo frame, so this is ~19 reads of 64 KiB and hits every
  // block boundary in the streaming reducer.
  const frames = 200_000;
  const samples = signal(frames, 2);
  const filePath = path.join(library.root, "long-24-bit.wav");
  fs.writeFileSync(filePath, writeWav(format, samples, 2, 96000));
  const result = await generateWaveform(filePath);
  expect(result.supported).toBe(true);
  expect(result.peaks).toEqual(referencePeaks(samples, 2, format));
  expect(result.peaks.every((peak) => Number.isFinite(peak) && peak >= 0 && peak <= 1)).toBe(true);
  expect(new Set(result.peaks).size).toBeGreaterThan(1);
});
