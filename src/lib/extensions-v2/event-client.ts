"use client";

import type { V2EventPayload, V2EventType } from "@yard-core";

import { V2_EVENTS_PATH } from "./event-stream";

/**
 * Renderer subscription to the v2 event bus (Application context).
 *
 * The bus lives in the server process; `GET /api/extensions-v2/events`
 * streams it. This client only transports typed payloads: subscribers
 * decide which extension/type they care about and reread state of
 * record on receipt (the bus contract), never treat an event as data.
 *
 * One shared `EventSource` serves every subscriber: shelves mount and
 * unmount often, and a connection per shelf would exhaust the browser's
 * per-host limit. The source closes when the last subscriber disposes.
 * EventSource reconnects on its own. In environments without
 * `EventSource` (jsdom tests, old runtimes) this is a no-op and shelf
 * hooks fall back to their explicit refresh paths.
 */

export type V2ClientEvent = V2EventPayload;

type Listener = (event: V2ClientEvent) => void;

const listeners = new Set<Listener>();
let source: EventSource | null = null;

export function supportsV2EventStream(): boolean {
  return typeof EventSource !== "undefined";
}

function dispatch(message: MessageEvent<string>): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message.data) as unknown;
  } catch {
    return;
  }
  if (!isV2EventPayload(parsed)) return;
  for (const listener of [...listeners]) listener(parsed);
}

function connect(): void {
  if (source || !supportsV2EventStream()) return;
  source = new EventSource(V2_EVENTS_PATH);
  source.addEventListener("message", dispatch as EventListener);
}

function disconnectIfIdle(): void {
  if (listeners.size > 0 || !source) return;
  source.removeEventListener("message", dispatch as EventListener);
  source.close();
  source = null;
}

export function subscribeV2Events(
  listener: Listener,
  options?: { types?: readonly V2EventType[] },
): () => void {
  if (!supportsV2EventStream()) return () => {};
  const types = options?.types ? new Set(options.types) : null;
  const wrapped: Listener = (event) => {
    if (types && !types.has(event.type)) return;
    listener(event);
  };
  listeners.add(wrapped);
  connect();
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    listeners.delete(wrapped);
    disconnectIfIdle();
  };
}

export function isV2EventPayload(value: unknown): value is V2ClientEvent {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.sequence === "number" &&
    typeof candidate.at === "string" &&
    typeof candidate.type === "string" &&
    typeof candidate.extensionId === "string"
  );
}
