// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  WAVEFORM_PEAK_COUNT,
  generateWaveformWithController,
  type WaveformNativeController,
  type WaveformPeaks,
} from "@/lib/waveform-generator";
import type { NativePeaksMode } from "./native-peaks-contract";

function peaks(offset: number): WaveformPeaks {
  return {
    peaks: Array.from({ length: WAVEFORM_PEAK_COUNT }, (_, index) => (index + offset) / WAVEFORM_PEAK_COUNT),
    supported: true,
  };
}

type FakeController = WaveformNativeController & {
  disable: ReturnType<typeof vi.fn<(reason: string) => void>>;
  request: ReturnType<typeof vi.fn<(filePath: string) => Promise<WaveformPeaks>>>;
};

function fakeController(
  mode: NativePeaksMode,
  request: (filePath: string) => Promise<WaveformPeaks>,
): FakeController {
  let disabled = false;
  return {
    mode,
    enabled: () => mode !== "off" && !disabled,
    request: vi.fn(request),
    disable: vi.fn(() => {
      disabled = true;
    }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("generateWaveformWithController", () => {
  it("uses only Node when the mode is off", async () => {
    const node = peaks(0);
    const nodeGenerator = vi.fn(async () => node);
    const controller = fakeController("off", async () => peaks(100));

    await expect(
      generateWaveformWithController("C:\\music\\a.wav", controller, nodeGenerator),
    ).resolves.toBe(node);
    expect(nodeGenerator).toHaveBeenCalledTimes(1);
    expect(controller.request).not.toHaveBeenCalled();
    expect(controller.disable).not.toHaveBeenCalled();
  });

  it("returns native output when mode is on and native succeeds", async () => {
    const native = peaks(100);
    const nodeGenerator = vi.fn(async () => peaks(0));
    const controller = fakeController("on", async () => native);

    await expect(
      generateWaveformWithController("C:\\music\\a.wav", controller, nodeGenerator),
    ).resolves.toBe(native);
    expect(controller.request).toHaveBeenCalledWith("C:\\music\\a.wav");
    expect(nodeGenerator).not.toHaveBeenCalled();
  });

  it("falls back to Node, disables once and stays on Node after a native rejection", async () => {
    const node = peaks(0);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const nodeGenerator = vi.fn(async () => node);
    const controller = fakeController("on", async () => {
      throw new Error("sidecar crashed");
    });

    await expect(
      generateWaveformWithController("C:\\music\\a.wav", controller, nodeGenerator),
    ).resolves.toBe(node);

    expect(controller.disable).toHaveBeenCalledTimes(1);
    expect(controller.disable).toHaveBeenCalledWith("sidecar crashed");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(JSON.stringify("C:\\music\\a.wav"));

    await expect(
      generateWaveformWithController("C:\\music\\b.wav", controller, nodeGenerator),
    ).resolves.toBe(node);
    expect(controller.request).toHaveBeenCalledTimes(1);
    expect(controller.disable).toHaveBeenCalledTimes(1);
    expect(nodeGenerator).toHaveBeenCalledTimes(2);
  });

  it("returns Node without warning or disabling when shadow results agree", async () => {
    const node = peaks(0);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const nodeGenerator = vi.fn(async () => node);
    const controller = fakeController("shadow", async () => peaks(0));

    await expect(
      generateWaveformWithController("C:\\music\\a.wav", controller, nodeGenerator),
    ).resolves.toBe(node);
    expect(controller.request).toHaveBeenCalledTimes(1);
    expect(nodeGenerator).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(controller.disable).not.toHaveBeenCalled();
  });

  it("returns Node, logs the first mismatch and does not disable on a value difference", async () => {
    const node = peaks(0);
    const native = peaks(0);
    native.peaks[5] = 0.123456789;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const nodeGenerator = vi.fn(async () => node);
    const controller = fakeController("shadow", async () => native);

    await expect(
      generateWaveformWithController("C:\\music\\a.wav", controller, nodeGenerator),
    ).resolves.toBe(node);

    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain(JSON.stringify("C:\\music\\a.wav"));
    expect(line).toContain("index=5");
    expect(controller.disable).not.toHaveBeenCalled();
  });

  it("returns Node and disables native when a shadow request rejects", async () => {
    const node = peaks(0);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const nodeGenerator = vi.fn(async () => node);
    const controller = fakeController("shadow", async () => {
      throw new Error("transport broken");
    });

    await expect(
      generateWaveformWithController("C:\\music\\a.wav", controller, nodeGenerator),
    ).resolves.toBe(node);

    expect(controller.disable).toHaveBeenCalledTimes(1);
    expect(controller.disable).toHaveBeenCalledWith("transport broken");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(controller.request).toHaveBeenCalledTimes(1);
  });

  it("propagates a Node rejection in shadow mode instead of losing it", async () => {
    const failure = new Error("node reader failed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const controller = fakeController("shadow", async () => peaks(0));

    await expect(
      generateWaveformWithController("C:\\music\\a.wav", controller, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(warn).not.toHaveBeenCalled();
  });
});
