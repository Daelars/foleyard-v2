import { describe, expect, it } from "vitest";

import { parseSimilarSoundsResponse } from "./similar";

// Area: find-similar response parsing. The dossier and the dialog read the
// same command envelope; malformed rows are dropped instead of emptying a
// usable panel, and the unavailable reason travels through unchanged.

describe("parseSimilarSoundsResponse", () => {
  it("reads immediate matches and ignores malformed rows", () => {
    const state = parseSimilarSoundsResponse({
      ok: true,
      outcome: {
        kind: "immediate",
        value: {
          matches: [
            JSON.stringify({ fileId: "f2", filename: "thunder.wav", score: 0.91 }),
            "not json",
            JSON.stringify({ fileId: "f3", score: 0.5 }),
          ],
        },
      },
    });
    expect(state).toEqual({
      status: "ready",
      matches: [{ fileId: "f2", filename: "thunder.wav", score: 0.91 }],
    });
  });

  it("reports unavailable with the command's reason", () => {
    expect(
      parseSimilarSoundsResponse({
        ok: true,
        outcome: {
          kind: "immediate",
          value: {
            unavailable: true,
            reason: "Similarity unavailable until audio analysis completes.",
            matches: [],
          },
        },
      }),
    ).toEqual({
      status: "unavailable",
      reason: "Similarity unavailable until audio analysis completes.",
    });

    expect(parseSimilarSoundsResponse({ ok: false, error: { message: "off" } })).toEqual({
      status: "unavailable",
      reason: "off",
    });
  });

  it("reports empty when analysis is available but nothing met the threshold", () => {
    expect(
      parseSimilarSoundsResponse({
        ok: true,
        outcome: { kind: "immediate", value: { unavailable: false, matches: [] } },
      }),
    ).toEqual({ status: "empty" });
  });
});
