"use client";

// PROTOTYPE ONLY — `/p/foleyard/sidebar/auto-tag`.
//
// The shared data contract for the Auto Tag sidebar. One simulated tagging run
// over the same 24 fixtures V3 uses, so a variant never invents data and the
// three of them stay comparable.
//
// The point of the model: a tagging run produces *proposals*, not decisions.
// A proposal has a tag, an origin (a filename rule, or the model) and a
// confidence. The file's tier is the weakest proposal in it — the weakest link
// is what a human actually has to look at.

import { useEffect, useMemo, useState } from "react";

import { ASSETS, type Asset } from "../../v3-redesign/fixtures";

export type ProposalOrigin = "rule" | "model";
export type ProposalDecision = "pending" | "accepted" | "rejected";

export type Proposal = {
  id: string;
  name: string;
  origin: ProposalOrigin;
  /** 0–1. Rules that fire on a filename are usually sure; the model is not. */
  confidence: number;
  decision: ProposalDecision;
};

/** Where a file is in the run. `tagging` is the only live state. */
export type FileState = "tagging" | "review" | "accepted" | "skipped" | "snoozed";

/** A file's tier is its weakest proposal, not its best one. */
export type Tier = "confident" | "unsure" | "none";

export type TagFile = {
  key: string;
  asset: Asset;
  state: FileState;
  tier: Tier;
  proposals: Proposal[];
  /** Lowest proposal confidence; 0 when there are none. */
  weak: number;
  /** 0–1, only meaningful while `state === "tagging"`. */
  progress: number;
  /** How the file was matched, for the row's second line. */
  source: string;
  /**
   * When this file last came back to you, in run seconds. The active list is
   * ordered by it and never re-sorts on its own: accepting one file must not
   * move the others under the pointer.
   */
  arrivedAt: number;
  /** Run second at which a snoozed file wakes. */
  snoozeUntil?: number;
};

// --- Derivation ------------------------------------------------------------

const SEEDED_STOPWORDS = new Set([
  "take",
  "loop",
  "bed",
  "long",
  "short",
  "close",
  "near",
  "soft",
  "tight",
  "group",
  "distant",
  "underice",
  "improv",
  "bits",
  "old",
  "raw",
]);

function hash(value: string): number {
  let out = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    out ^= value.charCodeAt(index);
    out = Math.imul(out, 16777619);
  }
  return out >>> 0;
}

function rand(seed: number, salt: number): number {
  const mixed = Math.imul(seed ^ (salt * 2654435761), 2246822519) >>> 0;
  return (mixed % 10000) / 10000;
}

function wordsFor(asset: Asset): string[] {
  if (asset.suggestions.length > 0) return asset.suggestions;
  const tokens = asset.filename
    .replace(/\.[a-z0-9]+$/i, "")
    .split(/[_\-\s]+/)
    .filter((token) => token.length > 2 && !SEEDED_STOPWORDS.has(token));
  return tokens.slice(0, 2);
}

/** Two files deliberately have nothing to propose, so "no signal" is visible. */
const NO_SIGNAL = new Set(["a-ui-click", "a-stream-01"]);

/**
 * Things the model proposes that are not in the filename. Without these the
 * fixture library is all filename rules, and the rule-vs-model distinction the
 * column leans on would never appear on screen.
 */
const MODEL_EXTRAS: Record<string, string[]> = {
  "a-rain-01": ["weather"],
  "a-thunder-02": ["storm"],
  "a-gate-02": ["impact"],
  "a-cafe": ["roomtone"],
};

/** Every third file is a clean rule match: all proposals ≥ 0.85. */
const CONFIDENT_SLOT = 3;

/** Which files are already finished when the sheet mounts. */
const ACCEPTED_AT_MOUNT = new Set(["a-buckle", "a-ceramic-01", "a-glass-01"]);
const SKIPPED_AT_MOUNT = new Set(["a-modem"]);
const TAGGING_AT_MOUNT = new Set(["a-gravel-03", "a-rain-tin"]);
/** Seconds after mount at which the two in-flight files land in review. */
const TAGGING_DURATION = 18;

function buildProposals(asset: Asset, index: number): Proposal[] {
  if (NO_SIGNAL.has(asset.id)) return [];
  const words = wordsFor(asset);
  const seed = hash(asset.id);
  const confident = index % CONFIDENT_SLOT === 0;
  // Origin is a fact about the word, not about its position in the list: a word
  // the filename already contained came from a rule, whatever slot it landed in.
  const fromFilename = (name: string) =>
    asset.filename.toLowerCase().includes(name.toLowerCase());

  const base: Proposal[] = words.map((name, position) => {
    const noise = rand(seed, position + 1);
    let confidence: number;
    if (confident) {
      confidence = 0.86 + noise * 0.11;
    } else if (position === 0) {
      confidence = 0.58 + noise * 0.26;
    } else {
      confidence = 0.44 + noise * 0.34;
    }
    return {
      id: `${asset.id}:${position}`,
      name,
      origin: fromFilename(name) ? "rule" : "model",
      confidence: Math.round(confidence * 100) / 100,
      decision: "pending",
    };
  });

  const extras: Proposal[] = (MODEL_EXTRAS[asset.id] ?? []).map(
    (name, position) => ({
      id: `${asset.id}:model:${position}`,
      name,
      origin: "model",
      confidence: Math.round((0.46 + rand(seed, position + 11) * 0.3) * 100) / 100,
      decision: "pending",
    }),
  );

  return [...base, ...extras];
}

function tierFor(proposals: Proposal[]): Tier {
  if (proposals.length === 0) return "none";
  const weak = Math.min(...proposals.map((proposal) => proposal.confidence));
  return weak >= 0.85 ? "confident" : "unsure";
}

function sourceFor(proposals: Proposal[]): string {
  if (proposals.length === 0) return "no match";
  const rule = proposals.filter((proposal) => proposal.origin === "rule").length;
  const model = proposals.length - rule;
  if (model === 0) return rule === 1 ? "filename rule" : `${rule} filename rules`;
  if (rule === 0) return "clap";
  return "rule + clap";
}

function buildFiles(): TagFile[] {
  return ASSETS.map((asset, index) => {
    const proposals = buildProposals(asset, index);
    const accepted = ACCEPTED_AT_MOUNT.has(asset.id);
    const tagging = TAGGING_AT_MOUNT.has(asset.id);
    const state: FileState = accepted
      ? "accepted"
      : SKIPPED_AT_MOUNT.has(asset.id)
        ? "skipped"
        : tagging
          ? "tagging"
          : "review";

    return {
      key: asset.id,
      asset,
      state,
      tier: tierFor(proposals),
      proposals: accepted
        ? proposals.map((proposal) => ({ ...proposal, decision: "accepted" as const }))
        : SKIPPED_AT_MOUNT.has(asset.id)
          ? proposals.map((proposal) => ({ ...proposal, decision: "rejected" as const }))
          : proposals,
      weak: proposals.length
        ? Math.min(...proposals.map((proposal) => proposal.confidence))
        : 0,
      progress: 0,
      source: sourceFor(proposals),
      // Staggered so the list has an order to keep. Newer first, matching the
      // "last came back to you" ordering the reference uses.
      arrivedAt: -((index + 1) * 30),
    };
  });
}

/** "≥ 0.85", "0.55–0.85", "no match" — the rule each tier stands for. */
export const TIER_META: Record<
  Tier,
  { label: string; hint: string; tone: "success" | "accent" | "quiet" }
> = {
  confident: {
    label: "Confident",
    hint: "≥ 0.85 · safe to accept together",
    tone: "success",
  },
  unsure: {
    label: "Unsure",
    hint: "below 0.85 · read the tag first",
    tone: "accent",
  },
  none: {
    label: "No signal",
    hint: "nothing found · skip or tag by hand",
    tone: "quiet",
  },
};

export const TIER_ORDER: Tier[] = ["confident", "unsure", "none"];

/** Confidence band used for the number and the bar. */
export function bandOf(confidence: number): "high" | "mid" | "low" {
  if (confidence >= 0.85) return "high";
  if (confidence >= 0.65) return "mid";
  return "low";
}

export function pendingCount(file: TagFile): number {
  return file.proposals.filter((proposal) => proposal.decision === "pending").length;
}

export function acceptedNames(file: TagFile): string[] {
  return file.proposals
    .filter((proposal) => proposal.decision === "accepted")
    .map((proposal) => proposal.name);
}

// --- Hook ------------------------------------------------------------------

export type TagRunApi = {
  clock: number;
  files: TagFile[];
  review: TagFile[];
  accepted: TagFile[];
  skipped: TagFile[];
  tagging: TagFile[];
  snoozed: TagFile[];
  focusKey: string | null;
  focus: TagFile | null;
  setFocusKey: (key: string) => void;
  counts: { review: number; accepted: number; skipped: number; tagging: number; snoozed: number };
  tierCounts: Record<Tier, number>;
  /** Every proposal still waiting, across all files. */
  pendingProposals: number;
  totalProposals: number;
  /** Share of proposals already decided, 0–1. */
  decidedShare: number;
  acceptFile: (key: string) => void;
  skipFile: (key: string) => void;
  reopenFile: (key: string) => void;
  /** Park a file without deciding it. */
  snoozeFile: (key: string, seconds?: number) => void;
  unsnoozeFile: (key: string) => void;
  acceptTag: (key: string, proposalId: string) => void;
  rejectTag: (key: string, proposalId: string) => void;
  addTag: (key: string, name: string) => void;
  /** Batch: accept every review file whose weakest proposal is ≥ 0.85. */
  acceptAllConfident: () => void;
  /** Batch by term: accept this tag everywhere it was proposed. */
  acceptEverywhere: (name: string) => void;
  undoLast: () => void;
  canUndo: boolean;
};

/** Open on the first file that actually needs a decision, not one still in flight. */
const FIRST_REVIEW_KEY = buildFiles().find((file) => file.state === "review")?.key ?? null;

export function useTagRun(): TagRunApi {
  const [clock, setClock] = useState(0);
  const [decisions, setDecisions] = useState<TagFile[]>(buildFiles);
  const [focusKey, setFocusKey] = useState<string | null>(FIRST_REVIEW_KEY);
  const [history, setHistory] = useState<TagFile[][]>([]);

  useEffect(() => {
    if (clock >= TAGGING_DURATION) return;
    const timer = window.setInterval(() => setClock((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [clock]);

  // A file that finishes tagging lands in review. Promotion is a function of
  // time, so it is derived at render instead of written into state from an
  // effect — one source of truth, no cascading update. After the run completes
  // nothing moves on its own: the queue only moves when the user moves it.
  const files = useMemo(
    () =>
      decisions.map((file) =>
        file.state === "tagging" && clock >= TAGGING_DURATION
          ? {
              ...file,
              state: "review" as const,
              progress: 1,
              // A finished file comes back at the top of the list, and stays
              // there: the constant, not the clock, keeps the order stable
              // across the second-by-second re-render.
              arrivedAt: TAGGING_DURATION,
            }
          : file,
      ),
    [decisions, clock],
  );

  const mutate = (fn: (current: TagFile[]) => TagFile[]) => {
    const next = fn(decisions);
    setHistory((stack) => [decisions, ...stack].slice(0, 25));
    setDecisions(next);
    // If the focused file just left review, hand focus to the next one instead
    // of leaving the column pointing at a row that is no longer there.
    const focused = next.find((file) => file.key === focusKey);
    if (focused && focused.state !== "review") {
      const fallback = next.find((file) => file.state === "review");
      if (fallback) setFocusKey(fallback.key);
    }
  };

  const patchFile = (key: string, patch: (file: TagFile) => TagFile) => {
    mutate((current) => current.map((file) => (file.key === key ? patch(file) : file)));
  };

  const acceptFile = (key: string) => {
    patchFile(key, (file) => ({
      ...file,
      state: "accepted",
      proposals: file.proposals.map((proposal) => ({
        ...proposal,
        decision: "accepted",
      })),
    }));
  };

  const skipFile = (key: string) => {
    patchFile(key, (file) => ({
      ...file,
      state: "skipped",
      proposals: file.proposals.map((proposal) => ({
        ...proposal,
        decision: "rejected",
      })),
    }));
  };

  const reopenFile = (key: string) => {
    patchFile(key, (file) => ({ ...file, state: "review" }));
  };

  /** Park a file without deciding it. Wakes on a run clock, not wall time. */
  const snoozeFile = (key: string, seconds = 1800) => {
    patchFile(key, (file) => ({
      ...file,
      state: "snoozed",
      snoozeUntil: clock + seconds,
    }));
  };

  const unsnoozeFile = (key: string) => {
    patchFile(key, (file) => ({
      ...file,
      state: "review",
      snoozeUntil: undefined,
      arrivedAt: clock,
    }));
  };

  const decideTag = (
    key: string,
    proposalId: string,
    decision: ProposalDecision,
  ) => {
    patchFile(key, (file) => {
      const proposals = file.proposals.map((proposal) =>
        proposal.id === proposalId ? { ...proposal, decision } : proposal,
      );
      // A file closes itself once nothing is left to decide: accepted if it
      // kept any tag, skipped if every one was rejected. While a tag is still
      // pending, the file stays.
      const closed =
        proposals.length > 0 &&
        proposals.every((proposal) => proposal.decision !== "pending");
      const state: FileState = !closed
        ? file.state
        : proposals.some((proposal) => proposal.decision === "accepted")
          ? "accepted"
          : "skipped";
      return { ...file, proposals, state };
    });
  };

  const acceptTag = (key: string, proposalId: string) =>
    decideTag(key, proposalId, "accepted");
  const rejectTag = (key: string, proposalId: string) =>
    decideTag(key, proposalId, "rejected");

  const addTag = (key: string, name: string) => {
    const clean = name.trim().replace(/^#/, "").toLowerCase();
    if (!clean) return;
    patchFile(key, (file) =>
      file.proposals.some((proposal) => proposal.name === clean)
        ? file
        : {
            ...file,
            proposals: [
              ...file.proposals,
              {
                id: `${file.key}:manual:${clean}`,
                name: clean,
                origin: "rule",
                confidence: 1,
                decision: "accepted",
              },
            ],
          },
    );
  };

  const acceptAllConfident = () => {
    mutate((current) =>
      current.map((file) =>
        file.state === "review" && file.tier === "confident"
          ? {
              ...file,
              state: "accepted",
              proposals: file.proposals.map((proposal) => ({
                ...proposal,
                decision: "accepted",
              })),
            }
          : file,
      ),
    );
  };

  const acceptEverywhere = (name: string) => {
    mutate((current) =>
      current.map((file) =>
        file.state === "review" && file.proposals.some((p) => p.name === name)
          ? {
              ...file,
              proposals: file.proposals.map((proposal) =>
                proposal.name === name
                  ? { ...proposal, decision: "accepted" }
                  : proposal,
              ),
            }
          : file,
      ),
    );
  };

  const undoLast = () => {
    const [head, ...rest] = history;
    if (!head) return;
    setDecisions(head);
    setHistory(rest);
  };

  // The active list is ordered by when each file came back, and nothing else.
  // Accepting one file must not move the rest: the order is a fact about the
  // run, not a score the column recomputes.
  const review = files
    .filter((file) => file.state === "review")
    .sort((a, b) => b.arrivedAt - a.arrivedAt);
  const accepted = files.filter((file) => file.state === "accepted");
  const skipped = files.filter((file) => file.state === "skipped");
  const tagging = files.filter((file) => file.state === "tagging");
  const snoozed = files
    .filter((file) => file.state === "snoozed")
    .sort((a, b) => (a.snoozeUntil ?? 0) - (b.snoozeUntil ?? 0));

  const tierCounts: Record<Tier, number> = {
    confident: review.filter((file) => file.tier === "confident").length,
    unsure: review.filter((file) => file.tier === "unsure").length,
    none: review.filter((file) => file.tier === "none").length,
  };

  const allProposals = files.flatMap((file) => file.proposals);
  const totalProposals = allProposals.length;
  const pendingProposals = allProposals.filter(
    (proposal) => proposal.decision === "pending",
  ).length;

  const focus =
    files.find((file) => file.key === focusKey) ?? review[0] ?? files[0] ?? null;

  return {
    clock,
    files,
    review,
    accepted,
    skipped,
    tagging,
    snoozed,
    focusKey: focus?.key ?? null,
    focus,
    setFocusKey,
    counts: {
      review: review.length,
      accepted: accepted.length,
      skipped: skipped.length,
      tagging: tagging.length,
      snoozed: snoozed.length,
    },
    tierCounts,
    pendingProposals,
    totalProposals,
    decidedShare:
      totalProposals === 0 ? 0 : (totalProposals - pendingProposals) / totalProposals,
    acceptFile,
    skipFile,
    reopenFile,
    snoozeFile,
    unsnoozeFile,
    acceptTag,
    rejectTag,
    addTag,
    acceptAllConfident,
    acceptEverywhere,
    undoLast,
    canUndo: history.length > 0,
  };
}
