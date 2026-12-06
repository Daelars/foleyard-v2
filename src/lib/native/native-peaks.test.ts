// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import {
  createNativePeaksClient,
  createNativePeaksController,
  getNativePeaksController,
  resetNativePeaksControllerForTests,
  type NativePeaksClient,
  type NativePeaksClientOptions,
  type NativePeaksControllerDeps,
} from "./native-peaks";
import {
  NATIVE_PEAKS_PROTOCOL,
  readNativePeaksMode,
} from "./native-peaks-contract";
import type { SidecarExit, SidecarHandle } from "./sidecar";

const HEADER = JSON.stringify({
  kind: "header",
  protocol: NATIVE_PEAKS_PROTOCOL,
  program: "foleyard-peaks",
  version: "test",
});

const PEAK_COUNT = 512;

function peaks(value = 0.5): number[] {
  return Array.from({ length: PEAK_COUNT }, () => value);
}

type FakeHandleOptions = {
  stderr?: string;
};

/**
 * Scriptable sidecar handle. Lines can be pushed after the client has already
 * started reading, which is what the request/response round-trip needs.
 */
class FakeHandle implements SidecarHandle {
  readonly exit: Promise<SidecarExit>;
  readonly written: string[] = [];
  killed = false;
  stdinClosed = false;

  private readonly options: FakeHandleOptions;
  private readonly queue: string[] = [];
  private waiter: ((result: IteratorResult<string, void>) => void) | null =
    null;
  private ended = false;
  private settleExit!: (exit: SidecarExit) => void;

  constructor(options: FakeHandleOptions = {}) {
    this.options = options;
    this.exit = new Promise<SidecarExit>((resolve) => {
      this.settleExit = resolve;
    });
  }

  push(line: string): void {
    if (this.ended) return;
    if (this.waiter) {
      const waiter = this.waiter;
      this.waiter = null;
      waiter({ value: line, done: false });
      return;
    }
    this.queue.push(line);
  }

  /** End stdout; optionally also settle the process exit promise. */
  end(code: number | null = 0, settleExit = true): void {
    if (this.ended) return;
    this.ended = true;
    if (settleExit) {
      this.settleExit({ code, signal: null });
    }
    const waiter = this.waiter;
    this.waiter = null;
    if (waiter) waiter({ value: undefined, done: true });
  }

  async *lines(): AsyncGenerator<string, void, void> {
    for (;;) {
      const result = await this.next();
      if (result.done) return;
      yield result.value;
    }
  }

  stderrTail(maxBytes = 8192): string {
    return (this.options.stderr ?? "").slice(-maxBytes);
  }

  writeLine(line: string): void {
    if (this.ended) return;
    this.written.push(line);
  }

  closeStdin(): void {
    this.stdinClosed = true;
  }

  kill(): void {
    this.killed = true;
    this.end(null);
  }

  private next(): Promise<IteratorResult<string, void>> {
    if (this.queue.length > 0) {
      return Promise.resolve({
        value: this.queue.shift() as string,
        done: false,
      });
    }
    if (this.ended) {
      return Promise.resolve({ value: undefined, done: true });
    }
    return new Promise<IteratorResult<string, void>>((resolve) => {
      this.waiter = resolve;
    });
  }
}

function clientFor(
  handle: FakeHandle,
  options: Partial<NativePeaksClientOptions> = {},
): NativePeaksClient {
  return createNativePeaksClient({
    binaryPath: "C:\\fake\\foleyard-peaks.exe",
    spawn: () => handle,
    headerTimeoutMs: 50,
    requestTimeoutMs: 100,
    log: () => {},
    ...options,
  });
}

function requests(handle: FakeHandle): Array<{ id: number; path: string }> {
  return handle.written.map(
    (line) => JSON.parse(line) as { id: number; path: string },
  );
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("waitFor timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function beginRequest(
  client: NativePeaksClient,
  handle: FakeHandle,
  filePath: string,
): Promise<{ promise: Promise<unknown>; request: { id: number; path: string } }> {
  const promise = client.request(filePath);
  await waitFor(() => handle.written.length === 1);
  return { promise, request: requests(handle)[0] };
}

describe("readNativePeaksMode", () => {
  it.each([
    [undefined, "off"],
    ["", "off"],
    ["0", "off"],
    ["1", "on"],
    ["on", "on"],
    ["true", "on"],
    ["shadow", "shadow"],
    ["garbage", "off"],
    ["ON", "on"],
    ["True", "on"],
    ["Shadow", "shadow"],
    [" 1 ", "on"],
    ["\tshadow\n", "shadow"],
  ] as const)("maps FOLEYARD_NATIVE_PEAKS=%j to %s", (value, expected) => {
    const env = (
      value === undefined ? {} : { FOLEYARD_NATIVE_PEAKS: value }
    ) as NodeJS.ProcessEnv;
    expect(readNativePeaksMode(env)).toBe(expected);
  });
});

describe("createNativePeaksClient", () => {
  it("spawns lazily, writes one request line and matches the response id", async () => {
    const handle = new FakeHandle();
    const spawn = vi.fn(() => handle);
    const client = clientFor(handle, { spawn });

    expect(spawn).not.toHaveBeenCalled();

    handle.push(HEADER);
    const { promise, request } = await beginRequest(
      client,
      handle,
      "C:\\music\\a.wav",
    );

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith({
      binaryPath: "C:\\fake\\foleyard-peaks.exe",
      args: ["--protocol", String(NATIVE_PEAKS_PROTOCOL)],
    });
    expect(request.path).toBe("C:\\music\\a.wav");

    handle.push(
      JSON.stringify({
        id: request.id,
        ok: true,
        supported: true,
        peaks: peaks(0.25),
      }),
    );

    await expect(promise).resolves.toEqual({
      peaks: peaks(0.25),
      supported: true,
    });
    expect(handle.written).toHaveLength(1);
  });

  it("rejects when the sidecar exits before emitting a header", async () => {
    const handle = new FakeHandle();
    handle.end(0);
    const client = clientFor(handle);

    await expect(client.request("C:\\a.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "startup",
      code: "no_header",
    });
  });

  it("rejects an unsupported protocol version", async () => {
    const handle = new FakeHandle();
    handle.push(
      JSON.stringify({
        kind: "header",
        protocol: NATIVE_PEAKS_PROTOCOL + 1,
        program: "foleyard-peaks",
      }),
    );
    const client = clientFor(handle);

    await expect(client.request("C:\\a.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "startup",
      code: "protocol_mismatch",
    });
    expect(handle.killed).toBe(true);
  });

  it("rejects the wrong program name", async () => {
    const handle = new FakeHandle();
    handle.push(
      JSON.stringify({
        kind: "header",
        protocol: NATIVE_PEAKS_PROTOCOL,
        program: "foleyard-discover",
      }),
    );
    const client = clientFor(handle);

    await expect(client.request("C:\\a.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "startup",
      code: "program_mismatch",
    });
    expect(handle.killed).toBe(true);
  });

  it("times out waiting for a header", async () => {
    const handle = new FakeHandle();
    const client = clientFor(handle, { headerTimeoutMs: 20 });

    await expect(client.request("C:\\a.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "startup",
      code: "header_timeout",
    });
    expect(handle.killed).toBe(true);
  });

  it("resolves two concurrent requests by id even when responses arrive out of order", async () => {
    const handle = new FakeHandle();
    handle.push(HEADER);
    const client = clientFor(handle);

    const first = client.request("C:\\a.wav");
    const second = client.request("C:\\b.wav");

    await waitFor(() => handle.written.length === 2);
    const [firstRequest, secondRequest] = requests(handle);
    expect(secondRequest.id).toBeGreaterThan(firstRequest.id);

    const firstPeaks = peaks(0.1);
    const secondPeaks = peaks(0.9);

    handle.push(
      JSON.stringify({
        id: secondRequest.id,
        ok: true,
        supported: false,
        peaks: secondPeaks,
      }),
    );
    handle.push(
      JSON.stringify({
        id: firstRequest.id,
        ok: true,
        supported: true,
        peaks: firstPeaks,
      }),
    );

    await expect(first).resolves.toEqual({
      peaks: firstPeaks,
      supported: true,
    });
    await expect(second).resolves.toEqual({
      peaks: secondPeaks,
      supported: false,
    });
  });

  it("rejects a response whose peaks are not exactly 512 finite 0..1 numbers", async () => {
    const handle = new FakeHandle();
    handle.push(HEADER);
    const client = clientFor(handle);
    const { promise, request } = await beginRequest(
      client,
      handle,
      "C:\\a.wav",
    );

    handle.push(
      JSON.stringify({
        id: request.id,
        ok: true,
        supported: true,
        peaks: [0.5],
      }),
    );

    await expect(promise).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "protocol",
      code: "malformed_response",
    });
  });

  it("rejects malformed JSON and makes later requests reject immediately", async () => {
    const handle = new FakeHandle();
    handle.push(HEADER);
    const client = clientFor(handle);
    const { promise } = await beginRequest(client, handle, "C:\\a.wav");

    handle.push("{not-json");

    await expect(promise).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "protocol",
      code: "malformed_json",
    });
    await expect(client.request("C:\\b.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      code: "malformed_json",
    });
  });

  it("rejects ok:false for the request and all later requests", async () => {
    const handle = new FakeHandle();
    handle.push(HEADER);
    const client = clientFor(handle);
    const { promise, request } = await beginRequest(
      client,
      handle,
      "C:\\a.wav",
    );

    handle.push(
      JSON.stringify({
        id: request.id,
        ok: false,
        error: "decode failed",
      }),
    );

    await expect(promise).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "protocol",
      code: "request_failed",
    });
    await expect(client.request("C:\\b.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      code: "request_failed",
    });
  });

  it("rejects pending requests when stdout EOFs and later requests reject immediately", async () => {
    const handle = new FakeHandle();
    handle.push(HEADER);
    const client = clientFor(handle);
    const { promise } = await beginRequest(client, handle, "C:\\a.wav");

    handle.end(0, false);

    await expect(promise).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "crash",
      code: "eof",
    });
    await expect(client.request("C:\\b.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      code: "eof",
    });
  });

  it("rejects pending requests when the process exits", async () => {
    const handle = new FakeHandle({ stderr: "boom" });
    handle.push(HEADER);
    const client = clientFor(handle);
    const { promise } = await beginRequest(client, handle, "C:\\a.wav");

    handle.end(2);

    await expect(promise).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "crash",
      code: "exited",
    });
    await expect(promise).rejects.toThrow(/boom/);
  });

  it("kills the process on request timeout and rejects later requests", async () => {
    const handle = new FakeHandle();
    handle.push(HEADER);
    const client = clientFor(handle, { requestTimeoutMs: 20 });
    const { promise } = await beginRequest(client, handle, "C:\\a.wav");

    await expect(promise).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "crash",
      code: "request_timeout",
    });
    expect(handle.killed).toBe(true);
    await expect(client.request("C:\\b.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      code: "request_timeout",
    });
  });

  it("close is idempotent, rejects pending requests and kills the process", async () => {
    const handle = new FakeHandle();
    handle.push(HEADER);
    const client = clientFor(handle);
    const { promise } = await beginRequest(client, handle, "C:\\a.wav");

    expect(() => client.close()).not.toThrow();
    expect(() => client.close()).not.toThrow();

    await expect(promise).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "startup",
      code: "closed",
    });
    expect(handle.killed).toBe(true);
    await expect(client.request("C:\\b.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      code: "closed",
    });
  });

  it("close before the first request is a no-op", () => {
    const client = clientFor(new FakeHandle());
    expect(() => client.close()).not.toThrow();
    expect(() => client.close()).not.toThrow();
  });

  it("request never throws synchronously", () => {
    const client = clientFor(new FakeHandle());
    expect(() => {
      void client.request("C:\\a.wav").catch(() => {});
    }).not.toThrow();
    client.close();
  });
});

function fakeClient(): NativePeaksClient & {
  requests: string[];
  closeCalls: number;
} {
  const requests: string[] = [];
  const client = {
    requests,
    closeCalls: 0,
    request(filePath: string) {
      requests.push(filePath);
      return Promise.resolve({ peaks: peaks(0), supported: false });
    },
    close() {
      client.closeCalls += 1;
    },
  };
  return client;
}

function controllerDeps(
  value: string | undefined,
  overrides: Partial<NativePeaksControllerDeps> = {},
): NativePeaksControllerDeps {
  return {
    env: (
      value === undefined ? {} : { FOLEYARD_NATIVE_PEAKS: value }
    ) as NodeJS.ProcessEnv,
    resolveBinary: () => ({
      path: "C:\\fake\\foleyard-peaks.exe",
      source: "env" as const,
    }),
    spawn: () => new FakeHandle(),
    log: () => {},
    platform: "win32",
    arch: "x64",
    ...overrides,
  };
}

describe("createNativePeaksController", () => {
  it("is enabled on win32 x64 when the flag is on and the binary resolves", () => {
    const controller = createNativePeaksController(
      controllerDeps("1", { client: fakeClient() }),
    );

    expect(controller.mode).toBe("on");
    expect(controller.available).toBe(true);
    expect(controller.disabledReason).toBeNull();
    expect(controller.enabled()).toBe(true);
  });

  it("is not enabled when the flag is off, even if available", () => {
    const controller = createNativePeaksController(
      controllerDeps("0", { client: fakeClient() }),
    );

    expect(controller.mode).toBe("off");
    expect(controller.available).toBe(true);
    expect(controller.enabled()).toBe(false);
  });

  it.each([
    ["linux", "x64"],
    ["win32", "arm64"],
    ["darwin", "arm64"],
  ])("gates on platform %s/%s", (platform, arch) => {
    const controller = createNativePeaksController(
      controllerDeps("1", { client: fakeClient(), platform, arch }),
    );

    expect(controller.available).toBe(true);
    expect(controller.enabled()).toBe(false);
  });

  it("is unavailable when no binary resolves", () => {
    const controller = createNativePeaksController(
      controllerDeps("1", { resolveBinary: () => null }),
    );

    expect(controller.available).toBe(false);
    expect(controller.enabled()).toBe(false);
  });

  it("resolves the binary once and caches availability", () => {
    const resolveBinary = vi.fn(() => "C:\\fake\\foleyard-peaks.exe");
    const controller = createNativePeaksController(
      controllerDeps("1", { resolveBinary }),
    );

    expect(controller.available).toBe(true);
    expect(controller.available).toBe(true);
    expect(controller.enabled()).toBe(true);
    expect(resolveBinary).toHaveBeenCalledTimes(1);
  });

  it("disable is sticky and logs only once", () => {
    const log = vi.fn();
    const controller = createNativePeaksController(
      controllerDeps("1", { client: fakeClient(), log }),
    );

    controller.disable("crash:boom");
    controller.disable("second-call");

    expect(controller.disabledReason).toBe("crash:boom");
    expect(controller.enabled()).toBe(false);
    const disableLogs = log.mock.calls
      .map(([line]) => String(line))
      .filter((line) => line.includes("native_peaks disabled reason="));
    expect(disableLogs).toHaveLength(1);
  });

  it("rejects requests when not enabled", async () => {
    const controller = createNativePeaksController(
      controllerDeps("off", { client: fakeClient() }),
    );

    await expect(controller.request("C:\\a.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      phase: "startup",
      code: "not_enabled",
    });
  });

  it("delegates enabled requests to the lazily created client", async () => {
    const client = fakeClient();
    const controller = createNativePeaksController(
      controllerDeps("1", { client }),
    );

    await expect(controller.request("C:\\a.wav")).resolves.toEqual({
      peaks: peaks(0),
      supported: false,
    });
    expect(client.requests).toEqual(["C:\\a.wav"]);
  });

  it("close is idempotent and closes the client", async () => {
    const client = fakeClient();
    const controller = createNativePeaksController(
      controllerDeps("1", { client }),
    );

    controller.close();
    controller.close();

    expect(client.closeCalls).toBe(1);
    await expect(controller.request("C:\\a.wav")).rejects.toMatchObject({
      name: "NativePeaksError",
      code: "closed",
    });
  });
});

describe("native peaks process singleton", () => {
  it("reuses one controller until reset", () => {
    resetNativePeaksControllerForTests();
    try {
      const first = getNativePeaksController();
      expect(getNativePeaksController()).toBe(first);

      resetNativePeaksControllerForTests();
      expect(getNativePeaksController()).not.toBe(first);
    } finally {
      resetNativePeaksControllerForTests();
    }
  });
});
