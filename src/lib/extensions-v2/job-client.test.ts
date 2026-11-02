import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchV2JobsByExtension } from "./job-client";

// Area: shelf badge data. The summary route is one request for every
// extension; a failed request reports a message and never invents state.

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("jobs by extension client", () => {
  it("reads the rollup from the summary route", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        ok: true,
        extensions: [
          {
            extensionId: "auto-tag-v2",
            running: 1,
            queued: 0,
            latestJobId: "vjob_1",
            latestState: "running",
            latestAt: "2026-11-02T10:00:00.000Z",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchV2JobsByExtension();
    expect(result).toMatchObject({
      ok: true,
      extensions: [{ extensionId: "auto-tag-v2", running: 1 }],
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/extensions-v2/jobs/summary");
  });

  it("reports the error envelope", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ ok: false, error: { message: "unavailable" } }, 500),
      ),
    );
    expect(await fetchV2JobsByExtension()).toEqual({
      ok: false,
      message: "unavailable",
    });
  });

  it("survives a non-JSON response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not json", { status: 500 })),
    );
    expect(await fetchV2JobsByExtension()).toMatchObject({ ok: false });
  });
});
