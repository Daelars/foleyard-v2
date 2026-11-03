import fs from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createScratchLibrary, type ScratchLibrary } from "@/test/fixtures";

import { ANALYZER_VERSION, measureFileLoudness, parseLoudnessReport } from "./loudness";
import { concatenate, encodeFloatWav, silence, tone } from "./wav-fixture";

// Area: Dossier level readouts. Measurement is FFmpeg's `ebur128` filter, so
// these tests pin the parts that make its summary match BS.1770 practice and
// the retired TypeScript implementation: the stereo 48 kHz input convention,
// the absolute and relative gates, the sub-block convention for one-shots, and
// the null (not -Infinity) convention for silence.
//
// Calibration follows EBU R128 practice: a full-scale 1 kHz sine reads
// 0 LUFS, so a sine at amplitude 0.1 (-20 dBFS peak) reads -20 LUFS.

const SAMPLE_RATE = 48_000;

let library: ScratchLibrary;
beforeEach(() => {
  library = createScratchLibrary("foleyard-loudness-");
});
afterEach(() => {
  library.dispose();
});

function fixture(name: string, channels: Float32Array[], sampleRate = SAMPLE_RATE): string {
  const file = path.join(library.root, name);
  fs.writeFileSync(file, encodeFloatWav(channels, sampleRate));
  return file;
}

describe("summary parsing", () => {
  // Captured from `ffmpeg -af ...ebur128=peak=true...,astats -f null -`.
  const report = [
    "[Parsed_astats_1 @ 0x1] Peak level dB: -0.516870",
    "[Parsed_astats_1 @ 0x1] Number of samples: 34560",
    "[Parsed_ebur128_2 @ 0x1] Summary:",
    "",
    "  Integrated loudness:",
    "    I:         -15.7 LUFS",
    "    Threshold: -28.6 LUFS",
    "",
    "  Loudness range:",
    "    LRA:         4.2 LU",
    "    Threshold:  -36.6 LUFS",
    "    LRA low:    -19.0 LUFS",
    "    LRA high:   -14.8 LUFS",
    "",
    "  True peak:",
    "    Peak:       -0.4 dBFS",
    "",
  ].join("\n");

  it("reads the integrated value, range, true peak, sample peak and length", () => {
    expect(parseLoudnessReport(report)).toEqual({
      integratedLufs: -15.7,
      loudnessRangeLu: 4.2,
      truePeakDb: -0.4,
      samplePeakDb: -0.51687,
      sampleCount: 34560,
    });
  });

  it("treats a zeroed threshold as 'no gating block'", () => {
    const silent = report
      .replace("I:         -15.7 LUFS", "I:         -70.0 LUFS")
      .replace("Threshold: -28.6 LUFS", "Threshold:   0.0 LUFS")
      .replace("Peak:       -0.4 dBFS", "Peak:       -inf dBFS");
    const parsed = parseLoudnessReport(silent);
    expect(parsed.integratedLufs).toBeNull();
    expect(parsed.truePeakDb).toBeNull();
  });

  it("refuses output without a summary", () => {
    expect(() => parseLoudnessReport("Invalid data found when processing input")).toThrow(
      /no loudness summary/,
    );
  });
});

describe("integrated loudness", () => {
  it("reads a 1 kHz sine at -20 dBFS peak as -20 LUFS", async () => {
    const measurement = await measureFileLoudness(fixture("tone.wav", tone(1_000, 0.1, 5)));
    expect(measurement.samplePeakDb).toBeCloseTo(-20, 1);
    expect(measurement.truePeakDb).toBeCloseTo(-20, 1);
    expect(measurement.integratedLufs).toBeCloseTo(-20, 1);
    expect(measurement.durationSeconds).toBeCloseTo(5, 5);
  });

  it("reads a -33 dBFS peak sine as -33 LUFS", async () => {
    const amplitude = 10 ** (-33 / 20);
    const measurement = await measureFileLoudness(
      fixture("quiet-tone.wav", tone(1_000, amplitude, 5)),
    );
    expect(measurement.integratedLufs).toBeCloseTo(-33, 1);
    expect(measurement.samplePeakDb).toBeCloseTo(-33, 1);
  });

  it("sums channels: one live channel reads 3 LU below both", async () => {
    const signal = tone(1_000, 0.1, 5);
    const leftOnly = [signal[0]!, new Float32Array(signal[1]!.length)];
    const both = await measureFileLoudness(fixture("both.wav", signal));
    const one = await measureFileLoudness(fixture("left.wav", leftOnly));
    expect(both.integratedLufs).not.toBeNull();
    expect(one.integratedLufs).not.toBeNull();
    expect(both.integratedLufs! - one.integratedLufs!).toBeCloseTo(3, 1);
  });

  it("gates a long quiet middle section out of the integrated value", async () => {
    const measurement = await measureFileLoudness(
      fixture(
        "gated.wav",
        concatenate([
          tone(1_000, 0.1, 5),
          tone(1_000, 10 ** (-43 / 20), 30),
          tone(1_000, 0.1, 5),
        ]),
      ),
    );
    expect(measurement.integratedLufs).not.toBeNull();
    expect(Math.abs(measurement.integratedLufs! + 20)).toBeLessThan(0.2);
  });

  it("keeps a short one-shot at its own level instead of the padded block level", async () => {
    const measurement = await measureFileLoudness(
      fixture("oneshot.wav", tone(1_000, 0.1, 0.2)),
    );
    // The padded 400 ms gating block would read -23.0 LUFS.
    expect(measurement.integratedLufs).toBeCloseTo(-20, 1);
    expect(measurement.durationSeconds).toBeCloseTo(0.2, 3);
  });

  it("reports digital silence as null, not negative infinity", async () => {
    const measurement = await measureFileLoudness(fixture("silence.wav", silence(1)));
    expect(measurement.samplePeakDb).toBeNull();
    expect(measurement.truePeakDb).toBeNull();
    expect(measurement.integratedLufs).toBeNull();
    expect(measurement.durationSeconds).toBe(1);
  });

  it("reports an inaudible signal below the absolute gate as null", async () => {
    const measurement = await measureFileLoudness(
      fixture("inaudible.wav", tone(1_000, 0.00008, 2)),
    );
    expect(measurement.integratedLufs).toBeNull();
    expect(measurement.truePeakDb).toBeCloseTo(-81.9, 1);
  });

  it("reports loudness range across two levels", async () => {
    const measurement = await measureFileLoudness(
      fixture(
        "lra.wav",
        concatenate([
          tone(1_000, 0.1, 8),
          tone(1_000, 0.1 * 10 ** (-10 / 20), 8),
        ]),
      ),
    );
    expect(measurement.loudnessRangeLu).toBeCloseTo(10, 1);
  });
});

describe("true peak", () => {
  it("sees inter-sample peaks above the sample peak", async () => {
    // A quarter-rate tone with a 45 degree phase never lands on its crest at a
    // sample position; oversampling must recover it.
    const measurement = await measureFileLoudness(
      fixture("inter-sample.wav", tone(12_000, 0.9, 1, { phase: Math.PI / 4 })),
    );
    expect(measurement.samplePeakDb).toBeCloseTo(-3.92, 1);
    expect(measurement.truePeakDb).toBeGreaterThan(measurement.samplePeakDb! + 1.5);
    expect(measurement.truePeakDb!).toBeLessThan(1);
  });

  it("never reads below the sample peak of a full-scale square", async () => {
    const square = new Float32Array(4_800);
    for (let index = 0; index < square.length; index++) {
      square[index] = index % 2 === 0 ? 1 : -1;
    }
    const measurement = await measureFileLoudness(fixture("square.wav", [square, square]));
    expect(measurement.samplePeakDb).toBeCloseTo(0, 2);
    expect(measurement.truePeakDb!).toBeGreaterThanOrEqual(measurement.samplePeakDb!);
  });
});

describe("input convention", () => {
  it("measures every file through the stereo 48 kHz decode the app used before", async () => {
    // Mono files are up-mixed with FFmpeg's -3 dB pan law, exactly as the
    // retired decode path did, so a mono source reads 3 LU below the same
    // signal in stereo. Pinned so a future decode change cannot silently move
    // every stored mono level.
    const stereo = await measureFileLoudness(fixture("stereo.wav", tone(1_000, 0.1, 5)));
    const mono = await measureFileLoudness(
      fixture("mono.wav", tone(1_000, 0.1, 5, { channels: 1 })),
    );
    expect(stereo.integratedLufs! - mono.integratedLufs!).toBeCloseTo(3, 1);
  });

  it("resamples other rates to the 48 kHz analysis rate", async () => {
    for (const [name, rate] of [
      ["rate-44k.wav", 44_100],
      ["rate-96k.wav", 96_000],
    ] as const) {
      const measurement = await measureFileLoudness(
        fixture(name, tone(1_000, 0.1, 5, { sampleRate: rate }), rate),
      );
      expect(measurement.integratedLufs).toBeCloseTo(-20, 1);
      expect(measurement.durationSeconds).toBeCloseTo(5, 3);
    }
  });
});

describe("failures", () => {
  it("names the file it could not decode", async () => {
    const missing = path.join(library.root, "missing.wav");
    await expect(measureFileLoudness(missing)).rejects.toThrow(
      /Could not decode .*missing\.wav for analysis/,
    );
  });

  it("rejects a file that is not audio", async () => {
    const file = path.join(library.root, "broken.mp3");
    fs.writeFileSync(file, "not audio");
    await expect(measureFileLoudness(file)).rejects.toThrow(
      /Could not decode .*broken\.mp3 for analysis/,
    );
  });

  it("tracks the analyzer version that invalidates cached rows", () => {
    expect(ANALYZER_VERSION).toBe(2);
  });
});
