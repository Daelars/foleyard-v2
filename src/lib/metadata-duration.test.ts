import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as mm from "music-metadata";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { extractMetadata } from "@/lib/metadata";
import { extractDurationFast } from "@/lib/metadata-duration";

// Wrap `parseFile` so the fallback tests can prove the fast path skipped it.
vi.mock("music-metadata", async (importOriginal) => {
  const actual = await importOriginal<typeof import("music-metadata")>();
  return { ...actual, parseFile: vi.fn(actual.parseFile) };
});

// Area: duration fallback. These readers stand in for music-metadata's
// full-file parse when a 32 KiB header carries no duration. The synthetic
// files here pin the exact frame/box arithmetic, including the 163-byte
// trailing-frame threshold and `mdhd` winning over `mvhd`.

const ADTS_SAMPLE_RATE_48000_INDEX = 3;
const MPEG1_LAYER3_SAMPLE_RATE_44100_INDEX = 0;

let scratch: string;

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-duration-"));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

function write(name: string, contents: Buffer): string {
  const target = path.join(scratch, name);
  fs.writeFileSync(target, contents);
  return target;
}

function adtsFrames(count: number, frameLength = 200): Buffer {
  const frame = Buffer.alloc(frameLength);
  frame[0] = 0xff;
  frame[1] = 0xf1; // MPEG-4, layer 00, protection absent.
  frame[2] = 0x40 | (ADTS_SAMPLE_RATE_48000_INDEX << 2) | 0; // AAC LC, 48 kHz, mono.
  frame[3] = 0x40 | ((frameLength >> 11) & 0x03); // channel config 1 + length high bits.
  frame[4] = (frameLength >> 3) & 0xff;
  frame[5] = (frameLength & 0x07) << 5;
  return Buffer.concat(Array.from({ length: count }, () => frame));
}

const MPEG1_LAYER3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192];

function mpeg1Layer3Frame(bitrateIndex: number): Buffer {
  const bitrate = MPEG1_LAYER3_BITRATES[bitrateIndex]!;
  const frameLength = Math.floor(((1152 / 8) * bitrate * 1000) / 44_100);
  const frame = Buffer.alloc(frameLength);
  frame[0] = 0xff;
  frame[1] = 0xfb; // MPEG-1, Layer III, no CRC.
  frame[2] = (bitrateIndex << 4) | (MPEG1_LAYER3_SAMPLE_RATE_44100_INDEX << 2);
  frame[3] = 0; // Stereo.
  return frame;
}

function mpeg1Layer3Frames(count: number): Buffer {
  // Alternating bitrates keep this VBR, so music-metadata cannot estimate a
  // duration from the header buffer and production escalates to a full parse.
  return Buffer.concat(
    Array.from({ length: count }, (_, index) =>
      mpeg1Layer3Frame(index % 2 === 0 ? 9 : 11),
    ),
  );
}

function id3v2Tag(payloadLength = 20): Buffer {
  const header = Buffer.alloc(10);
  header.write("ID3", 0);
  header[3] = 4;
  header[4] = 0;
  header[5] = 0;
  header[6] = (payloadLength >> 21) & 0x7f;
  header[7] = (payloadLength >> 14) & 0x7f;
  header[8] = (payloadLength >> 7) & 0x7f;
  header[9] = payloadLength & 0x7f;
  return Buffer.concat([header, Buffer.alloc(payloadLength)]);
}

function box(type: string, ...payloads: Buffer[]): Buffer {
  const payload = Buffer.concat(payloads);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, "ascii");
  return Buffer.concat([header, payload]);
}

function timeHeader(timescale: number, duration: number): Buffer {
  const payload = Buffer.alloc(20);
  payload.writeUInt32BE(0, 0); // Version/flags.
  payload.writeUInt32BE(timescale, 12);
  payload.writeUInt32BE(duration, 16);
  return payload;
}

function m4aWithMoovAfterMdat(): Buffer {
  const sampleEntry = Buffer.alloc(28);
  sampleEntry.writeUInt16BE(2, 16);
  sampleEntry.writeUInt16BE(16, 18);
  sampleEntry.writeUInt32BE(44_100 * 65_536, 24);

  const stsdFields = Buffer.alloc(8);
  stsdFields.writeUInt32BE(1, 4); // entry_count
  const stsd = box("stsd", stsdFields, box("mp4a", sampleEntry));
  const stbl = box("stbl", stsd);
  const minf = box("minf", stbl);
  const mdhd = box("mdhd", timeHeader(48_000, 96_000)); // 2 s at 48 kHz.
  const mdia = box("mdia", mdhd, minf);
  const trak = box("trak", mdia);
  // Deliberately different from mdhd: using mvhd would report 1.234 s.
  const mvhd = box("mvhd", timeHeader(1_000, 1_234));
  const moov = box("moov", mvhd, trak);

  return Buffer.concat([
    box("ftyp", Buffer.from("M4A "), Buffer.alloc(4)),
    box("mdat", Buffer.alloc(4096)),
    moov,
  ]);
}

describe("extractDurationFast", () => {
  it("counts ADTS frames at 1024 samples each", async () => {
    const target = write("tone.aac", adtsFrames(100));

    await expect(extractDurationFast(target)).resolves.toEqual({
      durationMs: (100 * 1024 * 1000) / 48_000,
      sampleRate: 48_000,
      channels: 1,
    });
  });

  it("counts a truncated final ADTS frame and skips ID3v2", async () => {
    const body = Buffer.concat([
      id3v2Tag(),
      adtsFrames(10),
      adtsFrames(1).subarray(0, 180), // Header says 200 bytes; only 180 exist.
    ]);
    const target = write("tagged.aac", body);

    await expect(extractDurationFast(target)).resolves.toEqual({
      durationMs: (11 * 1024 * 1000) / 48_000,
      sampleRate: 48_000,
      channels: 1,
    });
  });

  it("counts MPEG-1 Layer III frames", async () => {
    const target = write("tone.mp3", mpeg1Layer3Frames(50));

    await expect(extractDurationFast(target)).resolves.toEqual({
      durationMs: (50 * 1152 * 1000) / 44_100,
      sampleRate: 44_100,
      channels: 2,
    });
  });

  it("skips ID3v2 before MPEG frames", async () => {
    const target = write("tagged.mp3", Buffer.concat([id3v2Tag(), mpeg1Layer3Frames(20)]));

    await expect(extractDurationFast(target)).resolves.toEqual({
      durationMs: (20 * 1152 * 1000) / 44_100,
      sampleRate: 44_100,
      channels: 2,
    });
  });

  it("reads mdhd from an m4a whose moov follows mdat", async () => {
    const target = write("tone.m4a", m4aWithMoovAfterMdat());

    await expect(extractDurationFast(target)).resolves.toEqual({
      durationMs: 2000,
      sampleRate: 44_100,
      channels: 2,
    });
  });

  it("returns null for extensions without a fast reader", async () => {
    const target = write("tone.flac", Buffer.from("not audio"));

    await expect(extractDurationFast(target)).resolves.toBeNull();
  });
});

describe("extractMetadata duration fallback", () => {
  it("resolves .aac duration through the full parse", async () => {
    const target = write("long.aac", adtsFrames(300));
    const parseFile = vi.mocked(mm.parseFile);
    parseFile.mockClear();

    const headerOnly = await extractMetadata(target, { fullParse: false });
    expect(headerOnly.duration, "the 32 KiB header has no duration").toBeNull();

    const metadata = await extractMetadata(target, { fullParse: true });
    expect(metadata.format).toBe("aac");
    expect(metadata.duration).toBeCloseTo(6.4, 6);
    expect(metadata.sampleRate).toBe(48_000);
    expect(metadata.channels).toBe(1);
    // The fast reader is mp3-only after the dotlight merge: the probe cannot
    // measure ADTS, so parity could not be shown and the branch is not taken.
    expect(parseFile, "AAC keeps the full parse").toHaveBeenCalled();
  });

  it("resolves VBR .mp3 duration without a header duration", async () => {
    const target = write("long.mp3", mpeg1Layer3Frames(200));
    const parseFile = vi.mocked(mm.parseFile);
    parseFile.mockClear();

    const headerOnly = await extractMetadata(target, { fullParse: false });
    expect(headerOnly.duration, "the 32 KiB header has no duration").toBeNull();

    const metadata = await extractMetadata(target, { fullParse: true });
    expect(metadata.format).toBe("mp3");
    expect(metadata.duration).toBeCloseTo((200 * 1152) / 44_100, 6);
    expect(metadata.sampleRate).toBe(44_100);
    expect(metadata.channels).toBe(2);
    expect(
      parseFile,
      "the fast reader replaces the escalated full parse",
    ).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ duration: true }));
  });
});
