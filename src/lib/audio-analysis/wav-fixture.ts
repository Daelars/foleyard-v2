/**
 * Test-only fixture helpers for the audio-analysis suite.
 *
 * Signals are generated here so every expected value is traceable to a known
 * amplitude, and WAV files carry 32-bit float samples so FFmpeg decodes the
 * exact values the test wrote instead of a quantised copy.
 */

/** Minimal 32-bit float WAV encoder. `channels` are all the same length. */
export function encodeFloatWav(channels: Float32Array[], sampleRate: number): Buffer {
  const frames = channels[0]!.length;
  const channelCount = channels.length;
  const dataBytes = frames * channelCount * 4;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20); // WAVE_FORMAT_IEEE_FLOAT
  buffer.writeUInt16LE(channelCount, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channelCount * 4, 28);
  buffer.writeUInt16LE(channelCount * 4, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channelCount; channel++) {
      buffer.writeFloatLE(channels[channel]![frame]!, offset);
      offset += 4;
    }
  }
  return buffer;
}

export function tone(
  frequency: number,
  amplitude: number,
  seconds: number,
  options: { channels?: number; sampleRate?: number; phase?: number } = {},
): Float32Array[] {
  const sampleRate = options.sampleRate ?? 48_000;
  const frames = Math.round(sampleRate * seconds);
  const result = Array.from(
    { length: options.channels ?? 2 },
    () => new Float32Array(frames),
  );
  for (let frame = 0; frame < frames; frame++) {
    const value =
      amplitude *
      Math.sin((2 * Math.PI * frequency * frame) / sampleRate + (options.phase ?? 0));
    for (const channel of result) channel[frame] = value;
  }
  return result;
}

export function silence(seconds: number, sampleRate = 48_000, channels = 2): Float32Array[] {
  return Array.from(
    { length: channels },
    () => new Float32Array(Math.round(sampleRate * seconds)),
  );
}

export function concatenate(parts: Float32Array[][]): Float32Array[] {
  const channelCount = Math.max(...parts.map((part) => part.length));
  const frames = parts.reduce((total, part) => total + part[0]!.length, 0);
  return Array.from({ length: channelCount }, (_, channel) => {
    const joined = new Float32Array(frames);
    let offset = 0;
    for (const part of parts) {
      joined.set(part[channel] ?? new Float32Array(part[0]!.length), offset);
      offset += part[0]!.length;
    }
    return joined;
  });
}
