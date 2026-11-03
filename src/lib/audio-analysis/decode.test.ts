import fs from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createScratchLibrary, type ScratchLibrary } from "@/test/fixtures";

import {
  decodeToFloat32Channels,
  decodeToMono48k,
  decodeToStereo48k,
} from "./decode";
import { encodeFloatWav, tone } from "./wav-fixture";

/**
 * Decoding feeds both loudness-style inspection and CLAP embeddings, so the
 * samples have to survive the round trip unchanged. Fixtures are float WAVs at
 * the decode rate, which FFmpeg passes through without quantising, so the
 * expectation is the exact signal the test wrote.
 */

let library: ScratchLibrary;
beforeEach(() => {
  library = createScratchLibrary("foleyard-decode-");
});
afterEach(() => {
  library.dispose();
});

function fixture(name: string, channels: Float32Array[], sampleRate = 48_000): string {
  const file = path.join(library.root, name);
  fs.writeFileSync(file, encodeFloatWav(channels, sampleRate));
  return file;
}

function expectSame(actual: Float32Array, expected: Float32Array) {
  expect(actual.length).toBe(expected.length);
  // Float32 round trip through the pipe; compare as float32 values.
  expect(Array.from(new Float32Array(expected))).toEqual(Array.from(actual));
}

describe("decodeToFloat32Channels", () => {
  it("returns mono samples unchanged", async () => {
    const signal = tone(440, 0.5, 0.5, { channels: 1 });
    const [mono] = await decodeToFloat32Channels(fixture("mono.wav", signal), {
      channels: 1,
    });
    expectSame(mono!, signal[0]!);
  });

  it("de-interleaves stereo without mixing the channels", async () => {
    // Opposite signs in the two channels would cancel in a mono down-mix.
    const left = tone(440, 0.5, 0.5, { channels: 1 })[0]!;
    const right = left.map((value) => -value);
    const [decodedLeft, decodedRight] = await decodeToFloat32Channels(
      fixture("stereo.wav", [left, right]),
      { channels: 2 },
    );
    expectSame(decodedLeft!, left);
    expectSame(decodedRight!, right);
  });

  it("assembles a signal that spans many decoder chunks", async () => {
    // 300 k frames is ~2.4 MB of f32le, far beyond one pipe read.
    const frames = 300_000;
    const signal = new Float32Array(frames);
    for (let frame = 0; frame < frames; frame++) {
      signal[frame] = Math.sin(frame / 37) * 0.5;
    }
    const [left, right] = await decodeToFloat32Channels(
      fixture("long.wav", [signal, signal]),
      { channels: 2 },
    );
    expect(left!.length).toBe(frames);
    expectSame(left!, signal);
    expectSame(right!, signal);
  });

  it("resamples and mixes down through the ffmpeg output format", async () => {
    const signal = tone(440, 0.25, 0.5, { channels: 1, sampleRate: 96_000 });
    const mono = await decodeToMono48k(fixture("mono-96k.wav", signal, 96_000));
    expect(mono.length).toBe(24_000);
    expect(Math.max(...mono.map(Math.abs))).toBeCloseTo(0.25, 2);
  });

  it("exposes the stereo 48 kHz helper for analysis", async () => {
    const signal = tone(440, 0.5, 0.25);
    const channels = await decodeToStereo48k(fixture("stereo-helper.wav", signal));
    expect(channels).toHaveLength(2);
    expectSame(channels[0]!, signal[0]!);
  });

  it("rejects an invalid channel count before spawning", async () => {
    await expect(
      decodeToFloat32Channels(fixture("mono.wav", tone(440, 0.5, 0.1, { channels: 1 })), {
        channels: 0,
      }),
    ).rejects.toThrow(/Channel count must be a positive integer/);
  });

  it("names the file it could not decode", async () => {
    const file = path.join(library.root, "broken.mp3");
    fs.writeFileSync(file, "not audio");
    await expect(decodeToFloat32Channels(file)).rejects.toThrow(/broken\.mp3/);
  });
});
