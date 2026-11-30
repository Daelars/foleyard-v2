// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FileAnalysis, FileRegion } from "@yard-core";

import type { FileRecord } from "@/app/library/types";

vi.mock("@/lib/dossier/client", () => ({
  fetchFileAnalysis: vi.fn(),
  postFileAnalysis: vi.fn(),
  fetchFileRegions: vi.fn(),
  createFileRegionRequest: vi.fn(),
  updateFileRegionRequest: vi.fn(),
  deleteFileRegionRequest: vi.fn(),
}));
vi.mock("@/lib/client-waveform", () => ({
  computeAndCachePeaks: vi.fn(async () => []),
}));
vi.mock("./similar", () => ({
  findSimilarSounds: vi.fn(),
  SIMILAR_IDLE: { status: "idle" },
}));

import {
  createFileRegionRequest,
  deleteFileRegionRequest,
  fetchFileAnalysis,
  fetchFileRegions,
} from "@/lib/dossier/client";

import { findSimilarSounds } from "./similar";
import { useDossierWorkbench } from "./use-dossier-workbench";

// Area: the Dossier workbench hook. It reads the analysis route on open,
// defaults the range to the whole file, saves real regions and resolves the
// blind candidate through the existing find-similar command.

const analysis: FileAnalysis = {
  fileId: "f1",
  samplePeakDb: -20,
  truePeakDb: -19.9,
  integratedLufs: -20.1,
  durationSeconds: 2,
  analyzedAt: "2026-11-02T00:00:00.000Z",
  analyzerVersion: 1,
};

const file: FileRecord = {
  id: "f1",
  filename: "rain-hit.wav",
  path: "/library/rain-hit.wav",
  directory: "/library",
  format: ".wav",
  duration: 2,
  sampleRate: 48000,
  bitDepth: 24,
  channels: 2,
  fileSize: 240_000,
  isFavorite: false,
  tags: [],
};

const region: FileRegion = {
  id: "r1",
  fileId: "f1",
  label: "Region",
  startSeconds: 0,
  endSeconds: 2,
  createdAt: "2026-11-02T00:00:00.000Z",
  updatedAt: "2026-11-02T00:00:00.000Z",
};

const fetchAnalysisMock = vi.mocked(fetchFileAnalysis);
const fetchRegionsMock = vi.mocked(fetchFileRegions);
const createRegionMock = vi.mocked(createFileRegionRequest);
const deleteRegionMock = vi.mocked(deleteFileRegionRequest);
const similarMock = vi.mocked(findSimilarSounds);

beforeEach(() => {
  vi.clearAllMocks();
  fetchAnalysisMock.mockResolvedValue({ status: "ready", analysis });
  fetchRegionsMock.mockResolvedValue([]);
  createRegionMock.mockResolvedValue(region);
  deleteRegionMock.mockResolvedValue();
  similarMock.mockResolvedValue({ status: "empty" });
});

describe("useDossierWorkbench", () => {
  it("requests the analysis on open and defaults to the whole file", async () => {
    const { result } = renderHook(() => useDossierWorkbench(file));

    expect(fetchAnalysisMock).toHaveBeenCalledWith("f1");
    await waitFor(() => expect(result.current.analysisStatus).toBe("ready"));
    expect(result.current.analysis).toEqual(analysis);
    expect(result.current.selection).toEqual({
      startSeconds: 0,
      endSeconds: 2,
    });
    expect(result.current.gain.gainDb).toBeCloseTo(4.1, 1);
  });

  it("saves the current range as a real region", async () => {
    const { result } = renderHook(() => useDossierWorkbench(file));
    await waitFor(() => expect(result.current.analysisStatus).toBe("ready"));

    await act(async () => {
      await result.current.saveRegion();
    });

    expect(createRegionMock).toHaveBeenCalledWith("f1", {
      startSeconds: 0,
      endSeconds: 2,
    });
    expect(result.current.regions.map((entry) => entry.id)).toEqual(["r1"]);
  });

  it("applies a saved region to in/out and removes it", async () => {
    fetchRegionsMock.mockResolvedValue([region]);
    const { result } = renderHook(() => useDossierWorkbench(file));
    await waitFor(() => expect(result.current.regions).toHaveLength(1));

    act(() => result.current.selectRegion(region));
    expect(result.current.selection).toEqual({
      startSeconds: 0,
      endSeconds: 2,
    });
    expect(result.current.activeRegionId).toBe("r1");

    await act(async () => {
      await result.current.removeRegion("r1");
    });
    expect(deleteRegionMock).toHaveBeenCalledWith("r1");
  });

  it("keeps the save error instead of silently dropping the region", async () => {
    createRegionMock.mockRejectedValueOnce(new Error("range is invalid"));
    const { result } = renderHook(() => useDossierWorkbench(file));
    await waitFor(() => expect(result.current.analysisStatus).toBe("ready"));

    await act(async () => {
      await result.current.saveRegion();
    });
    expect(result.current.regionError).toBe("range is invalid");
  });

  it("clamps a range set from the sleeve handles to the file", async () => {
    const { result } = renderHook(() => useDossierWorkbench(file));
    await waitFor(() => expect(result.current.analysisStatus).toBe("ready"));

    act(() =>
      result.current.setSelection({ startSeconds: -1, endSeconds: 9 }),
    );
    expect(result.current.selection).toEqual({
      startSeconds: 0,
      endSeconds: 2,
    });

    act(() =>
      result.current.setSelection({ startSeconds: 1.5, endSeconds: 0.5 }),
    );
    expect(result.current.selection.startSeconds).toBeCloseTo(0.4, 5);
    expect(result.current.selection.endSeconds).toBeCloseTo(0.5, 5);
  });

  it("exposes the first similar match as the blind candidate", async () => {
    similarMock.mockResolvedValue({
      status: "ready",
      matches: [
        { fileId: "f2", filename: "thunder-close.wav", score: 0.92 },
        { fileId: "f3", filename: "rain-soft.wav", score: 0.8 },
      ],
    });
    const { result } = renderHook(() =>
      useDossierWorkbench(file, { similarEnabled: true }),
    );

    await waitFor(() => expect(result.current.candidate?.fileId).toBe("f2"));
    expect(similarMock).toHaveBeenCalledWith("f1");
  });

  it("does not ask for similarity when Auto Tag is off", async () => {
    renderHook(() => useDossierWorkbench(file));
    expect(similarMock).not.toHaveBeenCalled();
  });
});
