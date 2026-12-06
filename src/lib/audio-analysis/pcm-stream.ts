/**
 * Streaming store for interleaved `f32le` decoder output.
 *
 * A decoder pipe hands over arbitrary byte slices, so a sample can straddle a
 * chunk boundary. This collector carries those fragments across chunks,
 * appends whole samples through a `Float32Array` view instead of reading one
 * float at a time, and grows its store geometrically. Peak memory is the store
 * plus the exact result, instead of "every chunk, then the concatenation, then
 * one array per channel".
 */

/** First guess at the sample capacity: 256 KB of float samples. */
const INITIAL_CAPACITY = 65_536;

export type PcmCollector = {
  /** Append one raw `f32le` byte slice. */
  push(chunk: Buffer): void;
  /** Interleaved samples accepted so far, including a trailing partial frame. */
  readonly sampleCount: number;
  /** Complete frames accepted so far. */
  readonly frameCount: number;
  /**
   * De-interleave into one exactly sized array per channel. Each returned
   * array owns its memory, so callers never pin the capacity slack.
   */
  toChannels(): Float32Array[];
};

export function createPcmCollector(channelCount: number): PcmCollector {
  if (!Number.isInteger(channelCount) || channelCount < 1) {
    throw new Error("Channel count must be a positive integer");
  }

  let samples = new Float32Array(INITIAL_CAPACITY);
  let written = 0;
  /** Bytes of a sample that landed after a chunk boundary (0-3 of them). */
  let pending: Buffer | null = null;

  const reserve = (additional: number) => {
    if (written + additional <= samples.length) return;
    let capacity = samples.length;
    while (capacity < written + additional) capacity *= 2;
    const grown = new Float32Array(capacity);
    grown.set(samples.subarray(0, written));
    samples = grown;
  };

  const push = (chunk: Buffer) => {
    let bytes = chunk;
    if (pending) {
      bytes = Buffer.concat([pending, chunk]);
      pending = null;
    }
    // A `Float32Array` view must start on a four-byte boundary. Pipe chunks
    // come from Node's pool, which is eight-byte aligned, so this only fires
    // for buffers built elsewhere.
    if (bytes.byteOffset % 4 !== 0) bytes = Buffer.from(bytes);

    const floatCount = Math.floor(bytes.length / 4);
    if (floatCount > 0) {
      reserve(floatCount);
      samples.set(
        new Float32Array(bytes.buffer, bytes.byteOffset, floatCount),
        written,
      );
      written += floatCount;
    }
    const consumed = floatCount * 4;
    if (consumed < bytes.length) {
      pending = Buffer.from(bytes.subarray(consumed));
    }
  };

  return {
    push,
    get sampleCount() {
      return written;
    },
    get frameCount() {
      return Math.floor(written / channelCount);
    },
    toChannels() {
      const frameCount = Math.floor(written / channelCount);
      if (frameCount === 0) return [];
      if (channelCount === 1) {
        // Growth doubles, so the store can carry up to twice the audio. Trim
        // only when that slack is large; a small overshoot is cheaper to keep
        // (as a view) than to copy a long file again.
        return [
          samples.length > frameCount * 1.25
            ? samples.slice(0, frameCount)
            : samples.subarray(0, frameCount),
        ];
      }
      const channels = Array.from(
        { length: channelCount },
        () => new Float32Array(frameCount),
      );
      for (let channel = 0; channel < channelCount; channel++) {
        const output = channels[channel]!;
        for (let frame = 0, index = channel; frame < frameCount; frame++, index += channelCount) {
          output[frame] = samples[index]!;
        }
      }
      return channels;
    },
  };
}
