/**
 * Deterministic golden WAV fixtures for the native peaks parity suite.
 *
 * These are the shared cross-language benchmark fixtures documented in
 * `benchmarks/cross-lang/CONTRACT.md` and produced by
 * `benchmarks/cross-lang/bench-node/generate-fixtures.mjs` (`writePeaksWav`).
 * Together they are about 77 MB, so they are never committed: the parity test
 * regenerates them, byte for byte, into its temporary directory.
 *
 * Keep the signal and the header exactly as the contract has them — the golden
 * `sha256` is pinned to those bytes. In particular the angle is computed as
 * `2π·f·n / sampleRate`, as written there; folding `f` into a precomputed
 * angular frequency rounds differently and drifts from these bytes.
 */
import { open } from "node:fs/promises";

export type PeaksFixtureSpec = {
  name: string;
  sampleRate: number;
  channels: number;
  bits: number;
  seconds: number;
};

/** Same list and order as `PEAKS_SPECS` in the reference generator. */
export const PEAKS_FIXTURE_SPECS: readonly PeaksFixtureSpec[] = [
  { name: "long-5m-stereo16.wav", sampleRate: 48_000, channels: 2, bits: 16, seconds: 300 },
  { name: "short-1m-stereo24.wav", sampleRate: 48_000, channels: 2, bits: 24, seconds: 60 },
  { name: "mono-1m-16.wav", sampleRate: 48_000, channels: 1, bits: 16, seconds: 60 },
];

const PHASE = Math.PI / 3;
const CHUNK_FRAMES = 8_192;

type WavHeaderInput = {
  dataLength: number;
  format: number;
  channels: number;
  sampleRate: number;
  bits: number;
};

/** Canonical 44-byte RIFF/WAVE header, as `wavHeader` writes it. */
function wavHeader({
  dataLength,
  format,
  channels,
  sampleRate,
  bits,
}: WavHeaderInput): Buffer {
  const blockAlign = channels * (bits / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(format, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bits, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataLength, 40);
  return header;
}

/**
 * Write one golden WAV and return its size in bytes.
 *
 * The signal is the contract's deterministic two-tone sine: left phase 0,
 * right phase PI/3, truncated to the signed range of the sample width.
 */
export async function writePeaksWav(
  file: string,
  spec: PeaksFixtureSpec,
): Promise<number> {
  const { sampleRate, channels, bits, seconds } = spec;
  const frames = sampleRate * seconds;
  const bytes = bits / 8;
  const alignment = channels * bytes;
  const dataLength = frames * alignment;
  const handle = await open(file, "w");
  try {
    await handle.write(
      wavHeader({ dataLength, format: 1, channels, sampleRate, bits }),
    );
    const buffer = Buffer.alloc(CHUNK_FRAMES * alignment);
    // Compute each angle as `2π·f·n / sampleRate`, never from a precomputed
    // angular frequency: the two forms round differently, and the golden bytes
    // follow the contract's written formula.
    const scale = bits === 16 ? 1 : bits === 24 ? 256 : 1;
    const max = bits === 16 ? 32_767 : bits === 24 ? 8_388_607 : 2_147_483_647;
    const min = -max - 1;
    let frame = 0;
    while (frame < frames) {
      const count = Math.min(CHUNK_FRAMES, frames - frame);
      let offset = 0;
      for (let k = 0; k < count; k++) {
        const n = frame + k;
        for (let channel = 0; channel < channels; channel++) {
          const phase = channel === 0 ? 0 : PHASE;
          const value =
            scale *
            (12_000 * Math.sin((2 * Math.PI * 440 * n) / sampleRate + phase) +
              8_000 * Math.sin((2 * Math.PI * 1234 * n) / sampleRate + phase));
          const sample = Math.max(min, Math.min(max, Math.trunc(value)));
          if (bits === 16) buffer.writeInt16LE(sample, offset);
          else if (bits === 24) buffer.writeIntLE(sample, offset, 3);
          else buffer.writeInt32LE(sample, offset);
          offset += bytes;
        }
      }
      await handle.write(buffer, 0, offset);
      frame += count;
    }
    return (await handle.stat()).size;
  } finally {
    await handle.close();
  }
}
