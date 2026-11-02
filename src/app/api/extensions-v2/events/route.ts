import type { NextRequest } from "next/server";

import {
  encodeV2SseComment,
  encodeV2SseFrame,
  V2_EVENTS_HEARTBEAT_MS,
  V2_EVENTS_SSE_HEADERS,
} from "@/lib/extensions-v2/event-stream";
import { getV2Events } from "@/lib/extensions-v2/events";

export const dynamic = "force-dynamic";

/**
 * GET /api/extensions-v2/events — stream the process-wide v2 event bus
 * (settings, state, approvals, job transitions, contribution refresh)
 * to renderer subscribers.
 *
 * This is delivery for the existing five contracts, not a new event
 * vocabulary: the payload is the same `V2EventPayload` the host emits,
 * and subscribers still reread state of record on receipt. The stream
 * closes when the browser disconnects; no listener survives the
 * connection.
 */
export function GET(request: NextRequest) {
  const bus = getV2Events();
  const encoder = new TextEncoder();

  let closed = false;
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const cleanup = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (closed) return;
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
    unsubscribe?.();
    unsubscribe = null;
    try {
      controller.close();
    } catch {
      // Already closed by the runtime; nothing to release.
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup(controller);
        }
      };
      write(encodeV2SseComment("connected"));
      unsubscribe = bus.subscribe("*", (payload) => write(encodeV2SseFrame(payload)));
      heartbeat = setInterval(
        () => write(encodeV2SseComment("heartbeat")),
        V2_EVENTS_HEARTBEAT_MS,
      );
      request.signal.addEventListener("abort", () => cleanup(controller), {
        once: true,
      });
    },
    cancel() {
      // The consumer went away; release the bus listener and timer.
      if (closed) return;
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = null;
      unsubscribe?.();
      unsubscribe = null;
    },
  });

  return new Response(stream, { headers: { ...V2_EVENTS_SSE_HEADERS } });
}
