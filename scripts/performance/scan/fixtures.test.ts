import { describe, expect, it } from "vitest";

import { flatWavSpecs, mulberry32, wavHeader } from "./fixtures.mjs";

describe("flat fixture generator", () => {
  it("is deterministic per seed and stays in the documented ranges", () => {
    const first = flatWavSpecs(42, 200);
    const second = flatWavSpecs(42, 200);
    expect(second).toEqual(first);

    for (const spec of first) {
      expect([44100, 48000]).toContain(spec.sampleRate);
      expect([16, 24]).toContain(spec.bitsPerSample);
      expect([1, 2]).toContain(spec.channels);
      expect(spec.seconds).toBeGreaterThanOrEqual(0.05);
      expect(spec.seconds).toBeLessThanOrEqual(0.5);
      expect(spec.frames).toBe(Math.round(spec.seconds * spec.sampleRate));
    }

    expect(flatWavSpecs(43, 200)).not.toEqual(first);
  });

  it("rounds the RNG to [0, 1)", () => {
    const next = mulberry32(7);
    for (let index = 0; index < 100; index += 1) {
      const value = next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("writes a canonical PCM RIFF header", () => {
    for (const bitsPerSample of [16, 24]) {
      for (const channels of [1, 2]) {
        const spec = { index: 0, sampleRate: 48000, bitsPerSample, channels, seconds: 0.25, frames: 12000 };
        const header = wavHeader(spec);
        const blockAlign = channels * (bitsPerSample / 8);
        const dataBytes = 12000 * blockAlign;

        expect(header).toHaveLength(44);
        expect(header.toString("ascii", 0, 4)).toBe("RIFF");
        expect(header.readUInt32LE(4)).toBe(36 + dataBytes);
        expect(header.toString("ascii", 8, 12)).toBe("WAVE");
        expect(header.toString("ascii", 12, 16)).toBe("fmt ");
        expect(header.readUInt32LE(16)).toBe(16);
        expect(header.readUInt16LE(20)).toBe(1);
        expect(header.readUInt16LE(22)).toBe(channels);
        expect(header.readUInt32LE(24)).toBe(48000);
        expect(header.readUInt32LE(28)).toBe(48000 * blockAlign);
        expect(header.readUInt16LE(32)).toBe(blockAlign);
        expect(header.readUInt16LE(34)).toBe(bitsPerSample);
        expect(header.toString("ascii", 36, 40)).toBe("data");
        expect(header.readUInt32LE(40)).toBe(dataBytes);
      }
    }
  });
});
