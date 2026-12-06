// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { RowWaveform } from "./row-waveform";

// Area: the audited wavefarm path. A table row must read the server's peak
// JSON; it must never stream the audio body or decode it in the renderer.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("loads row peaks from /api/waveform and never streams audio", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null as never);
  const fetchSpy = vi.fn(async (url: string) => {
    if (url.startsWith("/api/waveform")) {
      return { ok: true, json: async () => ({ peaks: [0.2, 0.5, 0.9] }) };
    }
    throw new Error(`unexpected fetch of ${url}`);
  });
  vi.stubGlobal("fetch", fetchSpy);

  const { unmount } = render(
    <RowWaveform fileId="row-1" sourceVersion="mtime:size" active={false} />,
  );

  await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  const url = String((fetchSpy.mock.calls[0] as unknown[])[0]);
  expect(url).toContain("/api/waveform");
  expect(url).toContain(`peaks=128`);
  expect(url).not.toContain("/api/audio");
  unmount();
});
