// PROTOTYPE ONLY — `/p/foleyard/v4-redesign/dossier`.
//
// Derived readouts and provenance parsing for the three dossier variants.
// Everything here is computed from the shared fixture peaks so a reload never
// changes a number: no audio is decoded in this route.

import type { Asset, TagOrigin } from "../../v3-redesign/fixtures";

export type Similar = { asset: Asset; score: number; note: string };

export const PEAK_TARGET = -3;

/** "0:07.4" — tenths only where the work needs them. */
export function clock(seconds: number, tenths = false): string {
  const total = Math.max(0, seconds);
  const mins = Math.floor(total / 60);
  const secs = total - mins * 60;
  return tenths
    ? `${mins}:${secs.toFixed(1).padStart(4, "0")}`
    : `${mins}:${Math.round(secs).toFixed(0).padStart(2, "0")}`;
}

export function formatDb(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(1)}`;
}

/**
 * Peak and RMS readouts from the drawn peaks. The prototype cannot decode
 * audio, so this is honestly a proxy for level — it never claims to be a
 * measured LUFS value, it just gives the controls something real to move.
 */
export function level(
  asset: Asset,
  gainDb = 0,
  inPoint = 0,
  outPoint = asset.durationSec,
) {
  const total = Math.max(0.2, asset.durationSec);
  const count = asset.peaks.length;
  const start = Math.max(
    0,
    Math.min(count - 1, Math.floor((inPoint / total) * count)),
  );
  const end = Math.max(
    start + 1,
    Math.min(count, Math.ceil((outPoint / total) * count)),
  );
  const peaks = asset.peaks.slice(start, end);
  const peak = Math.max(0.001, ...peaks);
  const rms = Math.sqrt(
    peaks.reduce((sum, value) => sum + value * value, 0) /
      Math.max(1, peaks.length),
  );
  const peakDb = 20 * Math.log10(peak) + gainDb;
  const lufs = 20 * Math.log10(Math.max(0.0001, rms)) - 1 + gainDb;
  return {
    peakDb,
    lufs,
    gainToTarget: PEAK_TARGET - (peakDb - gainDb),
  };
}

export type Usage = { label: string; kind: "collection" | "pack" };

// A sound is rarely just a file. Packs are the blast radius of a rename, a
// trim, or a shelf; the fixture set only carries a few, which is enough to
// show the shape.
const PACKS: Record<string, string[]> = {
  "a-rain-01": ["ambience-north", "night-beds-vol2"],
  "a-thunder-02": ["ambience-north"],
  "a-gate-02": ["trailer-hits", "metal-vol1"],
  "a-door-01": ["trailer-hits"],
  "a-wind-03": ["ambience-north"],
  "a-keys-05": ["foley-spring"],
  "a-ceramic-01": ["trailer-hits"],
  "a-glass-01": ["foley-spring"],
};

export function usedIn(asset: Asset, collections: string[]): Usage[] {
  return [
    ...collections.map((label) => ({
      label,
      kind: "collection" as const,
    })),
    ...(PACKS[asset.id] ?? []).map((label) => ({
      label,
      kind: "pack" as const,
    })),
  ];
}

// --- Provenance -------------------------------------------------------------

export type Actor = "scan" | "rules" | "clap" | "you" | "duplicate" | "other";

export const ACTOR_LABEL: Record<Actor, string> = {
  scan: "scan",
  rules: "rules",
  clap: "clap",
  you: "you",
  duplicate: "dup",
  other: "note",
};

/** The fixture log is prose; this reads the actor off the front of it. */
export function splitEvent(raw: string): { actor: Actor; text: string } {
  const match = raw.match(/^([a-z#0-9 ]+?)\s+—\s+(.*)$/i);
  if (!match) return { actor: "other", text: raw };
  const head = match[1].trim().toLowerCase();
  const actor: Actor = head.startsWith("scan")
    ? "scan"
    : head.startsWith("rules")
      ? "rules"
      : head.startsWith("clap") || head.startsWith("model")
        ? "clap"
        : head.startsWith("you")
          ? "you"
          : head.startsWith("duplicate")
            ? "duplicate"
            : "other";
  return { actor, text: match[2] };
}

export const ORIGIN_LABEL: Record<TagOrigin, string> = {
  manual: "you",
  deterministic: "rules",
  semantic_ai: "clap",
};

// --- Blind comparison -------------------------------------------------------

function hash(value: string): number {
  let out = 0;
  for (let index = 0; index < value.length; index += 1) {
    out = (out * 31 + value.charCodeAt(index)) >>> 0;
  }
  return out;
}

/**
 * Stable slot order, so the two sounds do not swap places every render. The
 * point of the blind test is that you cannot tell which filename you are on.
 */
export function blindOrder(asset: Asset, other: Asset): [Asset, Asset] {
  return hash(`${asset.id}/${other.id}`) % 2 === 0
    ? [asset, other]
    : [other, asset];
}

/** Bucket peaks down to a fixed bar count; same rule as the shared Waveform. */
export function samplePeaks(peaks: number[], bars: number): number[] {
  if (bars >= peaks.length) return peaks;
  const out: number[] = [];
  const bucket = peaks.length / bars;
  for (let index = 0; index < bars; index += 1) {
    const start = Math.floor(index * bucket);
    const end = Math.max(start + 1, Math.floor((index + 1) * bucket));
    let max = 0;
    for (let cursor = start; cursor < end; cursor += 1) {
      max = Math.max(max, peaks[cursor] ?? 0);
    }
    out.push(max);
  }
  return out;
}
