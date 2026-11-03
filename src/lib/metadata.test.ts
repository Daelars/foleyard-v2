import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  audioData,
  buildCbrMp3,
  buildWav,
  createFixtureDir,
  encodeFlac,
  encodeM4a,
  pcmFormatChunk,
} from "@/lib/__fixtures__/audio-fixtures";
import { extractMetadata } from "@/lib/metadata";
import { cbrMp3Buffer, flacBuffer, wavBuffer } from "@/test/audio-fixtures";

// Area: metadata extraction. `extractMetadata` used to hand music-metadata a
// 32 KiB slice of the file, and the underlying buffer tokenizer reports the
// *buffer* as the file size. Every duration that music-metadata derives from a
// file length was therefore computed against 32 KiB: a WAV's data chunk got
// clamped to the header window and a CBR MP3 duration became "bytes in the
// window / bitrate". At 96 kHz / 24-bit stereo that is 0.0568 s for any file
// bigger than the window (#durations). These tests pin the header pass (the
// one the scanner uses for known files) against real byte layouts.

const dirs: string[] = [];

function scratch(name: string, contents: Buffer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-metadata-"));
  dirs.push(dir);
  const target = path.join(dir, name);
  fs.writeFileSync(target, contents);
  return target;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

let fixtureDir: string;

beforeAll(() => {
  fixtureDir = createFixtureDir();
}, 120_000);

afterAll(() => {
  fs.rmSync(fixtureDir, { recursive: true, force: true });
});

function scratchFixture(name: string, contents: Buffer) {
  const target = path.join(fixtureDir, name);
  fs.writeFileSync(target, contents);
  return target;
}

describe("wav durations", () => {
  const cases: Array<{
    name: string;
    sampleRate: number;
    bitDepth: 16 | 24 | 32;
    channels: number;
    seconds: number;
  }> = [
    { name: "44.1 kHz 16-bit stereo", sampleRate: 44100, bitDepth: 16, channels: 2, seconds: 2 },
    { name: "48 kHz 24-bit stereo", sampleRate: 48000, bitDepth: 24, channels: 2, seconds: 1.5 },
    { name: "96 kHz 24-bit stereo", sampleRate: 96000, bitDepth: 24, channels: 2, seconds: 8 },
    { name: "96 kHz 16-bit stereo mono-length", sampleRate: 96000, bitDepth: 16, channels: 2, seconds: 0.648 },
    { name: "96 kHz 32-bit stereo", sampleRate: 96000, bitDepth: 32, channels: 2, seconds: 0.5 },
    { name: "22.05 kHz 16-bit mono", sampleRate: 22050, bitDepth: 16, channels: 1, seconds: 0.25 },
  ];

  for (const testCase of cases) {
    it(`reports ${testCase.name} from the header pass`, async () => {
      const target = scratch(
        "hit.wav",
        wavBuffer({
          sampleRate: testCase.sampleRate,
          bitDepth: testCase.bitDepth,
          channels: testCase.channels,
          seconds: testCase.seconds,
        }),
      );

      const metadata = await extractMetadata(target, { fullParse: false });

      expect(metadata.duration).toBeCloseTo(testCase.seconds, 3);
      expect(metadata.sampleRate).toBe(testCase.sampleRate);
      expect(metadata.bitDepth).toBe(testCase.bitDepth);
      expect(metadata.channels).toBe(testCase.channels);
      expect(metadata.codec).toBe("PCM");
    });
  }

  it("keeps an 8 s, 4.6 MB 96 kHz/24-bit stereo file at 8 s, not the header window", async () => {
    // The audit case: 4,608,910 bytes of 96 kHz / 24-bit / stereo. The old
    // 32 KiB window fits 5454 samples, which is 0.0568 s.
    const target = scratch(
      "kick.wav",
      wavBuffer({ sampleRate: 96000, bitDepth: 24, channels: 2, seconds: 8 }),
    );

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(fs.statSync(target).size).toBeGreaterThan(4_000_000);
    expect(metadata.duration).toBeCloseTo(8, 3);
  });

  it("finds the header behind a JUNK chunk larger than any header window", async () => {
    const target = scratch(
      "junk.wav",
      wavBuffer({ sampleRate: 22050, seconds: 1, junkBytes: 65536 }),
    );

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.duration).toBeCloseTo(1, 3);
    expect(metadata.sampleRate).toBe(22050);
  });

  it("clamps a data chunk that claims more audio than the file holds", async () => {
    // A cut-off recording: the header says 10 s, the file only carries 1 s.
    const target = scratch(
      "cut.wav",
      wavBuffer({ sampleRate: 48000, seconds: 1, declaredSeconds: 10 }),
    );

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.duration).toBeCloseTo(1, 2);
  });
});

describe("other formats", () => {
  it("reports a CBR mp3 duration from the real file size", async () => {
    // 400 frames * 1152 samples / 44100 Hz = 10.449 s. A 32 KiB window holds
    // 16384 samples, which used to read as 2.05 s.
    const target = scratch("hit.mp3", cbrMp3Buffer({ frames: 400 }));

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.duration).toBeCloseTo((400 * 1152) / 44100, 2);
    expect(metadata.sampleRate).toBe(44100);
    expect(metadata.channels).toBe(2);
    expect(metadata.codec).toContain("MPEG 1 Layer 3");
  });

  it("reports a 96 kHz flac duration from STREAMINFO", async () => {
    const target = scratch(
      "hit.flac",
      flacBuffer({ sampleRate: 96000, bitDepth: 24, channels: 2, seconds: 0.75 }),
    );

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.duration).toBeCloseTo(0.75, 3);
    expect(metadata.sampleRate).toBe(96000);
    expect(metadata.bitDepth).toBe(24);
    expect(metadata.channels).toBe(2);
  });
});

describe("header probe and fallback", () => {
  it("reads a WAVE_FORMAT_EXTENSIBLE header without music-metadata", async () => {
    const fmt = pcmFormatChunk({
      formatTag: 0xfffe,
      extensibleSubFormat: 0x0001,
      channels: 2,
      sampleRate: 96000,
      bitDepth: 24,
    });
    const target = scratchFixture(
      "extensible.wav",
      buildWav([fmt, { id: "data", data: audioData(96000, 6) }]),
    );

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.codec).toBe("non-PCM (65534)");
    expect(metadata.duration).toBeCloseTo(1, 6);
    expect(metadata.sampleRate).toBe(96000);
    expect(metadata.bitDepth).toBe(24);
    expect(metadata.channels).toBe(2);
    expect(metadata.format).toBe("wav");
  });

  it("falls back to music-metadata for M4A", async () => {
    const target = encodeM4a(fixtureDir, "fallback.m4a", {
      sampleRate: 44100,
      channels: 2,
      seconds: 0.5,
    });

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.codec).toContain("AAC");
    expect(metadata.sampleRate).toBe(44100);
    expect(metadata.channels).toBe(2);
    expect(metadata.duration).toBeCloseTo(0.5, 1);
  });

  it("falls back to music-metadata for FLAC", async () => {
    const target = encodeFlac(
      fixtureDir,
      "fallback.flac",
      { sampleRate: 96000, channels: 2, seconds: 0.75 },
      24,
    );

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.codec).toBe("FLAC");
    expect(metadata.duration).toBeCloseTo(0.75, 2);
    expect(metadata.sampleRate).toBe(96000);
    expect(metadata.bitDepth).toBe(24);
    expect(metadata.channels).toBe(2);
  });

  it("keeps a VBR mp3 without a frame count on the full-parse fallback", async () => {
    // Four alternating bitrates: the probe declines, and the escalated
    // music-metadata pass walks every frame. 20 * 1152 / 44100 = 0.5224 s.
    const frames = Array.from({ length: 20 }, (_, index) =>
      buildCbrMp3({
        frames: 1,
        sampleRate: 44100,
        bitrateKbps: index % 2 === 0 ? 128 : 192,
      }),
    );
    const target = scratchFixture("vbr-no-header.mp3", Buffer.concat(frames));

    const metadata = await extractMetadata(target, { fullParse: true });

    expect(metadata.codec).toBe("MPEG 1 Layer 3");
    expect(metadata.duration).toBeCloseTo((20 * 1152) / 44100, 2);
  });

  it("does not treat an ID3 payload in a .wav as an mp3 (extension picks the parser)", async () => {
    // The library has a `.wav` that is really an ID3/MP3 file. music-metadata
    // picks the WAVE parser from the extension and reports nothing; the probe
    // sees MPEG frames but must not override that.
    const target = scratchFixture(
      "misnamed.wav",
      buildCbrMp3({ frames: 20, sampleRate: 44100, bitrateKbps: 128 }),
    );

    const metadata = await extractMetadata(target, { fullParse: false });

    expect(metadata.codec).toBeNull();
    expect(metadata.duration).toBeNull();
  });
});

describe("failure behavior", () => {
  it("rejects an unparseable file instead of inventing a duration", async () => {
    const target = scratch("broken.wav", Buffer.alloc(0));

    await expect(extractMetadata(target, { fullParse: false })).rejects.toThrow();
  });
});
