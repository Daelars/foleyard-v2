/**
 * Fixture -> mono 48 kHz float samples.
 *
 * WAV fixtures are the exact PCM16 files this benchmark writes, so reading
 * them directly avoids paying ffmpeg for a no-op. MP3 fixtures go through the
 * shipped `decodeToMono48k`, which is the production path. Both produce the
 * same sample rate and channel layout CLAP expects.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { decodeToMono48k } from "../../../src/lib/audio-analysis/decode";

export const CLAP_SAMPLE_RATE = 48_000;
/** One CLAP window; longer input would be randomly cropped (non-deterministic). */
export const CLAP_MAX_SAMPLES = 10 * CLAP_SAMPLE_RATE;

export function isMp3(file: string): boolean {
  return path.extname(file).toLowerCase() === ".mp3";
}

/** Parse the 44-byte PCM16 WAVs `writePcm16Wav` produces. */
export async function readPcm16Wav(file: string): Promise<Float32Array> {
  const buffer = await readFile(file);
  if (buffer.length < 12 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`${path.basename(file)} is not a RIFF/WAVE file`);
  }
  let offset = 12;
  let format: { audioFormat: number; channels: number; sampleRate: number; bits: number } | null = null;
  let dataStart = -1;
  let dataBytes = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      format = {
        audioFormat: buffer.readUInt16LE(body),
        channels: buffer.readUInt16LE(body + 2),
        sampleRate: buffer.readUInt32LE(body + 4),
        bits: buffer.readUInt16LE(body + 14),
      };
    } else if (id === "data") {
      dataStart = body;
      dataBytes = Math.min(size, buffer.length - body);
    }
    offset = body + size + (size % 2);
  }
  if (!format || dataStart < 0) throw new Error(`${path.basename(file)} has no fmt/data chunk`);
  if (format.audioFormat !== 1 || format.bits !== 16 || format.channels !== 1) {
    throw new Error(
      `${path.basename(file)} is not mono PCM16 (format=${format.audioFormat}, bits=${format.bits}, channels=${format.channels})`,
    );
  }
  if (format.sampleRate !== CLAP_SAMPLE_RATE) {
    throw new Error(`${path.basename(file)} is ${format.sampleRate} Hz, expected ${CLAP_SAMPLE_RATE}`);
  }
  const count = Math.floor(dataBytes / 2);
  const samples = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    samples[index] = buffer.readInt16LE(dataStart + index * 2) / 32768;
  }
  return samples;
}

export async function loadClipSamples(file: string): Promise<Float32Array> {
  const samples = isMp3(file) ? await decodeToMono48k(file) : await readPcm16Wav(file);
  if (samples.length > CLAP_MAX_SAMPLES) {
    // CLAP truncates with a random crop beyond its window; refusing here keeps
    // fixtures deterministic instead of silently hashing a different crop.
    throw new Error(
      `${path.basename(file)} decoded to ${samples.length} samples, beyond the deterministic ${CLAP_MAX_SAMPLES}-sample window`,
    );
  }
  return samples;
}
