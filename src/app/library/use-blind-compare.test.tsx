// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { FileAnalysis } from "@yard-core";
import { describe, expect, it } from "vitest";

import { useBlindCompare } from "./use-blind-compare";

// Area: Dossier blind A/B hook. Randomization happens once per pair, the
// pick reveals the answer, reset re-randomizes, and late LUFS measurements
// update gains without swapping the blind slots.

function analysis(fileId: string, integratedLufs: number): FileAnalysis {
  return {
    fileId,
    samplePeakDb: integratedLufs + 3,
    truePeakDb: integratedLufs + 4,
    integratedLufs,
    durationSeconds: 2,
    analyzedAt: "2026-11-02T00:00:00.000Z",
    analyzerVersion: 1,
  };
}

function sequenceRandom(values: number[]): () => number {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)] ?? 0.5;
}

describe("useBlindCompare", () => {
  it("randomizes the slot assignment and reveals the pick", () => {
    const a = { fileId: "file-a", filename: "a.wav", analysis: analysis("file-a", -20) };
    const b = { fileId: "file-b", filename: "b.wav", analysis: analysis("file-b", -26) };

    const { result } = renderHook(() =>
      useBlindCompare(a, b, { random: sequenceRandom([0.9]) }),
    );
    expect(result.current.phase).toBe("ready");
    expect(result.current.x?.fileId).toBe("file-b");

    act(() => result.current.pick("x"));
    expect(result.current.phase).toBe("revealed");
    expect(result.current.pickResult).toMatchObject({
      pickedSlot: "x",
      pickedFileId: "file-b",
      otherFileId: "file-a",
      pickedWasA: false,
    });
  });

  it("re-randomizes on reset and clears the reveal", () => {
    const a = { fileId: "file-a", analysis: analysis("file-a", -20) };
    const b = { fileId: "file-b", analysis: analysis("file-b", -20) };
    const random = sequenceRandom([0.9, 0.1]);
    const { result } = renderHook(() =>
      useBlindCompare(a, b, { random }),
    );
    expect(result.current.x?.fileId).toBe("file-b");

    act(() => result.current.pick("y"));
    expect(result.current.revealed).toBe(true);

    act(() => result.current.reset());
    expect(result.current.revealed).toBe(false);
    expect(result.current.pickResult).toBeNull();
    expect(result.current.x?.fileId).toBe("file-a");
  });

  it("recomputes gains when a measurement arrives without swapping slots", () => {
    const a = { fileId: "file-a", analysis: null };
    const b = { fileId: "file-b", analysis: analysis("file-b", -20) };
    const { result, rerender } = renderHook(
      ({ measured }: { measured: FileAnalysis | null }) =>
        useBlindCompare({ ...a, analysis: measured }, b, {
          random: sequenceRandom([0.1]),
        }),
      { initialProps: { measured: null as FileAnalysis | null } },
    );
    expect(result.current.x?.fileId).toBe("file-a");
    expect(result.current.x?.gainDb).toBe(0);
    expect(result.current.x?.matched).toBe(false);

    rerender({ measured: analysis("file-a", -24) });
    expect(result.current.x?.fileId).toBe("file-a");
    expect(result.current.x?.gainDb).toBe(8);
    expect(result.current.x?.matched).toBe(true);
  });

  it("is unavailable without two distinct files", () => {
    const a = { fileId: "file-a", analysis: analysis("file-a", -20) };
    const { result } = renderHook(() => useBlindCompare(a, null));
    expect(result.current.phase).toBe("unavailable");
    expect(result.current.available).toBe(false);
    act(() => result.current.pick("x"));
    expect(result.current.pickResult).toBeNull();

    const same = renderHook(() =>
      useBlindCompare(a, { ...a, analysis: analysis("file-a", -22) }),
    );
    expect(same.result.current.available).toBe(false);
  });
});
