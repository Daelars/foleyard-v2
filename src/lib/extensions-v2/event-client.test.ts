// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { isV2EventPayload, subscribeV2Events, supportsV2EventStream } from "./event-client";

// Area: renderer event delivery. One shared EventSource serves every
// shelf subscriber; disposal closes it when the last listener leaves,
// and malformed frames never reach listeners.

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  listeners = new Set<(event: MessageEvent<string>) => void>();
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(_type: string, listener: EventListener) {
    this.listeners.add(listener as unknown as (event: MessageEvent<string>) => void);
  }
  removeEventListener(_type: string, listener: EventListener) {
    this.listeners.delete(listener as unknown as (event: MessageEvent<string>) => void);
  }
  close() {
    this.closed = true;
  }
  emit(data: string) {
    for (const listener of [...this.listeners]) {
      listener({ data } as MessageEvent<string>);
    }
  }
}

function payload(type = "state-changed", extensionId = "auto-tag-v2") {
  return { sequence: 1, at: "2026-11-02T10:00:00.000Z", type, extensionId };
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeEventSource.instances = [];
});

describe("v2 event client", () => {
  it("is a no-op without EventSource", () => {
    expect(supportsV2EventStream()).toBe(false);
    const dispose = subscribeV2Events(() => {});
    expect(() => dispose()).not.toThrow();
  });

  it("shares one connection and filters by type", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const state = vi.fn();
    const jobs = vi.fn();
    const disposeState = subscribeV2Events(state, { types: ["state-changed"] });
    const disposeJobs = subscribeV2Events(jobs);

    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0]!;
    expect(source.url).toBe("/api/extensions-v2/events");

    source.emit(JSON.stringify(payload()));
    expect(state).toHaveBeenCalledTimes(1);
    expect(jobs).toHaveBeenCalledTimes(1);

    source.emit(JSON.stringify(payload("job-transition")));
    expect(state).toHaveBeenCalledTimes(1);
    expect(jobs).toHaveBeenCalledTimes(2);

    source.emit("not json");
    expect(jobs).toHaveBeenCalledTimes(2);

    disposeState();
    expect(source.closed).toBe(false);
    disposeJobs();
    expect(source.closed).toBe(true);
  });

  it("recognizes the event envelope", () => {
    expect(isV2EventPayload(payload())).toBe(true);
    expect(isV2EventPayload({ sequence: 1 })).toBe(false);
  });
});
