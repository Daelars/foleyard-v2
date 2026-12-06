import { open } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import path from "node:path";
import { decodeWaveform } from "./waveform-decoder";
import {
  getNativePeaksController,
  type NativePeaksController,
} from "./native/native-peaks";

export const WAVEFORM_PEAK_COUNT = 512;
export type WaveformPeaks = { peaks: number[]; supported: boolean };
const neutral = (): WaveformPeaks => ({ peaks: Array(WAVEFORM_PEAK_COUNT).fill(0), supported: false });

const COMPRESSED_EXTENSIONS = new Set([
  ".mp3", ".ogg", ".opus", ".flac", ".aif", ".aiff", ".aac", ".m4a", ".mp4",
]);

/** Only the controller surface the generator needs, so tests can fake it. */
export type WaveformNativeController = Pick<
  NativePeaksController,
  "mode" | "enabled" | "request" | "disable"
>;

function isCompressed(filePath: string): boolean {
  return COMPRESSED_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/** Compressed audio always uses the existing FFmpeg decoder. */
async function generateWaveformCompressed(filePath: string): Promise<WaveformPeaks> {
  const peaks = await decodeWaveform(filePath, WAVEFORM_PEAK_COUNT);
  return peaks ? { peaks, supported: true } : neutral();
}

export async function generateWaveform(filePath: string): Promise<WaveformPeaks> {
  if (isCompressed(filePath)) return generateWaveformCompressed(filePath);
  return generateWaveformWithController(filePath, getNativePeaksController());
}

/**
 * WAV peaks with the native sidecar in front of the Node reader.
 *
 * `on` prefers native and falls back for the current file on any transport
 * failure, permanently disabling native for the process. `shadow` always
 * returns Node and only reports differences. `off` is the historical path.
 */
export async function generateWaveformWithController(
  filePath: string,
  controller: WaveformNativeController,
  nodeGenerator: (filePath: string) => Promise<WaveformPeaks> = generateWaveformNode,
): Promise<WaveformPeaks> {
  if (controller.mode === "off" || !controller.enabled()) {
    return nodeGenerator(filePath);
  }

  if (controller.mode === "shadow") {
    const [native, node] = await Promise.allSettled([
      controller.request(filePath),
      nodeGenerator(filePath),
    ]);
    if (node.status === "rejected") throw node.reason;
    if (native.status === "rejected") {
      disableNative(filePath, controller, native.reason);
      return node.value;
    }
    const mismatch = firstMismatch(native.value, node.value);
    if (mismatch !== null) {
      console.warn(`native_peaks shadow mismatch path=${JSON.stringify(filePath)} ${mismatch}`);
    }
    return node.value;
  }

  try {
    return await controller.request(filePath);
  } catch (error) {
    disableNative(filePath, controller, error);
    return nodeGenerator(filePath);
  }
}

function disableNative(
  filePath: string,
  controller: WaveformNativeController,
  error: unknown,
): void {
  const reason = error instanceof Error ? error.message : String(error);
  console.warn(`native_peaks request failed path=${JSON.stringify(filePath)}: ${reason}`);
  controller.disable(reason);
}

/** First exact difference (no epsilon), or null when the results are identical. */
function firstMismatch(native: WaveformPeaks, node: WaveformPeaks): string | null {
  if (native.supported !== node.supported) {
    return `supported native=${String(native.supported)} node=${String(node.supported)}`;
  }
  const shared = Math.min(native.peaks.length, node.peaks.length);
  for (let index = 0; index < shared; index++) {
    if (native.peaks[index] !== node.peaks[index]) {
      return `index=${index} native=${String(native.peaks[index])} node=${String(node.peaks[index])}`;
    }
  }
  if (native.peaks.length !== node.peaks.length) {
    return `length native=${native.peaks.length} node=${node.peaks.length}`;
  }
  return null;
}

/** Read bounded blocks, including every channel and the final partial peak bin. */
export async function generateWaveformNode(filePath: string): Promise<WaveformPeaks> {
  const file = await open(filePath, "r");
  try {
    const size = (await file.stat()).size;
    const header = Buffer.alloc(40);
    if ((await file.read(header, 0, 12, 0)).bytesRead !== 12 ||
        header.toString("ascii", 0, 4) !== "RIFF" || header.toString("ascii", 8, 12) !== "WAVE") return neutral();
    const riffEnd = Math.min(size, header.readUInt32LE(4) + 8);
    let format = 0, channels = 0, bits = 0, alignment = 0;
    let dataStart = 0, dataLength = 0;
    for (let offset = 12; offset + 8 <= riffEnd;) {
      if ((await file.read(header, 0, 8, offset)).bytesRead !== 8) return neutral();
      const id = header.toString("ascii", 0, 4);
      const length = header.readUInt32LE(4);
      const start = offset + 8;
      if (start + length > riffEnd) return neutral();
      if (id === "fmt ") {
        if (length < 16) return neutral();
        const readLength = Math.min(length, 40);
        if ((await file.read(header, 0, readLength, start)).bytesRead !== readLength) return neutral();
        format = header.readUInt16LE(0);
        channels = header.readUInt16LE(2);
        alignment = header.readUInt16LE(12);
        bits = header.readUInt16LE(14);
        if (format === 0xfffe) {
          // WAVE_FORMAT_EXTENSIBLE carries the PCM/IEEE subtype in its GUID.
          if (length < 40 || header.readUInt16LE(16) < 22 ||
              header.toString("hex", 28, 40) !== "00001000800000aa00389b71") return neutral();
          format = header.readUInt32LE(24);
        }
      } else if (id === "data" && dataStart === 0) {
        dataStart = start;
        dataLength = length;
      }
      offset = start + length + (length % 2);
    }
    const bytes = bits / 8;
    if (!channels || channels > 64 || alignment !== channels * bytes || !dataStart ||
        !((format === 1 && [8, 16, 24, 32].includes(bits)) ||
          (format === 3 && [32, 64].includes(bits)))) return neutral();
    const frames = Math.floor(dataLength / alignment);
    if (!frames) return { peaks: Array(WAVEFORM_PEAK_COUNT).fill(0), supported: true };
    const peaks = Array<number>(WAVEFORM_PEAK_COUNT).fill(0);
    const counts = Array<number>(WAVEFORM_PEAK_COUNT).fill(0);
    const buffer = Buffer.alloc(Math.max(alignment, Math.floor(65536 / alignment) * alignment));
    let frame = 0;
    // One reduction for every sample format. Each block is read into the same
    // bounded buffer (never the whole file) and decoded through a typed view
    // where the format allows it; the bin boundaries advance per run instead
    // of per frame. Summation order (frame by frame, channel by channel) and
    // per-channel counts stay identical to the previous generic loop, so
    // peaks match exactly.
    while (frame < frames) {
      const wanted = Math.min(buffer.length, (frames - frame) * alignment);
      const { bytesRead } = await file.read(buffer, 0, wanted, dataStart + frame * alignment);
      if (bytesRead !== wanted) return neutral();
      const framesInBuffer = bytesRead / alignment;
      let offset = 0;
      while (offset < framesInBuffer) {
        const bin = Math.min(WAVEFORM_PEAK_COUNT - 1, Math.floor(frame * WAVEFORM_PEAK_COUNT / frames));
        const runEnd = Math.min(
          frame + framesInBuffer - offset,
          Math.ceil((bin + 1) * frames / WAVEFORM_PEAK_COUNT),
        );
        const runFrames = runEnd - frame;
        if (format === 3 && bits === 32) {
          const samples = new Float32Array(buffer.buffer, buffer.byteOffset, bytesRead / 4);
          const end = offset * channels + runFrames * channels;
          for (let index = offset * channels; index < end; index++) {
            const sample = samples[index]!;
            peaks[bin] += Number.isFinite(sample) ? Math.min(1, Math.abs(sample)) : 0;
            counts[bin]++;
          }
        } else if (format === 3) {
          const samples = new Float64Array(buffer.buffer, buffer.byteOffset, bytesRead / 8);
          const end = offset * channels + runFrames * channels;
          for (let index = offset * channels; index < end; index++) {
            const sample = samples[index]!;
            peaks[bin] += Number.isFinite(sample) ? Math.min(1, Math.abs(sample)) : 0;
            counts[bin]++;
          }
        } else if (bits === 16) {
          const samples = new Int16Array(buffer.buffer, buffer.byteOffset, bytesRead / 2);
          const end = offset * channels + runFrames * channels;
          for (let index = offset * channels; index < end; index++) {
            peaks[bin] += Math.min(1, Math.abs(samples[index]! / 32768));
            counts[bin]++;
          }
        } else if (bits === 32) {
          const samples = new Int32Array(buffer.buffer, buffer.byteOffset, bytesRead / 4);
          const end = offset * channels + runFrames * channels;
          for (let index = offset * channels; index < end; index++) {
            peaks[bin] += Math.min(1, Math.abs(samples[index]! / 2147483648));
            counts[bin]++;
          }
        } else if (bits === 24) {
          // 24-bit has no typed array: three byte loads with a sign-extending
          // shift beat readIntLE, which pays a bounds-checked call per sample.
          let index = offset * alignment;
          const end = index + runFrames * alignment;
          for (; index < end; index += alignment) {
            for (let channel = 0; channel < channels; channel++) {
              const pos = index + channel * bytes;
              const value = ((buffer[pos]! | (buffer[pos + 1]! << 8) | (buffer[pos + 2]! << 16)) << 8) >> 8;
              peaks[bin] += Math.min(1, Math.abs(value / 8388608));
              counts[bin]++;
            }
          }
        } else {
          let index = offset * alignment;
          const end = index + runFrames * alignment;
          for (; index < end; index += alignment) {
            for (let channel = 0; channel < channels; channel++) {
              peaks[bin] += Math.min(1, Math.abs((buffer[index + channel]! - 128) / 128));
              counts[bin]++;
            }
          }
        }
        offset += runFrames;
        frame = runEnd;
      }
      // Bound both allocation and work per turn even when many rows request peaks.
      await setImmediate();
    }
    for (let i = 0; i < peaks.length; i++) peaks[i] = counts[i] ? peaks[i] / counts[i] : 0;
    const maximum = Math.max(...peaks, 0.001);
    return { peaks: peaks.map((peak) => peak / maximum), supported: true };
  } finally {
    await file.close();
  }
}

export function resizeWaveform(peaks: number[], count: number) {
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * peaks.length / count);
    const end = Math.max(start + 1, Math.floor((index + 1) * peaks.length / count));
    let sum = 0;
    for (let i = start; i < end; i++) sum += peaks[i];
    return sum / (end - start);
  });
}
