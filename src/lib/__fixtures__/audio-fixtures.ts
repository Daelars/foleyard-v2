// Fixtures for the metadata header-probe tests.
//
// Real encoders are exercised through ffmpeg-static (sample-rate, bit-depth,
// channel, float, LAME and AAC matrices). Byte layouts ffmpeg cannot emit on
// demand — WAVE_FORMAT_EXTENSIBLE, RF64, odd chunk order/padding, truncated
// data, a chosen ID3v1/ID3v2 tail — are assembled here instead.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import ffmpegPath from "ffmpeg-static";

if (!ffmpegPath) {
  throw new Error("ffmpeg-static is unavailable on this platform");
}

export function createFixtureDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-probe-"));
}

function ffmpeg(args: string[]) {
  try {
    execFileSync(ffmpegPath as string, ["-hide_banner", "-v", "error", "-y", ...args], {
      stdio: ["ignore", "ignore", "pipe"],
    });
  } catch (error) {
    const stderr = (error as { stderr?: Buffer }).stderr?.toString() ?? "";
    throw new Error(`ffmpeg failed: ${stderr || (error as Error).message}`);
  }
}

export interface SineSource {
  sampleRate: number;
  channels: number;
  seconds: number;
}

function sineArgs(source: SineSource) {
  return [
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:sample_rate=${source.sampleRate}:duration=${source.seconds}`,
    "-ar",
    String(source.sampleRate),
    "-ac",
    String(source.channels),
  ];
}

export function encodeWav(
  dir: string,
  name: string,
  source: SineSource,
  codec: "pcm_s16le" | "pcm_s24le" | "pcm_s32le" | "pcm_f32le",
): string {
  const target = path.join(dir, name);
  ffmpeg([...sineArgs(source), "-c:a", codec, target]);
  return target;
}

export interface Mp3Options extends SineSource {
  bitrateKbps?: number;
  /** LAME VBR quality (`-q:a`); writes a Xing/Info header with a frame count. */
  vbrQuality?: number;
  /** Write the Xing/Info header for CBR output (ffmpeg default is on). */
  xing?: boolean;
  id3v1?: boolean;
}

export function encodeMp3(dir: string, name: string, options: Mp3Options): string {
  const target = path.join(dir, name);
  const args = [
    ...sineArgs(options),
    "-c:a",
    "libmp3lame",
    "-id3v2_version",
    "4",
    "-write_id3v1",
    options.id3v1 ? "1" : "0",
  ];
  if (options.vbrQuality != null) args.push("-q:a", String(options.vbrQuality));
  else args.push("-b:a", `${options.bitrateKbps ?? 128}k`);
  if (options.xing === false) args.push("-write_xing", "0");
  args.push(target);
  ffmpeg(args);
  return target;
}

export function encodeFlac(
  dir: string,
  name: string,
  source: SineSource,
  bitDepth: 16 | 24 = 16,
): string {
  const target = path.join(dir, name);
  const args = [...sineArgs(source), "-c:a", "flac"];
  if (bitDepth === 24) args.push("-sample_fmt", "s32", "-bits_per_raw_sample", "24");
  args.push(target);
  ffmpeg(args);
  return target;
}

export function encodeM4a(dir: string, name: string, source: SineSource): string {
  const target = path.join(dir, name);
  ffmpeg([...sineArgs(source), "-c:a", "aac", "-b:a", "128k", target]);
  return target;
}

// ---------------------------------------------------------------------------
// Hand-built RIFF / WAVE
// ---------------------------------------------------------------------------

export interface WavChunk {
  id: string;
  data: Buffer;
  /** Value written in the chunk header; defaults to `data.length`. */
  declaredSize?: number;
}

function chunkBuffer(chunk: WavChunk) {
  const header = Buffer.alloc(8);
  header.write(chunk.id, 0, "latin1");
  header.writeUInt32LE(chunk.declaredSize ?? chunk.data.length, 4);
  const pad = Buffer.alloc(chunk.data.length & 1);
  return Buffer.concat([header, chunk.data, pad]);
}

/**
 * Assemble a RIFF/WAVE file from explicit chunks, in the order given.
 *
 * With `rf64`, the RIFF size is the RF64 placeholder and a `ds64` chunk is
 * prepended with the real file and data sizes (all fixture files are far below
 * 4 GiB, so the high 32 bits stay zero).
 */
export function buildWav(chunks: WavChunk[], options: { rf64?: boolean } = {}): Buffer {
  const data = chunks.find((chunk) => chunk.id === "data");
  const body = Buffer.concat(chunks.map(chunkBuffer));
  const wave = Buffer.concat([Buffer.from("WAVE", "latin1"), body]);

  if (!options.rf64) {
    const header = Buffer.alloc(8);
    header.write("RIFF", 0, "latin1");
    header.writeUInt32LE(wave.length, 4);
    return Buffer.concat([header, wave]);
  }

  const ds64 = Buffer.alloc(28);
  // ds64: riffSize, dataSize, sampleCount, tableLength.
  const totalSize = 12 + 8 + ds64.length + body.length;
  ds64.writeUInt32LE(0, 0);
  ds64.writeUInt32LE(totalSize - 8, 4);
  ds64.writeUInt32LE(0, 8);
  ds64.writeUInt32LE((data?.data.length ?? 0) & 0xffffffff, 12);
  ds64.writeUInt32LE(0, 16);
  ds64.writeUInt32LE(0, 20);
  ds64.writeUInt32LE(0, 24);

  const ds64Header = Buffer.alloc(8);
  ds64Header.write("ds64", 0, "latin1");
  ds64Header.writeUInt32LE(ds64.length, 4);

  const header = Buffer.alloc(8);
  header.write("RF64", 0, "latin1");
  header.writeUInt32LE(0xffffffff, 4);
  return Buffer.concat([header, Buffer.from("WAVE", "latin1"), ds64Header, ds64, body]);
}

export function pcmFormatChunk(options: {
  formatTag: number;
  channels: number;
  sampleRate: number;
  bitDepth: number;
  blockAlign?: number;
  /** Sub-format tag for a WAVE_FORMAT_EXTENSIBLE chunk (0xFFFE). */
  extensibleSubFormat?: number;
}): WavChunk {
  const blockAlign = options.blockAlign ?? (options.channels * options.bitDepth) / 8;
  const extensible = options.extensibleSubFormat != null;
  const body = Buffer.alloc(extensible ? 40 : 16);
  body.writeUInt16LE(options.formatTag, 0);
  body.writeUInt16LE(options.channels, 2);
  body.writeUInt32LE(options.sampleRate, 4);
  body.writeUInt32LE(options.sampleRate * blockAlign, 8);
  body.writeUInt16LE(blockAlign, 12);
  body.writeUInt16LE(options.bitDepth, 14);
  if (extensible) {
    body.writeUInt16LE(22, 16); // cbSize
    body.writeUInt16LE(options.bitDepth, 18); // validBitsPerSample
    body.writeUInt32LE(0, 20); // channel mask
    body.writeUInt16LE(options.extensibleSubFormat ?? 0, 24);
    // KSDATAFORMAT_SUBTYPE_* tail (0000-0010-8000-00aa00389b71).
    Buffer.from("000000001000800000aa00389b71", "hex").copy(body, 26);
  }
  return { id: "fmt ", data: body };
}

export function chunk(id: string, bytes: number, fill = 0): WavChunk {
  return { id, data: Buffer.alloc(bytes, fill) };
}

/** Deterministic block-aligned audio payload; the probe never decodes it. */
export function audioData(frames: number, blockAlign: number): Buffer {
  const data = Buffer.alloc(frames * blockAlign);
  for (let index = 0; index < data.length; index++) data[index] = index & 0xff;
  return data;
}

// ---------------------------------------------------------------------------
// Hand-built MPEG audio
// ---------------------------------------------------------------------------

const MPEG_SAMPLE_RATES: Record<number, number[]> = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  2.5: [11025, 12000, 8000],
};

const MPEG_BITRATES: Record<"1" | "2", number[]> = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

function mp3FrameHeader(options: {
  sampleRate: number;
  bitrateKbps: number;
  mono?: boolean;
  padding?: boolean;
}): { header: Buffer; frameLength: number; samplesPerFrame: number } {
  const version = options.sampleRate >= 32000 ? 1 : options.sampleRate >= 16000 ? 2 : 2.5;
  const sampleRateIndex = MPEG_SAMPLE_RATES[version]!.indexOf(options.sampleRate);
  if (sampleRateIndex < 0) throw new Error(`unsupported sample rate ${options.sampleRate}`);
  const bitrateIndex = MPEG_BITRATES[version === 1 ? "1" : "2"]!.indexOf(options.bitrateKbps);
  if (bitrateIndex < 1) throw new Error(`unsupported bitrate ${options.bitrateKbps}`);

  const samplesPerFrame = version === 1 ? 1152 : 576;
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  // sync(3) | version | layer III(01) | no CRC
  header[1] = 0xe0 | ((version === 1 ? 3 : version === 2 ? 2 : 0) << 3) | 0x02 | 0x01;
  header[2] =
    (bitrateIndex << 4) | (sampleRateIndex << 2) | (options.padding ? 0x02 : 0x00);
  header[3] = options.mono ? 0xc0 : 0x00;
  const frameLength =
    Math.floor((samplesPerFrame / 8) * ((options.bitrateKbps * 1000) / options.sampleRate)) +
    (options.padding ? 1 : 0);
  return { header, frameLength, samplesPerFrame };
}

export interface CbrMp3Options {
  frames: number;
  sampleRate: number;
  bitrateKbps: number;
  mono?: boolean;
  /** Zero-padded ID3v2.4 tags prepended to the audio, one per entry. */
  id3v2Padding?: number[];
  id3v1?: boolean;
}

/**
 * CBR MPEG Layer III stream with a known frame count, so the expected duration
 * is `frames * samplesPerFrame / sampleRate` without asking another parser.
 */
export function buildCbrMp3(options: CbrMp3Options): Buffer {
  const { header, frameLength } = mp3FrameHeader(options);
  const frame = Buffer.alloc(frameLength);
  header.copy(frame);
  const parts: Buffer[] = [];

  for (const padding of options.id3v2Padding ?? []) {
    const tag = Buffer.alloc(10 + padding);
    tag.write("ID3", 0, "latin1");
    tag[3] = 0x04;
    tag[4] = 0x00;
    tag[5] = 0x00;
    // Synchsafe size: padding bytes only.
    tag[6] = (padding >> 21) & 0x7f;
    tag[7] = (padding >> 14) & 0x7f;
    tag[8] = (padding >> 7) & 0x7f;
    tag[9] = padding & 0x7f;
    parts.push(tag);
  }
  for (let index = 0; index < options.frames; index++) parts.push(Buffer.from(frame));
  if (options.id3v1) {
    const tag = Buffer.alloc(128);
    tag.write("TAG", 0, "latin1");
    tag.write("fixture", 3, "latin1");
    parts.push(tag);
  }
  return Buffer.concat(parts);
}

export interface XingMp3Options {
  frames: number;
  sampleRate: number;
  /** Bitrate of the first (Xing) frame. */
  bitrateKbps?: number;
  /** Bitrates of the following frames; must differ to read as VBR. */
  audioBitrateKbps?: number;
  mono?: boolean;
}

/**
 * MPEG Layer III stream whose first frame carries an `Info` tag with a frame
 * count and byte count, the way LAME writes a VBR header.
 */
export function buildXingMp3(options: XingMp3Options): Buffer {
  const first = mp3FrameHeader({
    sampleRate: options.sampleRate,
    bitrateKbps: options.bitrateKbps ?? 128,
    mono: options.mono,
  });
  const audio = mp3FrameHeader({
    sampleRate: options.sampleRate,
    bitrateKbps: options.audioBitrateKbps ?? 192,
    mono: options.mono,
  });
  const mono = options.mono ?? false;
  const sideInfo = options.sampleRate >= 32000 ? (mono ? 17 : 32) : mono ? 9 : 17;

  const totalBytes =
    first.frameLength + (options.frames - 1) * audio.frameLength;
  const tag = Buffer.alloc(16);
  tag.write("Info", 0, "latin1");
  tag.writeUInt32BE(0x03, 4); // frames + bytes
  tag.writeUInt32BE(options.frames, 8);
  tag.writeUInt32BE(totalBytes, 12);

  const firstFrame = Buffer.alloc(first.frameLength);
  first.header.copy(firstFrame);
  if (4 + sideInfo + tag.length > firstFrame.length) {
    throw new Error("first frame is too small for an Info tag");
  }
  tag.copy(firstFrame, 4 + sideInfo);

  const audioFrame = Buffer.alloc(audio.frameLength);
  audio.header.copy(audioFrame);

  const parts = [firstFrame];
  for (let index = 1; index < options.frames; index++) parts.push(Buffer.from(audioFrame));
  return Buffer.concat(parts);
}

/**
 * MPEG Layer III stream whose first frame carries a VBRI header (Fraunhofer
 * encoders). The frame count sits 14 bytes into the `VBRI` block, which starts
 * 32 bytes after the frame header.
 */
export function buildVbriMp3(options: XingMp3Options): Buffer {
  const first = mp3FrameHeader({
    sampleRate: options.sampleRate,
    bitrateKbps: options.bitrateKbps ?? 128,
    mono: options.mono,
  });
  const audio = mp3FrameHeader({
    sampleRate: options.sampleRate,
    bitrateKbps: options.audioBitrateKbps ?? 192,
    mono: options.mono,
  });
  const vbri = Buffer.alloc(18);
  vbri.write("VBRI", 0, "latin1");
  vbri.writeUInt16BE(1, 4); // version
  vbri.writeUInt32BE(options.frames, 14);

  const firstFrame = Buffer.alloc(first.frameLength);
  first.header.copy(firstFrame);
  vbri.copy(firstFrame, 36);

  const audioFrame = Buffer.alloc(audio.frameLength);
  audio.header.copy(audioFrame);

  const parts = [firstFrame];
  for (let index = 1; index < options.frames; index++) parts.push(Buffer.from(audioFrame));
  return Buffer.concat(parts);
}
