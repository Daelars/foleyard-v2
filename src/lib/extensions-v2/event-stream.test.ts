import { describe, expect, it } from "vitest";

import {
  encodeV2SseComment,
  encodeV2SseFrame,
  V2_EVENTS_HEARTBEAT_MS,
  V2_EVENTS_PATH,
  V2_EVENTS_SSE_HEADERS,
} from "./event-stream";

// Area: v2 event delivery wire format. The renderer receives the same
// typed payloads the bus emits; heartbeats keep an idle stream open.

describe("v2 event stream encoding", () => {
  it("encodes a typed payload as one SSE data frame", () => {
    const frame = encodeV2SseFrame({
      sequence: 3,
      at: "2026-11-02T10:00:00.000Z",
      type: "state-changed",
      extensionId: "auto-tag-v2",
    });
    expect(frame.startsWith("data: ")).toBe(true);
    expect(frame.endsWith("\n\n")).toBe(true);
    const payload = JSON.parse(frame.slice("data: ".length)) as {
      type: string;
      sequence: number;
    };
    expect(payload).toMatchObject({ type: "state-changed", sequence: 3 });
  });

  it("encodes heartbeats as comments, not events", () => {
    expect(encodeV2SseComment("heartbeat")).toBe(": heartbeat\n\n");
  });

  it("keeps the route path and headers stable", () => {
    expect(V2_EVENTS_PATH).toBe("/api/extensions-v2/events");
    expect(V2_EVENTS_SSE_HEADERS["content-type"]).toContain("text/event-stream");
    expect(V2_EVENTS_SSE_HEADERS["cache-control"]).toContain("no-cache");
    expect(V2_EVENTS_HEARTBEAT_MS).toBeGreaterThan(0);
  });
});
