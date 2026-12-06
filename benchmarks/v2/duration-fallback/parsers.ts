/**
 * Pure Node duration readers for the three fallback containers.
 *
 * These deliberately mirror what music-metadata reports in
 * `src/lib/metadata.ts` when it escalates to `parseFile`:
 * - ADTS: count frames, 1024 samples per frame.
 * - MP4/M4A: use the audio track's `mdhd` (music-metadata does the same);
 *   `mvhd` is only a fallback because its 1 ms timescale loses precision.
 * - MP3: count MPEG audio frames, skipping ID3v2/ID3v1. No Xing/Info header
 *   is consulted, so VBR files work the same way.
 *
 * No audio payload is decoded and no dependency beyond `node:fs` is used.
 */
import { open, readFile } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";

export interface DurationInfo {
  durationMs: number;
  sampleRate: number;
  channels: number;
}

export async function extractDurationOptimized(filePath: string): Promise<DurationInfo> {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case ".aac":
      return extractAdtsDuration(filePath);
    case ".m4a":
      return extractM4aDuration(filePath);
    case ".mp3":
      return extractMp3Duration(filePath);
    default:
      throw new Error(`optimized-scan does not support extension "${extension}"`);
  }
}

function syncSafeSize(buffer: Buffer, offset: number): number {
  return (
    ((buffer[offset]! & 0x7f) << 21) |
    ((buffer[offset + 1]! & 0x7f) << 14) |
    ((buffer[offset + 2]! & 0x7f) << 7) |
    (buffer[offset + 3]! & 0x7f)
  );
}

/** ID3v2 tags are common in front of raw AAC and MP3 streams. */
function skipId3v2(buffer: Buffer, offset = 0): number {
  if (
    buffer.length - offset >= 10 &&
    buffer.toString("ascii", offset, offset + 3) === "ID3"
  ) {
    const flags = buffer[offset + 5]!;
    const size = syncSafeSize(buffer, offset + 6);
    return offset + 10 + size + ((flags & 0x10) !== 0 ? 10 : 0);
  }
  return offset;
}

const ADTS_SAMPLE_RATES: readonly (number | undefined)[] = [
  96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000,
  7_350,
];

/**
 * music-metadata's MPEG sync loop gives up when the tokenizer has 163 bytes or
 * fewer left (`MpegParser.sync`), so a tiny trailing frame is not counted.
 * Matching that threshold is required for duration parity.
 */
const SYNC_MIN_REMAINING = 163;

/** MPEG-4 channel configuration index -> number of channels. */
const ADTS_CHANNELS: readonly (number | undefined)[] = [0, 1, 2, 3, 4, 5, 6, 8];

export async function extractAdtsDuration(filePath: string): Promise<DurationInfo> {
  const buffer = await readFile(filePath);
  let offset = skipId3v2(buffer);
  let frames = 0;
  let sampleRate: number | null = null;
  let channels: number | null = null;

  while (buffer.length - offset > SYNC_MIN_REMAINING && offset + 7 <= buffer.length) {
    if (buffer[offset] !== 0xff || (buffer[offset + 1]! & 0xf0) !== 0xf0) break;
    // ADTS has layer bits 00; anything else is not an ADTS frame.
    if ((buffer[offset + 1]! & 0x06) !== 0) break;

    const protectionAbsent = (buffer[offset + 1]! & 0x01) === 1;
    const headerLength = protectionAbsent ? 7 : 9;
    const sampleRateIndex = (buffer[offset + 2]! >> 2) & 0x0f;
    const channelConfig =
      ((buffer[offset + 2]! & 0x01) << 2) | ((buffer[offset + 3]! >> 6) & 0x03);
    const frameLength =
      ((buffer[offset + 3]! & 0x03) << 11) |
      (buffer[offset + 4]! << 3) |
      (buffer[offset + 5]! >> 5);

    const frameSampleRate = ADTS_SAMPLE_RATES[sampleRateIndex];
    if (frameSampleRate === undefined || frameLength < headerLength) break;

    sampleRate ??= frameSampleRate;
    const frameChannels = ADTS_CHANNELS[channelConfig];
    if (frameChannels !== undefined && frameChannels > 0) channels ??= frameChannels;

    // music-metadata counts the header before it discovers a truncated final
    // frame, so count it too and then stop.
    frames += 1;
    if (offset + frameLength > buffer.length) break;
    offset += frameLength;
  }

  if (frames === 0 || sampleRate === null) {
    throw new Error(`${path.basename(filePath)}: no ADTS frames found`);
  }
  if (channels === null) {
    throw new Error(`${path.basename(filePath)}: ADTS channel configuration is not explicit`);
  }

  return {
    durationMs: (frames * 1024 * 1000) / sampleRate,
    sampleRate,
    channels,
  };
}

const MPEG_SAMPLE_RATES: Record<number, readonly (number | undefined)[]> = {
  1: [44_100, 48_000, 32_000],
  2: [22_050, 24_000, 16_000],
  2.5: [11_025, 12_000, 8_000],
};

const MPEG_BITRATES: Record<number, Record<number, readonly (number | undefined)[]>> = {
  1: {
    1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  },
  2: {
    1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  },
  2.5: {
    1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  },
};

const MPEG_SAMPLES_PER_FRAME: Record<number, Record<number, number | undefined>> = {
  1: { 1: 384, 2: 1152, 3: 1152 },
  2: { 1: 384, 2: 1152, 3: 576 },
};

export async function extractMp3Duration(filePath: string): Promise<DurationInfo> {
  const buffer = await readFile(filePath);
  let offset = skipId3v2(buffer);
  let frames = 0;
  let sampleRate: number | null = null;
  let channels: number | null = null;
  let samplesPerFrame: number | null = null;

  while (buffer.length - offset > SYNC_MIN_REMAINING && offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff || (buffer[offset + 1]! & 0xe0) !== 0xe0) break;

    const flags = buffer[offset + 1]!;
    const versionBits = (flags >> 3) & 0x03;
    const layerBits = (flags >> 1) & 0x03;
    if (versionBits === 1 || layerBits === 0) break;

    const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5;
    const layer = 4 - layerBits; // bits 01 -> Layer III, 10 -> II, 11 -> I
    const bitrateIndex = (buffer[offset + 2]! >> 4) & 0x0f;
    const sampleRateIndex = (buffer[offset + 2]! >> 2) & 0x03;
    const padding = (buffer[offset + 2]! >> 1) & 0x01;
    const channelMode = (buffer[offset + 3]! >> 6) & 0x03;

    if (bitrateIndex === 0 || bitrateIndex === 0x0f || sampleRateIndex === 3) break;

    const bitrate = MPEG_BITRATES[version]?.[layer]?.[bitrateIndex];
    const frameSampleRate = MPEG_SAMPLE_RATES[version]?.[sampleRateIndex];
    const frameSamples = MPEG_SAMPLES_PER_FRAME[version === 1 ? 1 : 2]?.[layer];
    if (bitrate === undefined || frameSampleRate === undefined || frameSamples === undefined) break;

    const slotSize = layer === 1 ? 4 : 1;
    const frameLength =
      Math.floor(((frameSamples / 8) * bitrate * 1000) / frameSampleRate) + padding * slotSize;
    if (frameLength < 4) break;

    sampleRate ??= frameSampleRate;
    samplesPerFrame ??= frameSamples;
    channels ??= channelMode === 3 ? 1 : 2;

    // Same as ADTS: a valid final header is counted even if its payload is cut.
    frames += 1;
    if (offset + frameLength > buffer.length) break;
    offset += frameLength;
  }

  if (frames === 0 || sampleRate === null || samplesPerFrame === null) {
    throw new Error(`${path.basename(filePath)}: no MPEG audio frames found`);
  }
  if (channels === null) {
    throw new Error(`${path.basename(filePath)}: cannot determine MPEG channel mode`);
  }

  return {
    durationMs: (frames * samplesPerFrame * 1000) / sampleRate,
    sampleRate,
    channels,
  };
}

interface Box {
  type: string;
  start: number;
  size: number;
  headerSize: number;
  payloadStart: number;
  end: number;
}

async function readBoxHeader(
  file: FileHandle,
  offset: number,
  fileSize: number,
): Promise<Box | null> {
  if (offset + 8 > fileSize) return null;
  const header = Buffer.alloc(16);
  const { bytesRead } = await file.read(header, 0, header.length, offset);
  if (bytesRead < 8) return null;

  let size = header.readUInt32BE(0);
  const type = header.toString("ascii", 4, 8);
  let headerSize = 8;
  if (size === 1) {
    if (bytesRead < 16) return null;
    size = Number(header.readBigUInt64BE(8));
    headerSize = 16;
  } else if (size === 0) {
    size = fileSize - offset;
  }
  if (size < headerSize || offset + size > fileSize) return null;
  return { type, start: offset, size, headerSize, payloadStart: offset + headerSize, end: offset + size };
}

export interface MoovInfo {
  offset: number;
  size: number;
  fileSize: number;
}

/** Top-level box walk that seeks over `mdat` instead of reading it. */
export async function findMoov(filePath: string): Promise<MoovInfo> {
  const file = await open(filePath, "r");
  try {
    const { size: fileSize } = await file.stat();
    let offset = 0;
    while (offset + 8 <= fileSize) {
      const box = await readBoxHeader(file, offset, fileSize);
      if (box === null) break;
      if (box.type === "moov") {
        return { offset: box.start, size: box.size, fileSize };
      }
      offset = box.end;
    }
    throw new Error(`${path.basename(filePath)}: no moov box found`);
  } finally {
    await file.close();
  }
}

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await file.read(buffer, filled, length - filled, position + filled);
    if (bytesRead === 0) throw new Error(`unexpected EOF reading ${length} bytes at ${position}`);
    filled += bytesRead;
  }
  return buffer;
}

function* childBoxes(buffer: Buffer, start: number, end: number): Generator<Box> {
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      size = Number(buffer.readBigUInt64BE(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) break;
    yield {
      type,
      start: offset,
      size,
      headerSize,
      payloadStart: offset + headerSize,
      end: offset + size,
    };
    offset += size;
  }
}

function findChild(buffer: Buffer, parent: Box, type: string): Box | null {
  for (const child of childBoxes(buffer, parent.payloadStart, parent.end)) {
    if (child.type === type) return child;
  }
  return null;
}

interface HeaderTimes {
  timescale: number;
  duration: number;
}

function parseTimeHeader(buffer: Buffer, box: Box): HeaderTimes {
  const version = buffer[box.payloadStart];
  if (version === 1) {
    return {
      timescale: buffer.readUInt32BE(box.payloadStart + 4 + 16),
      duration: Number(buffer.readBigUInt64BE(box.payloadStart + 4 + 20)),
    };
  }
  return {
    timescale: buffer.readUInt32BE(box.payloadStart + 4 + 8),
    duration: buffer.readUInt32BE(box.payloadStart + 4 + 12),
  };
}

interface AudioTrack {
  /** Audio-track media header; `null` only if a malformed file omits `mdhd`. */
  header: HeaderTimes | null;
  sampleRate: number;
  channels: number;
}

function parseAudioTrack(buffer: Buffer, trak: Box): AudioTrack | null {
  const mdia = findChild(buffer, trak, "mdia");
  if (mdia === null) return null;
  const mdhd = findChild(buffer, mdia, "mdhd");

  const minf = findChild(buffer, mdia, "minf");
  const stbl = minf === null ? null : findChild(buffer, minf, "stbl");
  const stsd = stbl === null ? null : findChild(buffer, stbl, "stsd");
  if (stsd === null) return null;

  // stsd = version/flags (4) + entry_count (4), then sample entries.
  const entryStart = stsd.payloadStart + 8;
  for (const entry of childBoxes(buffer, entryStart, stsd.end)) {
    if (entry.type !== "mp4a") continue;
    // AudioSampleEntry: reserved(6)+dref(2)+version(2)+revision(2)+vendor(4)
    // then channelcount(2), samplesize(2), pre_defined(2), reserved(2),
    // samplerate(4, 16.16 fixed point).
    const channels = buffer.readUInt16BE(entry.payloadStart + 16);
    const sampleRate = buffer.readUInt32BE(entry.payloadStart + 24) / 65_536;
    return { header: mdhd === null ? null : parseTimeHeader(buffer, mdhd), sampleRate, channels };
  }
  return null;
}

export async function extractM4aDuration(filePath: string): Promise<DurationInfo> {
  const file = await open(filePath, "r");
  try {
    const { size: fileSize } = await file.stat();
    let offset = 0;
    let moov: Box | null = null;
    while (offset + 8 <= fileSize) {
      const box = await readBoxHeader(file, offset, fileSize);
      if (box === null) break;
      if (box.type === "moov") {
        moov = box;
        break;
      }
      offset = box.end;
    }
    if (moov === null) throw new Error(`${path.basename(filePath)}: no moov box found`);

    const buffer = await readAt(file, moov.payloadStart, moov.size - moov.headerSize);

    let mvhd: HeaderTimes | null = null;
    let audio: AudioTrack | null = null;
    for (const child of childBoxes(buffer, 0, buffer.length)) {
      if (child.type === "mvhd") mvhd = parseTimeHeader(buffer, child);
      if (child.type === "trak" && audio === null) audio = parseAudioTrack(buffer, child);
    }

    if (audio !== null) {
      // Prefer the audio track's `mdhd`; music-metadata reports that value.
      const header = audio.header ?? mvhd;
      if (header !== null && header.timescale > 0 && header.duration > 0) {
        const sampleRate = audio.sampleRate > 0 ? audio.sampleRate : header.timescale;
        if (audio.channels <= 0) {
          throw new Error(`${path.basename(filePath)}: audio track has no channel count`);
        }
        return {
          durationMs: (header.duration * 1000) / header.timescale,
          sampleRate,
          channels: audio.channels,
        };
      }
    }
    throw new Error(`${path.basename(filePath)}: no audio track duration found`);
  } finally {
    await file.close();
  }
}
