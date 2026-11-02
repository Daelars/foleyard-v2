import { describe, expect, it } from "vitest";

import {
  kWeightingHighPass,
  kWeightingShelf,
  measureLoudness,
  truePeakOfChannel,
} from "./loudness";

// Area: Dossier level readouts. Signals are generated here so every
// expected value is traceable to a known amplitude. Calibration follows
// EBU R128 practice: a full-scale 1 kHz sine reads 0 LUFS, so a sine at
// amplitude 0.1 (-20 dBFS peak) reads -20 LUFS.

const SAMPLE_RATE = 48_000;

function tone(
  frequency: number,
  amplitude: number,
  seconds: number,
  options: { channels?: number; silentChannel?: number; phase?: number } = {},
): Float32Array[] {
  const channels = options.channels ?? 2;
  const frames = Math.round(SAMPLE_RATE * seconds);
  const result = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let frame = 0; frame < frames; frame++) {
    const value =
      amplitude * Math.sin((2 * Math.PI * frequency * frame) / SAMPLE_RATE + (options.phase ?? 0));
    for (let channel = 0; channel < channels; channel++) {
      if (channel !== options.silentChannel) result[channel]![frame] = value;
    }
  }
  return result;
}

function concatenate(parts: Float32Array[][]): Float32Array[] {
  const channels = Math.max(...parts.map((part) => part.length));
  const frames = parts.reduce((total, part) => total + part[0]!.length, 0);
  return Array.from({ length: channels }, (_, channel) => {
    const joined = new Float32Array(frames);
    let offset = 0;
    for (const part of parts) {
      joined.set(part[channel] ?? new Float32Array(part[0]!.length), offset);
      offset += part[0]!.length;
    }
    return joined;
  });
}

describe("K-weighting", () => {
  it("uses the ITU-R BS.1770-4 coefficients at 48 kHz", () => {
    const shelf = kWeightingShelf(48_000);
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 9);
    expect(shelf.b1).toBeCloseTo(-2.69169618940638, 9);
    expect(shelf.b2).toBeCloseTo(1.19839281085285, 9);
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 9);
    expect(shelf.a2).toBeCloseTo(0.73248077421585, 9);

    const highPass = kWeightingHighPass(48_000);
    expect(highPass.b0).toBeCloseTo(1, 9);
    expect(highPass.b1).toBeCloseTo(-2, 9);
    expect(highPass.b2).toBeCloseTo(1, 9);
    expect(highPass.a1).toBeCloseTo(-1.99004745483398, 9);
    expect(highPass.a2).toBeCloseTo(0.99007225036621, 9);
  });
});

describe("integrated loudness", () => {
  it("reads a 1 kHz sine at -20 dBFS peak as -20 LUFS", () => {
    const measurement = measureLoudness(tone(1_000, 0.1, 5), SAMPLE_RATE);
    expect(measurement.samplePeakDb).toBeCloseTo(-20, 1);
    expect(measurement.truePeakDb).toBeCloseTo(-20, 1);
    expect(measurement.integratedLufs).toBeCloseTo(-20, 1);
    expect(measurement.durationSeconds).toBeCloseTo(5, 5);
  });

  it("reads a -33 dBFS peak sine as -33 LUFS", () => {
    const amplitude = 10 ** (-33 / 20);
    const measurement = measureLoudness(tone(1_000, amplitude, 5), SAMPLE_RATE);
    expect(measurement.integratedLufs).toBeCloseTo(-33, 1);
    expect(measurement.samplePeakDb).toBeCloseTo(-33, 1);
  });

  it("sums channels: one live channel reads 3 LU below both", () => {
    const both = measureLoudness(tone(1_000, 0.1, 5), SAMPLE_RATE);
    const leftOnly = measureLoudness(
      tone(1_000, 0.1, 5, { silentChannel: 1 }),
      SAMPLE_RATE,
    );
    expect(both.integratedLufs).not.toBeNull();
    expect(leftOnly.integratedLufs).not.toBeNull();
    expect(both.integratedLufs! - leftOnly.integratedLufs!).toBeCloseTo(3, 1);
  });

  it("gates a long quiet middle section out of the integrated value", () => {
    const loud = tone(1_000, 0.1, 5);
    const veryQuiet = tone(1_000, 10 ** (-43 / 20), 30);
    const measurement = measureLoudness(
      concatenate([loud, veryQuiet, loud]),
      SAMPLE_RATE,
    );
    expect(measurement.integratedLufs).not.toBeNull();
    expect(Math.abs(measurement.integratedLufs! + 20)).toBeLessThan(0.2);
  });

  it("keeps a short one-shot at its own level instead of padding with silence", () => {
    const measurement = measureLoudness(tone(1_000, 0.1, 0.2), SAMPLE_RATE);
    expect(measurement.integratedLufs).toBeCloseTo(-20, 1);
    expect(measurement.durationSeconds).toBeCloseTo(0.2, 3);
  });

  it("reports digital silence as null, not negative infinity", () => {
    const silence = [new Float32Array(SAMPLE_RATE), new Float32Array(SAMPLE_RATE)];
    const measurement = measureLoudness(silence, SAMPLE_RATE);
    expect(measurement.samplePeakDb).toBeNull();
    expect(measurement.truePeakDb).toBeNull();
    expect(measurement.integratedLufs).toBeNull();
    expect(measurement.durationSeconds).toBe(1);
  });
});

describe("true peak", () => {
  it("sees inter-sample peaks above the sample peak", () => {
    // A quarter-rate tone with a 45 degree phase never lands on its crest
    // at a sample position; oversampling must recover it.
    const signal = tone(12_000, 0.9, 1, { channels: 1, phase: Math.PI / 4 });
    const samplePeak = Math.max(...signal[0]!.map((value) => Math.abs(value)));
    const truePeak = truePeakOfChannel(signal[0]!);
    expect(20 * Math.log10(samplePeak)).toBeCloseTo(-3.92, 1);
    expect(Math.abs(20 * Math.log10(truePeak) + 0.92)).toBeLessThan(0.2);
    expect(20 * Math.log10(truePeak)).toBeGreaterThan(20 * Math.log10(samplePeak) + 1.5);
  });

  it("never reads below the sample peak of a full-scale square", () => {
    const square = new Float32Array(4_800);
    for (let index = 0; index < square.length; index++) {
      square[index] = index % 2 === 0 ? 1 : -1;
    }
    expect(truePeakOfChannel(square)).toBeGreaterThanOrEqual(1);
  });
});
