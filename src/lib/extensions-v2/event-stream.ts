/**
 * Server-sent events delivery for the v2 event bus (Application
 * context).
 *
 * The bus is server-side (`src/lib/extensions-v2/events.ts`); a browser
 * renderer cannot import it. This module owns the wire format and the
 * route path so the renderer hook and the route agree. Frames are
 * `data: <V2EventPayload json>`; comments are heartbeats. Delivery is a
 * notification only: subscribers reread the owning store (shelf list,
 * settings, jobs) on receipt, exactly as the bus contract requires.
 */

export const V2_EVENTS_PATH = "/api/extensions-v2/events";

/** Keeps intermediary connections open while nothing changes. */
export const V2_EVENTS_HEARTBEAT_MS = 15_000;

export const V2_EVENTS_SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  connection: "keep-alive",
  /** Disable proxy buffering; harmless when no proxy sits in front. */
  "x-accel-buffering": "no",
} as const;

/** Encode one typed v2 event as an SSE data frame. */
export function encodeV2SseFrame(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

/** Encode one SSE comment line (heartbeat). */
export function encodeV2SseComment(text: string): string {
  return `: ${text}\n\n`;
}
