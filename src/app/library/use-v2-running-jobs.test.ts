import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchV2RunningExtensionIds,
  pickRunningExtensionIds,
} from "./use-v2-running-jobs";

// Area: V8 sidebar (piece 8). The running pip reads the existing v2 job
// snapshot; only live states count, and an unreadable list reads as "no
// answer" so the caller can clear the badge.

describe("pickRunningExtensionIds", () => {
  it("keeps only live jobs, once per extension", () => {
    expect(
      pickRunningExtensionIds([
        { extensionId: "auto-tag-v2", state: "running" },
        { extensionId: "auto-tag-v2", state: "queued" },
        { extensionId: "make-pack-v2", state: "succeeded" },
        { extensionId: "folder-janitor-v2", state: "cancellation-requested" },
        { extensionId: "sound-shelf-v2", state: "failed" },
        { extensionId: 7, state: "running" },
        { extensionId: "drop-rules-v2", state: "interrupted" },
      ]),
    ).toEqual(["auto-tag-v2", "folder-janitor-v2"]);
  });

  it("ignores malformed entries", () => {
    expect(pickRunningExtensionIds([{}, { extensionId: "", state: "running" }])).toEqual([]);
  });
});

describe("fetchV2RunningExtensionIds", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function respond(body: unknown, ok = true) {
    return {
      ok,
      json: async () => body,
    } as Response;
  }

  it("reads the job list endpoint and reduces it", async () => {
    vi.mocked(fetch).mockResolvedValue(
      respond({
        ok: true,
        jobs: [
          { extensionId: "auto-tag-v2", state: "running" },
          { extensionId: "auto-tag-v2", state: "succeeded" },
        ],
        nextCursor: null,
      }),
    );
    await expect(fetchV2RunningExtensionIds()).resolves.toEqual(["auto-tag-v2"]);
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/extensions-v2/jobs?limit=50");
  });

  it("reads a failed request and a malformed body as no answer", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(respond({ ok: false }, false));
    await expect(fetchV2RunningExtensionIds()).resolves.toBeNull();

    vi.mocked(fetch).mockResolvedValueOnce(respond({ ok: true, jobs: "none" }));
    await expect(fetchV2RunningExtensionIds()).resolves.toBeNull();

    vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
    await expect(fetchV2RunningExtensionIds()).resolves.toBeNull();
  });
});
