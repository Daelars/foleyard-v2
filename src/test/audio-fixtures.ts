// Audio fixtures written byte by byte. The metadata tests care about header
// values (duration, sample rate, bit depth, channels), not about decodable
// audio, so these build the smallest files that state those values honestly:
// real RIFF/WAV PCM, a real CBR MPEG stream, and a FLAC STREAMINFO block.

const TWO_PI = 2 * Math.PI;

export interface WavOptions {
  sampleRate?: number;
  bitDepth?: 16 | 24 | 32;
  channels?: number;
  seconds?: number;
  /** Padding written as a JUNK chunk ahead of `fmt `, as some editor exports do. */
  junkBytes?: number;
  /** Claim more audio than `seconds` writes, as a cut-off recording does. */
  declaredSeconds?: number;
}

export function wavBuffer(options: WavOptions = {}): Buffer {
  const sampleRate = options.sampleRate ?? 44100;
  const bitDepth = options.bitDepth ?? 16;
  const channels = options.channels ?? 2;
  const seconds = options.seconds ?? 1;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = channels * bytesPerSample;
  const frames = Math.round(seconds * sampleRate);

  const data = Buffer.alloc(frames * blockAlign);
  for (let frame = 0; frame < frames; frame++) {
    const value = Math.sin((TWO_PI * 440 * frame) / sampleRate) * 0.25;
    for (let channel = 0; channel < channels; channel++) {
      const offset = frame * blockAlign + channel * bytesPerSample;
      if (bitDepth === 16) {
        data.writeInt16LE(Math.round(value * 0x7fff), offset);
      } else if (bitDepth === 24) {
        data.writeIntLE(Math.round(value * 0x7fffff), offset, 3);
      } else {
        data.writeInt32LE(Math.round(value * 0x7fffffff), offset);
      }
    }
  }

  const fmt = Buffer.alloc(24);
  fmt.write("fmt ", 0);
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(1, 8); // WAVE_FORMAT_PCM
  fmt.writeUInt16LE(channels, 10);
  fmt.writeUInt32LE(sampleRate, 12);
  fmt.writeUInt32LE(sampleRate * blockAlign, 16);
  fmt.writeUInt16LE(blockAlign, 20);
  fmt.writeUInt16LE(bitDepth, 22);

  const dataHeader = Buffer.alloc(8);
  dataHeader.write("data", 0);
  const declaredFrames = Math.round((options.declaredSeconds ?? seconds) * sampleRate);
  dataHeader.writeUInt32LE(declaredFrames * blockAlign, 4);

  const junk = options.junkBytes ? junkChunk(options.junkBytes) : Buffer.alloc(0);

  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0);
  riff.writeUInt32LE(4 + junk.length + fmt.length + dataHeader.length + data.length, 4);
  riff.write("WAVE", 8);

  return Buffer.concat([riff, junk, fmt, dataHeader, data]);
}

function junkChunk(size: number) {
  const chunk = Buffer.alloc(8 + size);
  chunk.write("JUNK", 0);
  chunk.writeUInt32LE(size, 4);
  return chunk;
}

/**
 * MPEG-1 Layer III, 44.1 kHz, 128 kbps, stereo, CBR. Header `FF FB 90 00`
 * carries version 1 / layer III / bitrate index 9 / 44.1 kHz / no padding, and
 * a frame is `144 * bitrate / sampleRate` = 417 bytes. Zeroed frame bodies are
 * frame-aligned silence the parser only has to see headers for; a CBR duration
 * comes from the frame length and the *file* size.
 */
export function cbrMp3Buffer(options: { frames?: number } = {}): Buffer {
  const frameBytes = Math.floor((144 * 128_000) / 44_100);
  const frame = Buffer.alloc(frameBytes);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0x00;
  const frames = options.frames ?? 400;
  return Buffer.concat(Array.from({ length: frames }, () => Buffer.from(frame)));
}

export interface FlacOptions {
  sampleRate?: number;
  bitDepth?: number;
  channels?: number;
  seconds?: number;
}

/**
 * `fLaC` plus a single last-marked STREAMINFO block. Duration comes from
 * `totalSamples`, so no audio frame is needed to state it.
 */
export function flacBuffer(options: FlacOptions = {}): Buffer {
  const sampleRate = options.sampleRate ?? 44100;
  const bitDepth = options.bitDepth ?? 16;
  const channels = options.channels ?? 2;
  const seconds = options.seconds ?? 1;
  const totalSamples = Math.round(seconds * sampleRate);

  const streamInfo = Buffer.alloc(34);
  streamInfo.writeUInt16BE(4096, 0); // minimum block size
  streamInfo.writeUInt16BE(4096, 2); // maximum block size
  // bits 80..143 of the header: sampleRate (20 bits), channels-1 (3),
  // bitsPerSample-1 (5), totalSamples (36). Written as bytes 10..17 rather
  // than shifted BigInts, which this tsconfig target forbids.
  const bitsPerSample = bitDepth - 1;
  streamInfo[10] = (sampleRate >> 12) & 0xff;
  streamInfo[11] = (sampleRate >> 4) & 0xff;
  streamInfo[12] =
    ((sampleRate & 0x0f) << 4) | ((channels - 1) << 1) | ((bitsPerSample >> 4) & 0x01);
  streamInfo[13] = ((bitsPerSample & 0x0f) << 4) | (Math.floor(totalSamples / 2 ** 32) & 0x0f);
  streamInfo.writeUInt32BE(totalSamples % 2 ** 32, 14);

  const blockHeader = Buffer.alloc(4);
  blockHeader[0] = 0x80; // last metadata block, type 0 (STREAMINFO)
  blockHeader.writeUIntBE(streamInfo.length, 1, 3);

  return Buffer.concat([Buffer.from("fLaC", "latin1"), blockHeader, streamInfo]);
}
