import type { FileAnalysis } from "@yard-core";

/**
 * Loudness-matched blind A/B state for two Audio files (Dossier).
 *
 * Nothing is persisted: the comparison is an audition aid, not a record
 * of taste. Assignment (which file appears in slot X or Y) is randomized
 * once per pair and re-randomized only when the user asks to compare
 * again. Gains are recalculated as measurements arrive, so the slots do
 * not swap when a pending LUFS readout settles.
 */

export const BLIND_TARGET_LUFS = -16;
export const BLIND_CEILING_DBTP = -1;
export const BLIND_MAX_GAIN_DB = 12;

export type BlindSlot = "x" | "y";

export type BlindCompareInput = {
  fileId: string;
  filename?: string | null;
  analysis: FileAnalysis | null;
};

export type BlindCompareSlot = {
  slot: BlindSlot;
  fileId: string;
  filename: string | null;
  analysis: FileAnalysis | null;
  /** Applied to this slot's playback gain to reach the shared target. */
  gainDb: number;
  /** False when there is no LUFS measurement to match against. */
  matched: boolean;
  /** True when headroom or the gain cap limited the match. */
  limited: boolean;
};

export type BlindMatchOptions = {
  targetLufs?: number;
  ceilingDb?: number;
  maxGainDb?: number;
};

export type BlindMatch = {
  gainDb: number;
  matched: boolean;
  limited: boolean;
};

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Gain that brings one measurement to a shared target LUFS without
 * predicting a true peak above the ceiling. Returns 0 dB when there is no
 * finite LUFS (digital silence or an unmeasured file).
 */
export function loudnessMatchGainDb(
  analysis: FileAnalysis | null,
  options: BlindMatchOptions = {},
): BlindMatch {
  const targetLufs = options.targetLufs ?? BLIND_TARGET_LUFS;
  const ceilingDb = options.ceilingDb ?? BLIND_CEILING_DBTP;
  const maxGainDb = options.maxGainDb ?? BLIND_MAX_GAIN_DB;
  if (!analysis || analysis.integratedLufs === null) {
    return { gainDb: 0, matched: false, limited: false };
  }

  const raw = targetLufs - analysis.integratedLufs;
  const headroomLimited =
    analysis.truePeakDb !== null && raw > ceilingDb - analysis.truePeakDb;
  const ceilingLimitedGain =
    analysis.truePeakDb !== null
      ? Math.min(raw, ceilingDb - analysis.truePeakDb)
      : raw;
  const capped = clamp(ceilingLimitedGain, -maxGainDb, maxGainDb);
  return {
    gainDb: Math.round(capped * 100) / 100,
    matched: true,
    limited: raw !== capped || headroomLimited,
  };
}

function slotFor(
  slot: BlindSlot,
  input: BlindCompareInput,
  options: BlindMatchOptions,
): BlindCompareSlot {
  const match = loudnessMatchGainDb(input.analysis, options);
  return {
    slot,
    fileId: input.fileId,
    filename: input.filename ?? null,
    analysis: input.analysis,
    gainDb: match.gainDb,
    matched: match.matched,
    limited: match.limited,
  };
}

/**
 * Assign the two inputs to X/Y. `aFirst` is decided by the caller (the
 * hook randomizes it); this function stays pure so the assignment and the
 * gains can be tested independently.
 */
export function buildBlindSlots(
  a: BlindCompareInput,
  b: BlindCompareInput,
  aFirst: boolean,
  options: BlindMatchOptions = {},
): { x: BlindCompareSlot; y: BlindCompareSlot } {
  const first = aFirst ? a : b;
  const second = aFirst ? b : a;
  return {
    x: slotFor("x", first, options),
    y: slotFor("y", second, options),
  };
}

/** A blind comparison needs two distinct files. */
export function canCompareBlind(a: BlindCompareInput | null, b: BlindCompareInput | null): boolean {
  return a !== null && b !== null && a.fileId !== b.fileId;
}
