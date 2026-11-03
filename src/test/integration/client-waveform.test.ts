import { beforeEach, expect, it, vi } from "vitest";

const PEAKS = 512;

/** Quiet first half, loud second half, right channel phase-inverted. */
function stereoBuffer(frames = 44100): AudioBuffer {
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / 44100) * (i < frames / 2 ? 0.02 : 0.7);
    left[i] = sample;
    right[i] = -sample;
  }
  return {
    length: frames,
    numberOfChannels: 2,
    getChannelData: (channel: number) => (channel === 0 ? left : right),
  } as AudioBuffer;
}

async function freshModule() {
  vi.resetModules();
  return import("@/lib/client-waveform");
}

function firstFetchUrl(fetchSpy: ReturnType<typeof vi.fn>) {
  return (fetchSpy.mock.calls[0] as unknown as unknown[])[0];
}

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("decodes real quiet-to-loud peaks in parallel without touching /api/waveform", async () => {
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        return stereoBuffer();
      }
    },
  );
  const fetchSpy = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  vi.stubGlobal("fetch", fetchSpy);
  const { computeAndCachePeaks } = await freshModule();

  const [row, player] = await Promise.all([
    computeAndCachePeaks("file-1", "v1"),
    computeAndCachePeaks("file-1", "v1"),
  ]);
  expect(row).toHaveLength(PEAKS);
  expect(player).toEqual(row);
  // One shared fetch/decode for both callers; the server ffmpeg route is untouched.
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(firstFetchUrl(fetchSpy)).toBe("/api/audio?id=file-1");
  const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  expect(average(row.slice(0, 200))).toBeLessThan(0.15);
  // Opposite stereo phases survive: a mono downmix would cancel to near zero.
  expect(average(row.slice(300))).toBeGreaterThan(0.6);
  expect(Math.max(...row)).toBeCloseTo(1, 3);

  // Repeat visit serves the in-memory cache with no further fetching.
  await computeAndCachePeaks("file-1", "v1");
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

it("falls back to the server route where Web Audio is unavailable", async () => {
  vi.stubGlobal("OfflineAudioContext", undefined);
  vi.stubGlobal("AudioContext", undefined);
  const fetchSpy = vi.fn(async (url: string) => {
    if (typeof url === "string" && url.startsWith("/api/waveform")) {
      return { ok: true, json: async () => ({ peaks: Array(PEAKS).fill(0.5) }) };
    }
    throw new Error(`unexpected fetch of ${url}`);
  });
  vi.stubGlobal("fetch", fetchSpy);
  const { computeAndCachePeaks } = await freshModule();

  const peaks = await computeAndCachePeaks("file-2", "v1");
  expect(peaks).toEqual(Array(PEAKS).fill(0.5));
  expect(String(firstFetchUrl(fetchSpy))).toContain("/api/waveform");
});

it("hands long files to the server peaks route without fetching the body (#232)", async () => {
  const decode = vi.fn();
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        decode();
        return stereoBuffer();
      }
    },
  );
  const fetchSpy = vi.fn(async (url: string) => {
    if (typeof url === "string" && url.startsWith("/api/waveform")) {
      return { ok: true, json: async () => ({ peaks: Array(180).fill(0.4) }) };
    }
    throw new Error(`unexpected fetch of ${url}`);
  });
  vi.stubGlobal("fetch", fetchSpy);
  const { computeAndCachePeaks } = await freshModule();

  const peaks = await computeAndCachePeaks("file-long", "v1", undefined, {
    sizeBytes: 64 * 1024 * 1024,
  });
  expect(peaks).toHaveLength(PEAKS);
  expect(String(firstFetchUrl(fetchSpy))).toContain("/api/waveform");
  expect(String(firstFetchUrl(fetchSpy))).toContain(`peaks=${PEAKS}`);
  expect(decode).not.toHaveBeenCalled();
});

it("keeps list rows on server peaks without streaming or decoding audio", async () => {
  const decode = vi.fn();
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        decode();
        return stereoBuffer();
      }
    },
  );
  const fetchSpy = vi.fn(async (url: string) => {
    if (typeof url === "string" && url.startsWith("/api/waveform")) {
      return { ok: true, json: async () => ({ peaks: Array(128).fill(0.5) }) };
    }
    throw new Error(`unexpected fetch of ${url}`);
  });
  vi.stubGlobal("fetch", fetchSpy);
  const { computeServerPeaks } = await freshModule();

  const peaks = await computeServerPeaks("row-1", "v1");
  expect(peaks).toHaveLength(PEAKS);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(String(firstFetchUrl(fetchSpy))).toContain("/api/waveform");
  expect(String(firstFetchUrl(fetchSpy))).toContain("peaks=128");
  expect(String(firstFetchUrl(fetchSpy))).not.toContain("/api/audio");
  expect(decode).not.toHaveBeenCalled();
});

it("does not let a row's server peaks stand in for the deck decode", async () => {
  const decode = vi.fn();
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        decode();
        return stereoBuffer();
      }
    },
  );
  const fetchSpy = vi.fn(async (url: string) => {
    if (typeof url === "string" && url.startsWith("/api/waveform")) {
      return { ok: true, json: async () => ({ peaks: Array(PEAKS).fill(0.25) }) };
    }
    if (typeof url === "string" && url.startsWith("/api/audio")) {
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    }
    throw new Error(`unexpected fetch of ${url}`);
  });
  vi.stubGlobal("fetch", fetchSpy);
  const { computeAndCachePeaks, computeServerPeaks } = await freshModule();

  await computeServerPeaks("file-mix", "v1");
  const deck = await computeAndCachePeaks("file-mix", "v1");
  expect(decode).toHaveBeenCalledTimes(1);
  const urls = fetchSpy.mock.calls.map((call) => String((call as unknown[])[0]));
  expect(urls.some((url) => url.startsWith("/api/waveform"))).toBe(true);
  expect(urls.some((url) => url.startsWith("/api/audio"))).toBe(true);
  // The decoded audio wins for the deck, not the row's placeholder peaks.
  expect(Math.max(...deck)).toBeCloseTo(1, 3);
});

it("caps simultaneous decode work (#232)", async () => {
  let active = 0;
  let peak = 0;
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return stereoBuffer();
      }
    },
  );
  const fetchSpy = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  vi.stubGlobal("fetch", fetchSpy);
  const { computeAndCachePeaks } = await freshModule();

  await Promise.all(
    Array.from({ length: 8 }, (_, index) => computeAndCachePeaks(`file-cap-${index}`, "v1")),
  );
  expect(peak).toBeLessThanOrEqual(4);
  expect(peak).toBeGreaterThan(1);
});

it("rejects a pre-aborted caller without blocking others", async () => {
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        return stereoBuffer();
      }
    },
  );
  const fetchSpy = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  vi.stubGlobal("fetch", fetchSpy);
  const { computeAndCachePeaks } = await freshModule();

  const controller = new AbortController();
  controller.abort();
  await expect(computeAndCachePeaks("file-3", "v1", controller.signal)).rejects.toThrow();
});

it("survives a remount: an aborted first waiter does not fail the shared decode", async () => {
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        return stereoBuffer();
      }
    },
  );
  let releaseAudio!: (response: { ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }) => void;
  const audioGate = new Promise<{ ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }>(
    (resolve) => {
      releaseAudio = resolve;
    },
  );
  const fetchSpy = vi.fn(async () => audioGate);
  vi.stubGlobal("fetch", fetchSpy);
  const { computeAndCachePeaks } = await freshModule();

  // First mount starts the shared decode; the remount attaches while the
  // audio bytes are still in flight; then the first row unmounts.
  const firstController = new AbortController();
  const first = computeAndCachePeaks("file-4", "v1", firstController.signal);
  const secondController = new AbortController();
  const second = computeAndCachePeaks("file-4", "v1", secondController.signal);
  firstController.abort();
  releaseAudio({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });

  await expect(first).rejects.toThrow();
  const peaks = await second;
  expect(peaks).toHaveLength(PEAKS);
  expect(Math.max(...peaks)).toBeCloseTo(1, 3);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

it("bounds the in-memory peak cache so a long session cannot retain every row", async () => {
  vi.stubGlobal("OfflineAudioContext", undefined);
  vi.stubGlobal("AudioContext", undefined);
  const fetchSpy = vi.fn(async () => ({
    ok: true,
    json: async () => ({ peaks: Array(128).fill(0.5) }),
  }));
  vi.stubGlobal("fetch", fetchSpy);
  const { computeServerPeaks, PEAK_MEMORY_ENTRIES } = await freshModule();

  // One more file than the cache can hold.
  for (let index = 0; index <= PEAK_MEMORY_ENTRIES; index += 1) {
    await computeServerPeaks(`row-${index}`, "v1");
  }
  expect(fetchSpy).toHaveBeenCalledTimes(PEAK_MEMORY_ENTRIES + 1);

  // The most recent entry is still served from memory...
  await computeServerPeaks(`row-${PEAK_MEMORY_ENTRIES}`, "v1");
  expect(fetchSpy).toHaveBeenCalledTimes(PEAK_MEMORY_ENTRIES + 1);

  // ...and the first one was evicted rather than retained forever.
  await computeServerPeaks("row-0", "v1");
  expect(fetchSpy).toHaveBeenCalledTimes(PEAK_MEMORY_ENTRIES + 2);
});
