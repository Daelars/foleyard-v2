import { closeSync, fstatSync, openSync, readSync } from "node:fs";

/**
 * The technical fields the scan stores, read from a file header.
 *
 * `container` is what the bytes actually are, not what the extension claims:
 * the caller compares it with the extension before trusting the result, so a
 * renamed file keeps the fallback (and the same values) it had before.
 */
export interface ProbeResult {
  container: "wav" | "mp3";
  codec: string;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
}

/**
 * Header window. A RIFF `fmt ` chunk usually sits within a few hundred bytes
 * of the start, but editors put `bext`, `LIST`, `JUNK` or a 25 KB `ID3 `
 * chunk ahead of it; a 64 KiB window covers those in one read. MP3 needs the
 * same window to get past an ID3v2 tag with cover art and to see the first
 * four frames a CBR duration is measured from.
 */
const WINDOW_BYTES = 64 * 1024;

/**
 * One scratch buffer per thread, reused across calls. `probeAudioFile` is
 * synchronous, so no two calls can interleave on a thread; a worker thread
 * gets its own module instance and therefore its own buffer.
 */
const scratch = Buffer.allocUnsafe(WINDOW_BYTES);

interface Reader {
  fd: number;
  size: number;
  /** File offset of `scratch[0]`. */
  start: number;
  /** Number of valid bytes in `scratch`. */
  length: number;
}

/** Read up to `want` bytes at `offset` into `scratch`. */
function loadWindow(reader: Reader, offset: number, want: number): boolean {
  if (offset < 0 || offset >= reader.size || want <= 0) return false;
  const length = Math.min(want, WINDOW_BYTES, reader.size - offset);
  if (length <= 0) return false;
  const read = readSync(reader.fd, scratch, 0, length, offset);
  if (read <= 0) return false;
  reader.start = offset;
  reader.length = read;
  return true;
}

/** `scratch` index for `[offset, offset + length)`, or -1 if not loaded. */
function windowBase(reader: Reader, offset: number, length: number): number {
  if (offset < reader.start || offset + length > reader.start + reader.length) return -1;
  return offset - reader.start;
}

/** Make `[offset, offset + length)` readable in `scratch`, loading a window if needed. */
function ensure(reader: Reader, offset: number, length: number): number {
  const base = windowBase(reader, offset, length);
  if (base >= 0) return base;
  if (!loadWindow(reader, offset, WINDOW_BYTES)) return -1;
  return windowBase(reader, offset, length);
}

function ascii(base: number, length: number): string {
  return scratch.toString("latin1", base, base + length);
}

// ---------------------------------------------------------------------------
// WAV / RIFF / RF64
// ---------------------------------------------------------------------------

interface WaveFormat {
  formatTag: number;
  /** Sub-format of a WAVE_FORMAT_EXTENSIBLE chunk (`wFormatTag` of the GUID). */
  subFormatTag: number | null;
  channels: number;
  sampleRate: number;
  blockAlign: number;
  bitsPerSample: number;
}

const WAVE_FORMAT_PCM = 0x0001;
const WAVE_FORMAT_IEEE_FLOAT = 0x0003;
const WAVE_FORMAT_EXTENSIBLE = 0xfffe;

/**
 * Chunk walk for `RIFF/WAVE` and `RF64/WAVE`.
 *
 * Mirrors the order-sensitive parts of music-metadata's WaveParser: the
 * duration of a `data` chunk is computed when that chunk is reached, from the
 * `fmt ` and `fact` chunks seen so far, and the declared data length is
 * clamped to the bytes that actually follow it. A `data` chunk whose size is
 * the RF64 placeholder 0xFFFFFFFF takes its length from `ds64`, or — in a
 * plain RIFF file — from the bytes present, which is the clamp
 * music-metadata applies before it looks at the placeholder.
 */
function probeWave(reader: Reader): ProbeResult | null {
  const size = reader.size;
  const head = ensure(reader, 0, 12);
  if (head < 0) return null;

  const riffId = ascii(head, 4);
  const isRf64 = riffId === "RF64";
  if (!isRf64 && riffId !== "RIFF") return null;
  if (ascii(head + 8, 4) !== "WAVE") return null;

  const declaredRiffSize = scratch.readUInt32LE(head + 4);
  // music-metadata bounds the walk by the RIFF chunk size; RF64 states that
  // size in `ds64` (and stores 0xFFFFFFFF here), so walk to the file end.
  const walkEnd = isRf64 ? size : Math.min(size, 8 + declaredRiffSize);

  let format: WaveFormat | null = null;
  let factSamples: number | null = null;
  let ds64DataSize: number | null = null;
  let dataSeen = false;
  let dataWithoutFormat = false;
  let duration: number | null = null;

  let offset = 12;
  while (offset + 8 <= walkEnd) {
    const base = ensure(reader, offset, 8);
    if (base < 0) return null;
    const chunkId = ascii(base, 4);
    const chunkSize = scratch.readUInt32LE(base + 4);
    const payload = offset + 8;

    if (chunkId === "ds64") {
      if (chunkSize < 28) return null;
      const ds64 = ensure(reader, payload, 28);
      if (ds64 < 0) return null;
      // riffSize (u64), dataSize (u64), sampleCount (u64)
      ds64DataSize = Number(scratch.readBigUInt64LE(ds64 + 8));
    } else if (chunkId === "fmt ") {
      if (chunkSize < 16) return null;
      const fmt = ensure(reader, payload, Math.min(chunkSize, 40));
      if (fmt < 0) return null;
      format = {
        formatTag: scratch.readUInt16LE(fmt),
        subFormatTag: null,
        channels: scratch.readUInt16LE(fmt + 2),
        sampleRate: scratch.readUInt32LE(fmt + 4),
        blockAlign: scratch.readUInt16LE(fmt + 12),
        bitsPerSample: scratch.readUInt16LE(fmt + 14),
      };
      if (chunkSize >= 40 && format.formatTag === WAVE_FORMAT_EXTENSIBLE) {
        // The first two bytes of the SubFormat GUID are the format tag the
        // GUID stands for; the rest is the fixed KSDATAFORMAT suffix.
        format.subFormatTag = scratch.readUInt16LE(fmt + 24);
      }
    } else if (chunkId === "fact") {
      if (chunkSize < 4) return null;
      const fact = ensure(reader, payload, 4);
      if (fact < 0) return null;
      factSamples = scratch.readUInt32LE(fact);
    } else if (chunkId === "data") {
      dataSeen = true;
      const available = size - payload;
      let audioBytes: number;
      if (chunkSize !== 0xffffffff) {
        audioBytes = chunkSize;
      } else if (ds64DataSize != null) {
        audioBytes = ds64DataSize;
      } else if (available < 0xffffffff) {
        // A plain RIFF file may carry the RF64 placeholder without a `ds64`
        // chunk. music-metadata clamps the chunk to the bytes that follow it
        // (file size - position) before it looks at the placeholder, so the
        // clamped length is the duration it reports.
        audioBytes = available;
      } else {
        return null;
      }
      if (audioBytes > available) audioBytes = available;
      if (format) {
        if (format.blockAlign > 0 && format.sampleRate > 0) {
          const samples = factSamples ?? audioBytes / format.blockAlign;
          duration = samples / format.sampleRate;
        }
      } else {
        dataWithoutFormat = true;
      }
    } else if (chunkSize === 0xffffffff) {
      // Cannot walk past a chunk of unknown length.
      return null;
    }

    // RIFF chunks are word aligned: an odd payload is followed by one pad byte.
    offset = payload + chunkSize + (chunkSize & 1);
  }

  if (!format || !dataSeen || dataWithoutFormat || duration == null || !(duration > 0)) {
    return null;
  }

  let codec: string;
  if (format.formatTag === WAVE_FORMAT_PCM) {
    codec = "PCM";
  } else if (format.formatTag === WAVE_FORMAT_IEEE_FLOAT) {
    codec = "IEEE_FLOAT";
  } else if (format.formatTag === WAVE_FORMAT_EXTENSIBLE) {
    // music-metadata does not map WAVE_FORMAT_EXTENSIBLE, so the stored codec
    // is its generic fallback string. Only accept the chunk when the GUID says
    // the payload is still uncompressed, which is what makes the blockAlign
    // duration exact; anything else falls back to the full parser.
    const sub = format.subFormatTag;
    if (sub !== WAVE_FORMAT_PCM && sub !== WAVE_FORMAT_IEEE_FLOAT) return null;
    codec = `non-PCM (${WAVE_FORMAT_EXTENSIBLE})`;
  } else {
    // ADPCM and the other compressed tags need a `fact`/block walk to get a
    // duration right; leave those to music-metadata.
    return null;
  }

  if (format.sampleRate <= 0 || format.channels <= 0) return null;

  return {
    container: "wav",
    codec,
    duration,
    sampleRate: format.sampleRate,
    bitDepth: format.bitsPerSample || null,
    channels: format.channels,
  };
}

// ---------------------------------------------------------------------------
// MPEG audio (MP1 / MP2 / MP3)
// ---------------------------------------------------------------------------

type MpegVersion = 1 | 2 | 2.5;
type MpegLayer = 1 | 2 | 3;

interface MpegFrame {
  version: MpegVersion;
  layer: MpegLayer;
  bitrate: number;
  sampleRate: number;
  channels: 1 | 2;
  samplesPerFrame: number;
  frameLength: number;
  hasCrc: boolean;
  sideInfoLength: number;
}

/** MPEG-1 bitrate table in kbit/s, indexed by the 4-bit bitrate index. */
const BITRATES_V1: Record<MpegLayer, readonly number[]> = {
  1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
};

/** MPEG-2 / MPEG-2.5 bitrate table in kbit/s. */
const BITRATES_V2: Record<MpegLayer, readonly number[]> = {
  1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

const SAMPLE_RATES: Record<MpegVersion, readonly number[]> = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  2.5: [11025, 12000, 8000],
};

/** Samples per frame by version and layer. */
const SAMPLES_PER_FRAME: Record<MpegVersion, Record<MpegLayer, number>> = {
  1: { 1: 384, 2: 1152, 3: 1152 },
  2: { 1: 384, 2: 1152, 3: 576 },
  2.5: { 1: 384, 2: 1152, 3: 576 },
};

/**
 * Parse a 4-byte MPEG audio frame header from `scratch`.
 * Returns `null` for reserved combinations and for ADTS AAC, which this probe
 * does not measure (music-metadata's MPEG parser handles it).
 */
function parseMpegFrame(base: number): MpegFrame | null {
  if (scratch[base] !== 0xff || (scratch[base + 1] & 0xe0) !== 0xe0) return null;

  const versionBits = (scratch[base + 1] >> 3) & 0x03;
  const layerBits = (scratch[base + 1] >> 1) & 0x03;
  const bitrateIndex = (scratch[base + 2] >> 4) & 0x0f;
  const sampleRateIndex = (scratch[base + 2] >> 2) & 0x03;
  const padding = (scratch[base + 2] >> 1) & 0x01;
  const channelMode = (scratch[base + 3] >> 6) & 0x03;

  if (versionBits === 1) return null; // reserved version
  if (layerBits === 0) return null; // reserved layer, or ADTS (not measured here)
  if (bitrateIndex === 0 || bitrateIndex === 0x0f) return null;
  if (sampleRateIndex === 3) return null;

  const version: MpegVersion = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5;
  const layer = (layerBits === 3 ? 1 : layerBits === 2 ? 2 : 3) as MpegLayer;
  const bitrate = (version === 1 ? BITRATES_V1 : BITRATES_V2)[layer][bitrateIndex];
  if (!bitrate) return null;
  const sampleRate = SAMPLE_RATES[version][sampleRateIndex];
  if (!sampleRate) return null;

  const samplesPerFrame = SAMPLES_PER_FRAME[version][layer];
  const slotSize = layer === 1 ? 4 : 1;
  const frameLength =
    Math.floor((samplesPerFrame / 8) * ((bitrate * 1000) / sampleRate)) +
    (padding ? slotSize : 0);
  if (frameLength < 4) return null;

  const mono = channelMode === 3;
  const hasCrc = (scratch[base + 1] & 0x01) === 0;
  let sideInfoLength = 2;
  if (layer === 3) {
    sideInfoLength = version === 1 ? (mono ? 17 : 32) : mono ? 9 : 17;
  }

  return {
    version,
    layer,
    bitrate: bitrate * 1000,
    sampleRate,
    channels: mono ? 1 : 2,
    samplesPerFrame,
    frameLength,
    hasCrc,
    sideInfoLength,
  };
}

function frameAt(reader: Reader, offset: number): MpegFrame | null {
  const base = ensure(reader, offset, 4);
  if (base < 0) return null;
  return parseMpegFrame(base);
}

function synchsafe(reader: Reader, offset: number): number | null {
  const base = ensure(reader, offset, 4);
  if (base < 0) return null;
  return (
    ((scratch[base] & 0x7f) << 21) |
    ((scratch[base + 1] & 0x7f) << 14) |
    ((scratch[base + 2] & 0x7f) << 7) |
    (scratch[base + 3] & 0x7f)
  );
}

/** Skip consecutive ID3v2 tags the way music-metadata does: 10-byte header + declared size. */
function skipId3v2Tags(reader: Reader): number | null {
  let position = 0;
  for (let tags = 0; tags < 32; tags++) {
    const base = ensure(reader, position, 10);
    if (base < 0) return null;
    if (ascii(base, 3) !== "ID3") return position;
    const size = synchsafe(reader, position + 6);
    if (size == null) return null;
    position += 10 + size;
    if (position >= reader.size) return null;
  }
  return null;
}

interface XingInfo {
  numFrames: number | null;
  streamSize: number | null;
  /** Set when a LAME extended header carries a music length in ms. */
  musicLengthSeconds: number | null;
}

/**
 * Read an `Xing`/`Info` tag. Duration only comes from the frame count when the
 * byte count is present too — music-metadata gates on `streamSize` being
 * non-zero — otherwise the CBR/VBR path below decides.
 */
function readXing(reader: Reader, offset: number): XingInfo | null {
  const tag = ensure(reader, offset, 4);
  if (tag < 0) return null;
  const tagId = ascii(tag, 4);
  if (tagId !== "Xing" && tagId !== "Info") return null;

  const flagsBase = ensure(reader, offset + 4, 4);
  if (flagsBase < 0) return null;
  const flags = scratch.readUInt32BE(flagsBase);

  let cursor = offset + 8;
  let numFrames: number | null = null;
  let streamSize: number | null = null;
  if (flags & 0x01) {
    const base = ensure(reader, cursor, 4);
    if (base < 0) return null;
    numFrames = scratch.readUInt32BE(base);
    cursor += 4;
  }
  if (flags & 0x02) {
    const base = ensure(reader, cursor, 4);
    if (base < 0) return null;
    streamSize = scratch.readUInt32BE(base);
    cursor += 4;
  }
  if (flags & 0x04) cursor += 100; // TOC
  if (flags & 0x08) cursor += 4; // VBR scale

  let musicLengthSeconds: number | null = null;
  const lame = ensure(reader, cursor, 4);
  if (lame >= 0 && ascii(lame, 4) === "LAME") {
    const version = ensure(reader, cursor + 4, 5);
    if (version >= 0) {
      const text = ascii(version, 5);
      const match = /\d+.\d+/.exec(text);
      if (match) {
        const parts = match[0].split(".");
        const major = Number.parseInt(parts[0] ?? "0", 10);
        const minor = Number.parseInt(parts[1] ?? "0", 10);
        if (major >= 3 && minor >= 90) {
          // Extended header starts after "LAME" + the 5-byte version string.
          // music_length (ms) sits 20 bytes into it.
          const extended = ensure(reader, cursor + 9, 27);
          if (extended >= 0) {
            musicLengthSeconds = scratch.readUInt32BE(extended + 20) / 1000;
          }
        }
      }
    }
  }

  return { numFrames, streamSize, musicLengthSeconds };
}

/** `VBRI` header from Fraunhofer encoders: frame count 14 bytes in. */
function readVbriFrameCount(reader: Reader, frameOffset: number): number | null {
  // The VBRI header sits 32 bytes after the 4-byte frame header.
  const base = ensure(reader, frameOffset + 36, 18);
  if (base < 0) return null;
  if (ascii(base, 4) !== "VBRI") return null;
  const frames = scratch.readUInt32BE(base + 14);
  return frames > 0 ? frames : null;
}

interface TrailingTags {
  /** Number of bytes after the last audio frame: ID3v1, APEv2 and Lyrics3. */
  bytes: number;
}

/**
 * Measure the non-audio bytes at the end of an MPEG file.
 *
 * music-metadata subtracts only a 128-byte ID3v1 tag; APEv2 and Lyrics3 tags
 * are counted as audio there, which makes a CBR duration from the file size
 * too long. Subtracting all three is what the decoded length shows, so the
 * probe does that. (The parity harness reports the few files where this is
 * deliberately different from version 2.)
 */
function trailingTagBytes(reader: Reader): TrailingTags {
  let end = reader.size;
  let bytes = 0;

  for (let guard = 0; guard < 4; guard++) {
    let peeled = false;

    // ID3v1: fixed 128-byte block at the very end.
    if (end >= 128) {
      const tag = ensure(reader, end - 128, 3);
      if (tag >= 0 && ascii(tag, 3) === "TAG") {
        end -= 128;
        bytes += 128;
        peeled = true;
      }
    }

    // Lyrics3v2: "LYRICS200" + 6 ASCII digits holding the payload size.
    if (end >= 15) {
      const footer = ensure(reader, end - 9, 9);
      if (footer >= 0 && ascii(footer, 9) === "LYRICS200") {
        const sizeText = ensure(reader, end - 15, 6);
        if (sizeText >= 0) {
          const size = Number.parseInt(ascii(sizeText, 6), 10);
          if (Number.isFinite(size) && size >= 0 && size + 15 <= end) {
            const begin = ensure(reader, end - size - 15, 11);
            if (begin >= 0 && ascii(begin, 11) === "LYRICSBEGIN") {
              end -= size + 15;
              bytes += size + 15;
              peeled = true;
            }
          }
        }
      }
    }

    // APEv2: 32-byte footer whose `size` counts header + items + footer.
    if (end >= 32) {
      const footer = ensure(reader, end - 32, 32);
      if (footer >= 0 && ascii(footer, 8) === "APETAGEX") {
        const tagSize = scratch.readUInt32LE(footer + 12);
        if (tagSize >= 32 && tagSize <= end) {
          end -= tagSize;
          bytes += tagSize;
          peeled = true;
        }
      }
    }

    if (!peeled) break;
  }

  return { bytes };
}

/**
 * MP3 probe. Mirrors music-metadata's decisions rather than inventing a new
 * duration rule: `Xing`/`Info` frame counts first, then a CBR duration from
 * the file size and the frame length of the fourth frame. A VBR stream
 * without a frame count is deliberately left to music-metadata, which walks
 * every frame for it.
 */
function probeMpeg(reader: Reader): ProbeResult | null {
  const size = reader.size;
  const start = skipId3v2Tags(reader);
  if (start == null || start >= size) return null;

  // Find the first frame and require the next header to sit exactly where the
  // current frame length says; that rejects 0xFF s in tags and artwork.
  let frameOffset = -1;
  let firstFrame: MpegFrame | null = null;
  let secondOffset = -1;
  let searchFrom = start;

  while (searchFrom + 4 <= size) {
    // Reuse the head window when it already covers the scan start (the common
    // case: an ID3v2 tag smaller than the window). Otherwise read from there.
    let scanBase = windowBase(reader, searchFrom, 4);
    if (scanBase < 0) {
      if (!loadWindow(reader, searchFrom, WINDOW_BYTES)) return null;
      scanBase = 0;
    }
    const available = reader.length - scanBase;
    const limit = available - 4;
    for (let index = 0; index <= limit; index++) {
      if (scratch[scanBase + index] !== 0xff || (scratch[scanBase + index + 1] & 0xe0) !== 0xe0) continue;
      const frame = parseMpegFrame(scanBase + index);
      if (!frame) continue;
      const candidate = searchFrom + index;
      const next = candidate + frame.frameLength;
      if (next + 4 > size) {
        // Last frame: nothing to check against, but nothing after it either.
        frameOffset = candidate;
        firstFrame = frame;
        secondOffset = next;
        break;
      }
      const nextBase = windowBase(reader, next, 4);
      if (nextBase < 0) {
        // Header lives just past the window; accept and let the frame-chain
        // read below reject it if it is a false positive.
        frameOffset = candidate;
        firstFrame = frame;
        secondOffset = next;
        break;
      }
      const nextFrame = parseMpegFrame(nextBase);
      if (
        nextFrame &&
        nextFrame.version === frame.version &&
        nextFrame.layer === frame.layer &&
        nextFrame.sampleRate === frame.sampleRate
      ) {
        frameOffset = candidate;
        firstFrame = frame;
        secondOffset = next;
        break;
      }
    }
    if (firstFrame) break;
    searchFrom += Math.max(1, available - 3);
  }

  if (!firstFrame || frameOffset < 0) return null;

  const version = firstFrame.version;
  const layer = firstFrame.layer;
  const sampleRate = firstFrame.sampleRate;
  const channels = firstFrame.channels;
  const samplesPerFrame = firstFrame.samplesPerFrame;

  const result = (duration: number | null): ProbeResult => ({
    container: "mp3",
    codec: `MPEG ${version} Layer ${layer}`,
    duration,
    sampleRate,
    bitDepth: null,
    channels,
  });

  const second = secondOffset + 4 <= size ? frameAt(reader, secondOffset) : null;
  if (
    second &&
    (second.version !== version || second.layer !== layer || second.sampleRate !== sampleRate)
  ) {
    return null;
  }

  // Xing / Info tag lives in the first frame, after the side information.
  const xingOffset =
    frameOffset + 4 + (firstFrame.hasCrc ? 2 : 0) + firstFrame.sideInfoLength;
  let duration: number | null = null;
  const xing = readXing(reader, xingOffset);
  if (xing) {
    if (xing.musicLengthSeconds != null) duration = xing.musicLengthSeconds;
    if (xing.streamSize && xing.numFrames !== null) {
      duration = (xing.numFrames * samplesPerFrame) / sampleRate;
    }
  } else {
    const vbriFrames = readVbriFrameCount(reader, frameOffset);
    if (vbriFrames != null) {
      duration = (vbriFrames * samplesPerFrame) / sampleRate;
    }
  }

  // A zero duration is what music-metadata keeps as "not measured" (it
  // overwrites it with the CBR calculation), so only a positive count wins
  // here. The frame count and sample rate have already been validated against
  // the next header, so a Xing frame with nothing after it is still exact.
  if (duration != null && duration > 0) {
    return result(duration);
  }

  // CBR: music-metadata measures four frames and uses the fourth frame's
  // length, then rounds the audio byte count to whole frames.
  const frames: MpegFrame[] = [firstFrame];
  let cursor = secondOffset;
  for (let index = 0; index < 3; index++) {
    if (cursor + 4 > size) return null;
    const frame = frameAt(reader, cursor);
    if (!frame) return null;
    if (
      frame.version !== version ||
      frame.layer !== layer ||
      frame.sampleRate !== sampleRate
    ) {
      return null;
    }
    frames.push(frame);
    cursor += frame.frameLength;
  }

  const bitrate = frames[0]!.bitrate;
  if (!frames.every((frame) => frame.bitrate === bitrate)) {
    // VBR without a frame count: music-metadata walks all frames with a full
    // parse, which is exact, so do not guess here.
    return null;
  }

  const lastFrame = frames[3]!;
  const audioBytes = size - frameOffset - trailingTagBytes(reader).bytes;
  if (audioBytes <= 0) return null;
  const numberOfSamples = Math.round(audioBytes / lastFrame.frameLength) * samplesPerFrame;
  const cbrDuration = numberOfSamples / sampleRate;
  if (!Number.isFinite(cbrDuration) || cbrDuration <= 0) return null;

  return result(cbrDuration);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** Container signatures the probe deliberately does not measure. */
function isKnownForeignContainer(): boolean {
  // Called while the first 64 KiB are loaded, so `scratch[0]` is file offset 0.
  const head = ascii(0, 4);
  if (head === "fLaC" || head === "OggS" || head === "FORM") return true;
  // ISO base media file format (`....ftyp`): m4a, mp4, and MP4 payloads that
  // were renamed to `.mp3`.
  return ascii(4, 4) === "ftyp";
}

/**
 * Read technical audio metadata from a WAV (RIFF/RF64) or MPEG audio header.
 *
 * Synchronous and dependency-free on purpose: the scan calls this thousands of
 * times per run, and the whole cost is a handful of `read`/`fstat` syscalls.
 * Returns `null` for anything not fully understood (uncompressed WAV data
 * measured by blockAlign, MPEG with a header count, codecs whose duration
 * needs a decoder), and the caller falls back to `music-metadata`.
 *
 * `knownSize` is the length the caller already recorded for the file (the
 * scanner's discovery stat). Passing it skips the `fstat`, and the same value
 * is what the index row keeps; when it is missing or not positive the file is
 * stat'ed here.
 */
export function probeAudioFile(filePath: string, knownSize?: number): ProbeResult | null {
  let fd: number;
  try {
    fd = openSync(filePath, "r");
  } catch {
    return null;
  }

  try {
    let size = knownSize;
    if (size == null || !Number.isFinite(size) || size <= 0) {
      size = fstatSync(fd).size;
    }
    if (size < 12) return null;

    const reader: Reader = { fd, size, start: 0, length: 0 };
    if (!loadWindow(reader, 0, WINDOW_BYTES)) return null;

    if (reader.length >= 12) {
      const id = ascii(0, 4);
      if (id === "RIFF" || id === "RF64") {
        // Only RIFF/WAVE is understood; AVI and the other RIFF types have
        // their own chunk layout and are left to music-metadata.
        return ascii(8, 4) === "WAVE" ? probeWave(reader) : null;
      }
      // Containers this probe does not measure. Returning before the MPEG
      // sync scan matters: their payload is full of 0xFF byte pairs.
      if (isKnownForeignContainer()) return null;
    }

    // Not a RIFF container: try MPEG audio starting at the first byte (an
    // ID3v2 tag or the frame itself).
    return probeMpeg(reader);
  } catch {
    return null;
  } finally {
    try {
      closeSync(fd);
    } catch {
      // Closing a read-only handle cannot lose data; nothing useful to do.
    }
  }
}
