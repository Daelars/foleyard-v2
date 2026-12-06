import type { FileAnalysis } from "@yard-core";
import { describe, expect, it } from "vitest";

import {
  BLIND_TARGET_LUFS,
  buildBlindSlots,
  canCompareBlind,
  loudnessMatchGainDb,
} from "./blind-compare";

// Area: Dossier blind A/B. Gains come from measured integrated LUFS and are
// capped by true-peak headroom; the X/Y assignment is the only random part.

function analysis(overrides: Partial<FileAnalysis> = {}): FileAnalysis {
  return {
    fileId: "file-a",
    samplePeakDb: -12,
    truePeakDb: -10,
    integratedLufs: -20,
    durationSeconds: 2,
    analyzedAt: "2026-11-02T00:00:00.000Z",
    analyzerVersion: 1,
    ...overrides,
  };
}

describe("loudness-matched gain", () => {
  it("uses integrated LUFS against the shared target", () => {
    const gain = loudnessMatchGainDb(analysis(), { targetLufs: -16 });
    expect(gain.matched).toBe(true);
    expect(gain.gainDb).toBe(4);
    expect(gain.limited).toBe(false);
  });

  it("caps positive gain at the true-peak ceiling", () => {
    const gain = loudnessMatchGainDb(
      analysis({ integratedLufs: -30, truePeakDb: -3 }),
      { targetLufs: -16 },
    );
    // +14 dB to target, but the ceiling leaves only 2 dB of headroom.
    expect(gain.gainDb).toBe(2);
    expect(gain.limited).toBe(true);
  });

  it("clamps attenuation to the configured maximum", () => {
    const gain = loudnessMatchGainDb(
      analysis({ integratedLufs: 0, truePeakDb: -0.1 }),
      { targetLufs: -16, maxGainDb: 12 },
    );
    expect(gain.gainDb).toBe(-12);
    expect(gain.limited).toBe(true);
  });

  it("returns unity for unmeasured or silent audio", () => {
    expect(loudnessMatchGainDb(null)).toEqual({
      gainDb: 0,
      matched: false,
      limited: false,
    });
    expect(
      loudnessMatchGainDb(analysis({ integratedLufs: null, truePeakDb: null })),
    ).toEqual({ gainDb: 0, matched: false, limited: false });
  });

  it("keeps a file already at the target at unity without marking it limited", () => {
    const gain = loudnessMatchGainDb(
      analysis({ integratedLufs: BLIND_TARGET_LUFS, truePeakDb: -2 }),
    );
    expect(gain).toEqual({ gainDb: 0, matched: true, limited: false });
  });
});

describe("blind slot assignment", () => {
  const a = { fileId: "file-a", filename: "a.wav", analysis: analysis() };
  const b = {
    fileId: "file-b",
    filename: "b.wav",
    analysis: analysis({ fileId: "file-b", integratedLufs: -24 }),
  };

  it("keeps the caller's order when aFirst is true", () => {
    const slots = buildBlindSlots(a, b, true);
    expect(slots.x.fileId).toBe("file-a");
    expect(slots.y.fileId).toBe("file-b");
    expect(slots.y.gainDb).toBe(8);
  });

  it("swaps X and Y when aFirst is false", () => {
    const slots = buildBlindSlots(a, b, false);
    expect(slots.x.fileId).toBe("file-b");
    expect(slots.y.fileId).toBe("file-a");
  });

  it("requires two distinct files", () => {
    expect(canCompareBlind(a, b)).toBe(true);
    expect(canCompareBlind(a, { ...b, fileId: "file-a" })).toBe(false);
    expect(canCompareBlind(a, null)).toBe(false);
  });
});
