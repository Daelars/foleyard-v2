import fs from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  audioData,
  buildCbrMp3,
  buildVbriMp3,
  buildWav,
  buildXingMp3,
  createFixtureDir,
  encodeFlac,
  encodeM4a,
  encodeMp3,
  encodeWav,
  pcmFormatChunk,
} from "@/lib/__fixtures__/audio-fixtures";
import { probeAudioFile } from "@/lib/metadata-probe";

// Area: the header probe that replaced `mm.parseFile` on the scan's hot path.
// Every fixture is either a real encode (ffmpeg-static) or a hand-built byte
// layout, so the expected values come from the file that was written, not from
// another parser. The probe must never guess: only complete, understood
// headers return a result, and everything else falls back to music-metadata.

let dir: string;

beforeAll(() => {
  dir = createFixtureDir();
}, 120_000);

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(name: string, contents: Buffer) {
  const target = path.join(dir, name);
  fs.writeFileSync(target, contents);
  return target;
}

function writeAndProbe(name: string, contents: Buffer) {
  return probeAudioFile(write(name, contents));
}

describe("wav headers", () => {
  const encoded: Array<{
    name: string;
    sampleRate: number;
    channels: number;
    seconds: number;
    codec: "pcm_s16le" | "pcm_s24le" | "pcm_s32le" | "pcm_f32le";
    bitDepth: number;
    headerCodec: string;
  }> = [
    { name: "44k16s.wav", sampleRate: 44100, channels: 2, seconds: 1.5, codec: "pcm_s16le", bitDepth: 16, headerCodec: "PCM" },
    { name: "44k16m.wav", sampleRate: 44100, channels: 1, seconds: 0.4, codec: "pcm_s16le", bitDepth: 16, headerCodec: "PCM" },
    // ffmpeg writes WAVE_FORMAT_EXTENSIBLE for anything above 16 bits, and
    // music-metadata does not map that tag: `non-PCM (65534)` is what the
    // library already stores for 24/32-bit WAVs, so it is what the probe must
    // reproduce.
    { name: "48k24s.wav", sampleRate: 48000, channels: 2, seconds: 1.25, codec: "pcm_s24le", bitDepth: 24, headerCodec: "non-PCM (65534)" },
    { name: "96k24s.wav", sampleRate: 96000, channels: 2, seconds: 0.5, codec: "pcm_s24le", bitDepth: 24, headerCodec: "non-PCM (65534)" },
    { name: "48k32s.wav", sampleRate: 48000, channels: 2, seconds: 0.75, codec: "pcm_s32le", bitDepth: 32, headerCodec: "non-PCM (65534)" },
    { name: "44kf32s.wav", sampleRate: 44100, channels: 2, seconds: 0.3, codec: "pcm_f32le", bitDepth: 32, headerCodec: "non-PCM (65534)" },
  ];

  for (const fixture of encoded) {
    it(`reads ${fixture.sampleRate} Hz / ${fixture.bitDepth}-bit / ${fixture.channels}ch ${fixture.headerCodec}`, () => {
      const target = encodeWav(dir, fixture.name, fixture, fixture.codec);

      const probe = probeAudioFile(target, fs.statSync(target).size);

      expect(probe).not.toBeNull();
      expect(probe!.container).toBe("wav");
      expect(probe!.codec).toBe(fixture.headerCodec);
      expect(probe!.sampleRate).toBe(fixture.sampleRate);
      expect(probe!.bitDepth).toBe(fixture.bitDepth);
      expect(probe!.channels).toBe(fixture.channels);
      expect(probe!.duration).toBeCloseTo(fixture.seconds, 2);
    });
  }

  it("reads a WAVE_FORMAT_EXTENSIBLE PCM header with music-metadata's codec string", () => {
    // 24-bit stereo at 96 kHz: the real library's Designed Kick loops.
    const frames = 96_000;
    const fmt = pcmFormatChunk({
      formatTag: 0xfffe,
      extensibleSubFormat: 0x0001,
      channels: 2,
      sampleRate: 96000,
      bitDepth: 24,
    });
    const target = writeAndProbe(
      "extensible.wav",
      buildWav([fmt, { id: "data", data: audioData(frames, 6) }]),
    );

    expect(target).not.toBeNull();
    expect(target!.codec).toBe("non-PCM (65534)");
    expect(target!.sampleRate).toBe(96000);
    expect(target!.bitDepth).toBe(24);
    expect(target!.channels).toBe(2);
    expect(target!.duration).toBeCloseTo(1, 9);
  });

  it("accepts an extensible IEEE-float sub-format", () => {
    const fmt = pcmFormatChunk({
      formatTag: 0xfffe,
      extensibleSubFormat: 0x0003,
      channels: 1,
      sampleRate: 48000,
      bitDepth: 32,
    });
    const probe = writeAndProbe(
      "extensible-float.wav",
      buildWav([fmt, { id: "data", data: audioData(24000, 4) }]),
    );

    expect(probe).not.toBeNull();
    expect(probe!.codec).toBe("non-PCM (65534)");
    expect(probe!.bitDepth).toBe(32);
    expect(probe!.duration).toBeCloseTo(0.5, 9);
  });

  it("reports a plain (non-extensible) IEEE_FLOAT fmt tag", () => {
    const fmt = pcmFormatChunk({
      formatTag: 0x0003,
      channels: 2,
      sampleRate: 44100,
      bitDepth: 32,
    });
    const probe = writeAndProbe(
      "float-tag.wav",
      buildWav([fmt, { id: "data", data: audioData(44100, 8) }]),
    );

    expect(probe).not.toBeNull();
    expect(probe!.codec).toBe("IEEE_FLOAT");
    expect(probe!.bitDepth).toBe(32);
    expect(probe!.duration).toBeCloseTo(1, 6);
  });

  it("walks bext, JUNK, LIST and iXML before fmt with odd-length padding", () => {
    const fmt = pcmFormatChunk({
      formatTag: 1,
      channels: 2,
      sampleRate: 48000,
      bitDepth: 16,
    });
    const probe = writeAndProbe(
      "chunks.wav",
      buildWav([
        { id: "bext", data: Buffer.alloc(602, 0x20) },
        { id: "JUNK", data: Buffer.alloc(65536) },
        { id: "junk", data: Buffer.alloc(7, 0x7f) }, // odd: one pad byte follows
        { id: "LIST", data: Buffer.from("INFOISFT\x05\x00\x00\x00test\x00", "latin1") },
        { id: "iXML", data: Buffer.from("<BWFXML/>", "latin1") },
        fmt,
        { id: "data", data: audioData(4800, 4) },
      ]),
    );

    expect(probe).not.toBeNull();
    expect(probe!.codec).toBe("PCM");
    expect(probe!.sampleRate).toBe(48000);
    expect(probe!.duration).toBeCloseTo(0.1, 6);
  });

  it("uses fact sample counts when a fact chunk precedes fmt", () => {
    const fact = Buffer.alloc(4);
    fact.writeUInt32LE(2400, 0);
    const probe = writeAndProbe(
      "fact.wav",
      buildWav([
        { id: "fact", data: fact },
        pcmFormatChunk({ formatTag: 1, channels: 1, sampleRate: 48000, bitDepth: 16 }),
        { id: "data", data: audioData(4800, 2) },
      ]),
    );

    expect(probe).not.toBeNull();
    expect(probe!.duration).toBeCloseTo(0.05, 6);
  });

  it("clamps a truncated data chunk to the bytes that exist", () => {
    const fmt = pcmFormatChunk({
      formatTag: 1,
      channels: 2,
      sampleRate: 48000,
      bitDepth: 16,
    });
    const probe = writeAndProbe(
      "truncated.wav",
      buildWav([
        fmt,
        { id: "data", data: audioData(48000, 4), declaredSize: 48000 * 4 * 10 },
      ]),
    );

    expect(probe).not.toBeNull();
    expect(probe!.duration).toBeCloseTo(1, 6);
  });

  it("reads an RF64 file whose data length comes from ds64", () => {
    const frames = 48_000;
    const fmt = pcmFormatChunk({
      formatTag: 1,
      channels: 2,
      sampleRate: 48000,
      bitDepth: 24,
    });
    const probe = writeAndProbe(
      "rf64.wav",
      buildWav(
        [
          fmt,
          { id: "data", data: audioData(frames, 6), declaredSize: 0xffffffff },
        ],
        { rf64: true },
      ),
    );

    expect(probe).not.toBeNull();
    expect(probe!.codec).toBe("PCM");
    expect(probe!.duration).toBeCloseTo(1, 6);
  });

  it("clamps a data chunk that carries the 0xFFFFFFFF placeholder", () => {
    // Several editor exports write the RF64 placeholder into a plain RIFF
    // file. music-metadata clamps that length to the bytes present before it
    // looks at the placeholder, so the file still gets a real duration.
    const fmt = pcmFormatChunk({ formatTag: 1, channels: 1, sampleRate: 44100, bitDepth: 16 });
    const probe = writeAndProbe(
      "placeholder-data.wav",
      buildWav([fmt, { id: "data", data: audioData(22050, 2), declaredSize: 0xffffffff }]),
    );

    expect(probe).not.toBeNull();
    expect(probe!.duration).toBeCloseTo(0.5, 6);
  });

  it("returns null for an empty data chunk instead of inventing a duration", () => {
    const fmt = pcmFormatChunk({ formatTag: 1, channels: 1, sampleRate: 44100, bitDepth: 16 });
    const probe = writeAndProbe("empty-data.wav", buildWav([fmt, { id: "data", data: Buffer.alloc(0) }]));

    expect(probe).toBeNull();
  });

  it("returns null for compressed codecs the blockAlign duration cannot measure", () => {
    const adpcm = pcmFormatChunk({
      formatTag: 2,
      channels: 1,
      sampleRate: 44100,
      bitDepth: 4,
      blockAlign: 256,
    });
    const probe = writeAndProbe(
      "adpcm.wav",
      buildWav([adpcm, { id: "data", data: audioData(100, 256) }]),
    );

    expect(probe).toBeNull();
  });

  it("returns null for an extensible chunk whose sub-format is compressed", () => {
    const fmt = pcmFormatChunk({
      formatTag: 0xfffe,
      extensibleSubFormat: 0x0002,
      channels: 1,
      sampleRate: 44100,
      bitDepth: 4,
      blockAlign: 256,
    });
    const probe = writeAndProbe(
      "extensible-adpcm.wav",
      buildWav([fmt, { id: "data", data: audioData(10, 256) }]),
    );

    expect(probe).toBeNull();
  });

  it("returns null for a non-WAVE RIFF container", () => {
    const target = write("not-wave.avi", Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(64)]));
    expect(probeAudioFile(target)).toBeNull();
  });
});

describe("mp3 headers", () => {
  it("computes a CBR duration from the frame count and file size", () => {
    const target = writeAndProbe("cbr.mp3", buildCbrMp3({ frames: 400, sampleRate: 44100, bitrateKbps: 128 }));

    expect(target).not.toBeNull();
    expect(target!.container).toBe("mp3");
    expect(target!.codec).toBe("MPEG 1 Layer 3");
    expect(target!.sampleRate).toBe(44100);
    expect(target!.channels).toBe(2);
    // 400 * 1152 / 44100 = 10.449 s. The old probe's byte/bitrate estimate
    // missed the frame rounding on short files; this pins both.
    expect(target!.duration).toBeCloseTo((400 * 1152) / 44100, 6);
  });

  it("reports a sub-second 48 kHz file as exactly seven frames", () => {
    const target = writeAndProbe("short.mp3", buildCbrMp3({ frames: 7, sampleRate: 48000, bitrateKbps: 128 }));

    expect(target).not.toBeNull();
    expect(target!.duration).toBeCloseTo((7 * 1152) / 48000, 6); // 0.168 s
  });

  it("subtracts an ID3v1 tag from a CBR duration", () => {
    const target = writeAndProbe(
      "cbr-id3v1.mp3",
      buildCbrMp3({ frames: 40, sampleRate: 44100, bitrateKbps: 128, id3v1: true }),
    );

    expect(target).not.toBeNull();
    expect(target!.duration).toBeCloseTo((40 * 1152) / 44100, 6);
  });

  it("skips consecutive padded ID3v2 tags before the first frame", () => {
    const target = writeAndProbe(
      "cbr-id3v2.mp3",
      buildCbrMp3({
        frames: 40,
        sampleRate: 44100,
        bitrateKbps: 128,
        id3v2Padding: [4096, 128],
      }),
    );

    expect(target).not.toBeNull();
    expect(target!.duration).toBeCloseTo((40 * 1152) / 44100, 6);
  });

  it("reads a Xing frame count for a VBR stream", () => {
    const target = writeAndProbe(
      "vbr.mp3",
      buildXingMp3({ frames: 120, sampleRate: 44100, bitrateKbps: 128, audioBitrateKbps: 192 }),
    );

    expect(target).not.toBeNull();
    expect(target!.duration).toBeCloseTo((120 * 1152) / 44100, 6);
  });

  it("reads a VBRI frame count when there is no Xing header", () => {
    const target = writeAndProbe(
      "vbri.mp3",
      buildVbriMp3({ frames: 90, sampleRate: 44100, bitrateKbps: 128, audioBitrateKbps: 192 }),
    );

    expect(target).not.toBeNull();
    expect(target!.duration).toBeCloseTo((90 * 1152) / 44100, 6);
  });

  it("reads MPEG-2 22.05 kHz frames with the shorter samples-per-frame count", () => {
    const target = writeAndProbe(
      "mpeg2.mp3",
      buildCbrMp3({ frames: 100, sampleRate: 22050, bitrateKbps: 64, mono: true }),
    );

    expect(target).not.toBeNull();
    expect(target!.codec).toBe("MPEG 2 Layer 3");
    expect(target!.sampleRate).toBe(22050);
    expect(target!.channels).toBe(1);
    expect(target!.duration).toBeCloseTo((100 * 576) / 22050, 6);
  });

  it("leaves VBR without a frame count to music-metadata", () => {
    // Four frames with differing bitrates and no Xing header: the exact
    // duration needs a full frame walk, which the fallback does.
    const frames = [128, 192, 128, 192].flatMap((bitrateKbps) => {
      const bytes = buildCbrMp3({ frames: 1, sampleRate: 44100, bitrateKbps });
      return [bytes];
    });
    const target = write("vbr-no-header.mp3", Buffer.concat(frames));

    expect(probeAudioFile(target)).toBeNull();
  });

  it("finds the frame behind a large ID3v2 tag beyond one header window", () => {
    const audio = buildCbrMp3({ frames: 20, sampleRate: 44100, bitrateKbps: 128 });
    const padding = Buffer.alloc(200_000);
    const tag = Buffer.alloc(10);
    tag.write("ID3", 0, "latin1");
    tag[3] = 0x04;
    const size = padding.length;
    tag[6] = (size >> 21) & 0x7f;
    tag[7] = (size >> 14) & 0x7f;
    tag[8] = (size >> 7) & 0x7f;
    tag[9] = size & 0x7f;
    const target = writeAndProbe("big-tag.mp3", Buffer.concat([tag, padding, audio]));

    expect(target).not.toBeNull();
    expect(target!.duration).toBeCloseTo((20 * 1152) / 44100, 6);
  });

  describe("real encoder output", () => {
    const fixtures: Array<{
      name: string;
      sampleRate: number;
      channels: number;
      seconds: number;
      options: Parameters<typeof encodeMp3>[2];
      codec: string;
    }> = [
      {
        name: "enc-cbr-44k.mp3",
        sampleRate: 44100,
        channels: 2,
        seconds: 1.5,
        options: { sampleRate: 44100, channels: 2, seconds: 1.5, bitrateKbps: 128, xing: false },
        codec: "MPEG 1 Layer 3",
      },
      {
        name: "enc-cbr-48k.mp3",
        sampleRate: 48000,
        channels: 1,
        seconds: 0.35,
        options: { sampleRate: 48000, channels: 1, seconds: 0.35, bitrateKbps: 128 },
        codec: "MPEG 1 Layer 3",
      },
      {
        name: "enc-vbr-44k.mp3",
        sampleRate: 44100,
        channels: 2,
        seconds: 1.5,
        options: { sampleRate: 44100, channels: 2, seconds: 1.5, vbrQuality: 4 },
        codec: "MPEG 1 Layer 3",
      },
      {
        name: "enc-mpeg2-22k.mp3",
        sampleRate: 22050,
        channels: 1,
        seconds: 0.5,
        options: { sampleRate: 22050, channels: 1, seconds: 0.5, bitrateKbps: 64 },
        codec: "MPEG 2 Layer 3",
      },
    ];

    for (const fixture of fixtures) {
      it(`reads ${fixture.name}`, () => {
        const target = encodeMp3(dir, fixture.name, fixture.options);
        const probe = probeAudioFile(target);

        expect(probe).not.toBeNull();
        expect(probe!.codec).toBe(fixture.codec);
        expect(probe!.sampleRate).toBe(fixture.sampleRate);
        expect(probe!.channels).toBe(fixture.channels);
        // LAME pads the stream with encoder delay and an ID3v2 tag; the frame
        // count is the real stored length, so allow a frame or two of slack.
        expect(probe!.duration).toBeGreaterThan(fixture.seconds - 0.1);
        expect(probe!.duration).toBeLessThan(fixture.seconds + 0.2);
      });
    }
  });
});

describe("formats left to music-metadata", () => {
  it("returns null for FLAC, M4A and unknown containers", () => {
    const flac = encodeFlac(dir, "fallback.flac", {
      sampleRate: 96000,
      channels: 2,
      seconds: 0.5,
    });
    const m4a = encodeM4a(dir, "fallback.m4a", { sampleRate: 44100, channels: 2, seconds: 0.5 });
    const unknown = write("unknown.bin", Buffer.from("not audio at all, just text"));

    expect(probeAudioFile(flac)).toBeNull();
    expect(probeAudioFile(m4a)).toBeNull();
    expect(probeAudioFile(unknown)).toBeNull();
  });

  it("returns null for a file that does not exist", () => {
    expect(probeAudioFile(path.join(dir, "missing.wav"))).toBeNull();
  });
});
