// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/dossier/client", () => ({
  fetchFileAnalysis: vi.fn(),
  postFileAnalysis: vi.fn(),
}));

import { fetchFileAnalysis, postFileAnalysis } from "@/lib/dossier/client";
import { FILE_ANALYSIS_CHANGED_EVENT } from "@/lib/dossier/analysis-events";
import type { FileAnalysis } from "@yard-core";

import { useFileAnalysis } from "./use-file-analysis";

// Area: Dossier readout hook. Pending answers are polled, a ready answer
// stops polling, and the command path forces a fresh measurement.

const analysis: FileAnalysis = {
  fileId: "file-a",
  samplePeakDb: -20,
  truePeakDb: -19.9,
  integratedLufs: -20.1,
  durationSeconds: 2,
  analyzedAt: "2026-11-02T00:00:00.000Z",
  analyzerVersion: 1,
};

const fetchMock = vi.mocked(fetchFileAnalysis);
const postMock = vi.mocked(postFileAnalysis);

describe("useFileAnalysis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stays idle without a file", () => {
    const { result } = renderHook(() => useFileAnalysis(null));
    expect(result.current.status).toBe("idle");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("polls a pending measurement until it is ready", async () => {
    fetchMock
      .mockResolvedValueOnce({ status: "pending", analysis: null })
      .mockResolvedValueOnce({ status: "ready", analysis });

    const { result } = renderHook(() =>
      useFileAnalysis("file-a", { pollIntervalMs: 5 }),
    );

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.analysis).toEqual(analysis);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith("file-a");
  });

  it("reports a decode failure with its reason", async () => {
    fetchMock.mockResolvedValueOnce({
      status: "failed",
      analysis: null,
      error: "Could not decode",
    });

    const { result } = renderHook(() => useFileAnalysis("file-b"));
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(result.current.error).toBe("Could not decode");
    expect(result.current.analysis).toBeNull();
  });

  it("forces a fresh measurement through analyze()", async () => {
    fetchMock.mockResolvedValueOnce({ status: "ready", analysis });
    postMock.mockResolvedValueOnce({ status: "ready", analysis });

    const { result } = renderHook(() => useFileAnalysis("file-a"));
    await waitFor(() => expect(result.current.status).toBe("ready"));

    await act(async () => {
      result.current.analyze();
    });
    await waitFor(() => expect(postMock).toHaveBeenCalledWith("file-a", { force: true }));
  });

  it("refetches when the analyze command reports a change for the same file", async () => {
    fetchMock.mockResolvedValue({ status: "ready", analysis });
    const { result } = renderHook(() => useFileAnalysis("file-a"));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    const callsBefore = fetchMock.mock.calls.length;

    act(() => {
      window.dispatchEvent(
        new CustomEvent(FILE_ANALYSIS_CHANGED_EVENT, {
          detail: { fileId: "file-a" },
        }),
      );
    });
    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });

  it("drops the old file's readout when the selection changes", async () => {    fetchMock.mockResolvedValue({ status: "ready", analysis });
    const { result, rerender } = renderHook(
      ({ fileId }: { fileId: string }) =>
        useFileAnalysis(fileId, { pollIntervalMs: 5 }),
      { initialProps: { fileId: "file-a" } },
    );
    await waitFor(() =>
      expect(result.current.analysis?.fileId).toBe("file-a"),
    );

    fetchMock.mockResolvedValueOnce({
      status: "ready",
      analysis: { ...analysis, fileId: "file-b" },
    });
    rerender({ fileId: "file-b" });
    await waitFor(() => expect(result.current.analysis?.fileId).toBe("file-b"));
  });
});
