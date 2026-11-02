"use client";

import { useCallback, useState } from "react";

import {
  buildBlindSlots,
  canCompareBlind,
  type BlindCompareInput,
  type BlindMatchOptions,
  type BlindSlot,
} from "@/lib/dossier/blind-compare";

export type BlindComparePhase = "unavailable" | "ready" | "revealed";

export type BlindComparePick = {
  pickedSlot: BlindSlot;
  pickedFileId: string;
  otherFileId: string;
  /** True when the user picked the first argument passed to the hook. */
  pickedWasA: boolean;
};

export type BlindCompareOptions = BlindMatchOptions & {
  /** Injectable for deterministic tests; defaults to Math.random. */
  random?: () => number;
};

type BlindState = {
  idsKey: string;
  aFirst: boolean;
  pick: BlindComparePick | null;
};

function pairKey(a: BlindCompareInput | null, b: BlindCompareInput | null): string {
  return `${a?.fileId ?? ""}\u0000${b?.fileId ?? ""}`;
}

function initialState(
  key: string,
  a: BlindCompareInput | null,
  b: BlindCompareInput | null,
  random: () => number,
): BlindState {
  return {
    idsKey: key,
    aFirst: canCompareBlind(a, b) ? random() < 0.5 : true,
    pick: null,
  };
}

/**
 * Blind A/B comparison of two Audio files.
 *
 * The hook owns only the randomized assignment and the user's pick; the
 * slots and loudness-matched gains are derived from the current inputs on
 * every render, so a measurement arriving late does not reshuffle the
 * blind order. Nothing is persisted.
 */
export function useBlindCompare(
  a: BlindCompareInput | null,
  b: BlindCompareInput | null,
  options: BlindCompareOptions = {},
) {
  const [random] = useState(() => options.random ?? Math.random);
  const key = pairKey(a, b);
  const [state, setState] = useState<BlindState>(() =>
    initialState(key, a, b, random),
  );

  // Derived reset while rendering, like the dossier prototype: the first
  // frame after the pair changes never shows the previous assignment.
  if (state.idsKey !== key) {
    setState(initialState(key, a, b, random));
  }

  const available = canCompareBlind(a, b);
  const optionsForSlots: BlindMatchOptions = {
    targetLufs: options.targetLufs,
    ceilingDb: options.ceilingDb,
    maxGainDb: options.maxGainDb,
  };
  const slots =
    available && a && b
      ? buildBlindSlots(a, b, state.aFirst, optionsForSlots)
      : null;

  const pick = useCallback(
    (slot: BlindSlot) => {
      if (!available || !a || !b || !slots) return;
      const picked = slot === "x" ? slots.x : slots.y;
      const other = slot === "x" ? slots.y : slots.x;
      setState((previous) => {
        if (previous.pick) return previous;
        return {
          ...previous,
          pick: {
            pickedSlot: slot,
            pickedFileId: picked.fileId,
            otherFileId: other.fileId,
            pickedWasA: picked.fileId === a.fileId,
          },
        };
      });
    },
    [a, available, b, slots],
  );

  const reset = useCallback(() => {
    setState({
      idsKey: pairKey(a, b),
      aFirst: canCompareBlind(a, b) ? random() < 0.5 : true,
      pick: null,
    });
  }, [a, b, random]);

  const phase: BlindComparePhase = !available
    ? "unavailable"
    : state.pick
      ? "revealed"
      : "ready";

  return {
    phase,
    available,
    revealed: phase === "revealed",
    x: slots?.x ?? null,
    y: slots?.y ?? null,
    pickResult: state.pick,
    pick,
    reset,
  };
}
