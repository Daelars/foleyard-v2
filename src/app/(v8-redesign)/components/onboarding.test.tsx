// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { firstRunScanProgress } from "./onboarding";

// Area: V8 first run. The bar reports the real scan status (`GET
// /api/scan`): phase labels for yard-core's phases, discovered counts
// while walking, and metadata progress against the discovered total.

const status = {
  running: true,
  phase: "discovering",
  discovered: 0,
  indexed: 0,
  skippedUnchanged: 0,
  metadataProcessed: 0,
  added: 0,
  updated: 0,
  removed: 0,
  failed: 0,
  errors: 0,
  total: 0,
  error: null,
};

describe("first run scan progress", () => {
  it("counts discovered files while walking the roots", () => {
    expect(
      firstRunScanProgress({ ...status, phase: "discovering", discovered: 12 }),
    ).toEqual({ label: "Discovering", detail: "12 found", percent: null });
  });

  it("measures metadata against the discovered total", () => {
    expect(
      firstRunScanProgress({
        ...status,
        phase: "metadata",
        discovered: 10,
        total: 10,
        metadataProcessed: 3,
      }),
    ).toEqual({ label: "Reading metadata", detail: "3 / 10", percent: 30 });
  });

  it("settles on the real completion counts", () => {
    expect(
      firstRunScanProgress({
        ...status,
        running: false,
        phase: "complete",
        total: 10,
        added: 8,
      }),
    ).toEqual({ label: "Library ready", detail: "8 added", percent: 100 });
  });

  it("names a failed scan", () => {
    expect(
      firstRunScanProgress({ ...status, running: false, phase: "error" }),
    ).toEqual({ label: "Scan failed", detail: "", percent: null });
  });
});
