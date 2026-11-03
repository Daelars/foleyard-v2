import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";

/**
 * Feed raw byte chunks to `onSamples` in 4-byte little-endian float order,
 * carrying at most three bytes across chunk boundaries. A chunk that starts on
 * a 4-byte address with no carry is read through a `Float32Array` view; every
 * other chunk is copied once into one reused buffer (a memcpy, never a fresh
 * allocation per chunk) so a pipe's arbitrary framing costs no `Buffer.concat`.
 * Exported for the chunk-boundary tests.
 */
export function createSampleReader(onSamples: (samples: Float32Array) => void) {
  let carry: Buffer = Buffer.alloc(0);
  let scratch: Buffer | null = null;

  /** Reused, address-aligned staging buffer: allocUnsafeSlow is never pooled. */
  const ensureScratch = (size: number) => {
    if (!scratch || scratch.length < size) scratch = Buffer.allocUnsafeSlow(size);
    return scratch;
  };

  return {
    push(chunk: Buffer) {
      if (!carry.length && chunk.byteOffset % 4 === 0) {
        const usable = chunk.length & ~3;
        if (usable >= 4) onSamples(new Float32Array(chunk.buffer, chunk.byteOffset, usable >>> 2));
        carry = Buffer.from(chunk.subarray(usable));
        return;
      }
      const prefix = carry.length;
      const total = prefix + chunk.length;
      const usable = total & ~3;
      if (usable === 0) {
        carry = Buffer.concat([carry, chunk]);
        return;
      }
      const staging = ensureScratch(usable);
      if (prefix) carry.copy(staging, 0, 0, prefix);
      chunk.copy(staging, prefix, 0, usable - prefix);
      onSamples(new Float32Array(staging.buffer, 0, usable >>> 2));
      carry = Buffer.from(chunk.subarray(usable - prefix));
    },
    /** Bytes that never formed a complete word: a truncated stream, not silence. */
    get remainder() { return carry.length; },
  };
}

/** Decode compressed audio once, retaining only bounded amplitude summaries. */
export async function decodeWaveform(filePath: string, peakCount: number): Promise<number[] | null> {
  if (!ffmpegPath) throw new Error("Waveform decoder is unavailable on this platform");
  const executable = ffmpegPath.replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
  const decoder = spawn(executable, [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    "-protocol_whitelist", "file,pipe", "-threads", "1", "-i", filePath,
    "-map", "0:a:0", "-vn", "-sn", "-dn",
    "-threads", "1", "-f", "f32le", "-acodec", "pcm_f32le", "pipe:1",
  ], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  const exited = new Promise<{ code: number | null; error?: Error }>((resolve) => {
    decoder.once("error", (error) => resolve({ code: null, error }));
    decoder.once("close", (code) => resolve({ code }));
  });
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; decoder.kill(); }, 120_000);
  timeout.unref();
  let bins: Array<{ sum: number; count: number }> = [];
  let blockSize = 128;
  let sum = 0;
  let count = 0;
  let total = 0;
  const reader = createSampleReader((samples) => {
    let index = 0;
    while (index < samples.length) {
      // Fill the current block in one run instead of testing the boundary per
      // sample. Summation order (and so the result) is unchanged.
      const take = Math.min(blockSize - count, samples.length - index);
      for (let end = index + take; index < end; index++) {
        const sample = samples[index]!;
        sum += Number.isFinite(sample) ? Math.min(1, Math.abs(sample)) : 0;
      }
      count += take;
      total += take;
      if (count === blockSize) {
        bins.push({ sum, count });
        sum = 0;
        count = 0;
        // Coarsen adjacent summaries as duration grows. All channels count;
        // mixing to mono would erase audio with opposite stereo phases.
        if (bins.length === peakCount * 2) {
          bins = Array.from({ length: peakCount }, (_, i) => ({
            sum: bins[i * 2]!.sum + bins[i * 2 + 1]!.sum,
            count: bins[i * 2]!.count + bins[i * 2 + 1]!.count,
          }));
          blockSize *= 2;
        }
      }
    }
  });
  try {
    for await (const chunk of decoder.stdout) {
      reader.push(chunk as Buffer);
    }
    const result = await exited;
    if (result.error) throw result.error;
    if (timedOut) throw new Error("Waveform decoding timed out");
    if (result.code !== 0 || reader.remainder) return null;
    if (count) bins.push({ sum, count });
    if (!total) return Array<number>(peakCount).fill(0);
    const peaks = Array.from({ length: peakCount }, (_, index) => {
      const start = index * total / peakCount;
      const end = (index + 1) * total / peakCount;
      let amplitude = 0;
      for (let bin = Math.floor(start / blockSize); bin < bins.length && bin * blockSize < end; bin++) {
        const overlap = Math.min(end, bin * blockSize + bins[bin]!.count) - Math.max(start, bin * blockSize);
        amplitude += bins[bin]!.sum / bins[bin]!.count * Math.max(0, overlap);
      }
      return amplitude / (end - start);
    });
    const maximum = Math.max(...peaks, 0.001);
    return peaks.map((peak) => peak / maximum);
  } finally {
    clearTimeout(timeout);
    if (decoder.exitCode === null) decoder.kill();
    await exited;
  }
}
