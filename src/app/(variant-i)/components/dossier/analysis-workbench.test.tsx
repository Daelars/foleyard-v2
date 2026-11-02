// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FileAnalysis } from "@yard-core";

vi.mock("@/lib/dossier/client", () => ({
  fetchFileAnalysis: vi.fn(),
  postFileAnalysis: vi.fn(),
  fetchFileRegions: vi.fn(),
  createFileRegionRequest: vi.fn(),
  updateFileRegionRequest: vi.fn(),
  deleteFileRegionRequest: vi.fn(),
}));

import { fetchFileAnalysis } from "@/lib/dossier/client";

import {
  V3DossierBlind,
  V3DossierLevels,
  V3DossierRegions,
} from "./analysis-workbench";
import type { DossierWorkbench } from "./use-dossier-workbench";

// Area: the Dossier workbench panels. Every visible level comes from the
// measurement, missing data is an explicit state, and the blind comparison
// keeps the match's name hidden until the pick is made.

const analysis: FileAnalysis = {
  fileId: "f1",
  samplePeakDb: -20,
  truePeakDb: -19.9,
  integratedLufs: -20.1,
  durationSeconds: 2,
  analyzedAt: "2026-11-02T00:00:00.000Z",
  analyzerVersion: 1,
};

function workbench(overrides: Partial<DossierWorkbench> = {}): DossierWorkbench {
  return {
    fileId: "f1",
    duration: 2,
    selection: { startSeconds: 0, endSeconds: 2 },
    setSelection: vi.fn(),
    activeRegionId: null,
    analysis,
    analysisStatus: "ready",
    analysisError: null,
    requestAnalysis: vi.fn(),
    regions: [],
    regionsLoading: false,
    regionsError: null,
    refreshRegions: vi.fn(),
    selectRegion: vi.fn(),
    resetSelection: vi.fn(),
    saveRegion: vi.fn(async () => null),
    savingRegion: false,
    regionError: null,
    removeRegion: vi.fn(async () => {}),
    removingRegionId: null,
    gain: { gainDb: -2.5, matched: true, limited: false },
    gainApplied: false,
    toggleGain: vi.fn(),
    loop: false,
    toggleLoop: vi.fn(),
    diff: false,
    toggleDiff: vi.fn(),
    currentPeaks: [],
    candidatePeaks: [],
    similar: { status: "idle" },
    candidate: null,
    ...overrides,
  };
}

const fetchMock = vi.mocked(fetchFileAnalysis);

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ status: "ready", analysis });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("dossier levels", () => {
  it("renders measured in/out, peak, LUFS and gain", () => {
    render(<V3DossierLevels workbench={workbench()} />);

    expect(screen.getByText("0:00.0")).toBeTruthy();
    expect(screen.getByText("0:02.0")).toBeTruthy();
    expect(screen.getByText("2.0s")).toBeTruthy();
    expect(screen.getByText("−20.0 dB")).toBeTruthy();
    expect(screen.getByText("−20.1 dB")).toBeTruthy();
    expect(screen.getByText("−2.5 dB")).toBeTruthy();
    expect(screen.queryByText("Measuring levels…")).toBeNull();
  });

  it("previews the loudness-matched levels only after normalise", () => {
    const toggleGain = vi.fn();
    const { rerender } = render(
      <V3DossierLevels workbench={workbench({ toggleGain })} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "normalise" }));
    expect(toggleGain).toHaveBeenCalled();

    rerender(
      <V3DossierLevels
        workbench={workbench({ gainApplied: true, toggleGain })}
      />,
    );
    expect(screen.getByRole("button", { name: "gain applied" })).toBeTruthy();
    expect(screen.getByText("−22.5 dB")).toBeTruthy();
    expect(screen.getByText("−22.6 dB")).toBeTruthy();
  });

  it("shows pending and failed measurement states without inventing levels", () => {
    const requestAnalysis = vi.fn();
    const { rerender } = render(
      <V3DossierLevels
        workbench={workbench({
          analysisStatus: "pending",
          analysis: null,
          gain: { gainDb: 0, matched: false, limited: false },
        })}
      />,
    );
    expect(screen.getByText("Measuring levels…")).toBeTruthy();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    rerender(
      <V3DossierLevels
        workbench={workbench({
          analysisStatus: "failed",
          analysis: null,
          analysisError: "Could not decode",
          gain: { gainDb: 0, matched: false, limited: false },
          requestAnalysis,
        })}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("Could not decode");
    fireEvent.click(screen.getByRole("button", { name: "Analyse" }));
    expect(requestAnalysis).toHaveBeenCalled();
  });

  it("saves the current range and refuses an empty one", async () => {
    const saveRegion = vi.fn(async () => null);
    const { rerender } = render(
      <V3DossierLevels workbench={workbench({ saveRegion })} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "save region" }));
    expect(saveRegion).toHaveBeenCalled();

    rerender(
      <V3DossierLevels
        workbench={workbench({
          saveRegion,
          selection: { startSeconds: 1, endSeconds: 1 },
        })}
      />,
    );
    expect(
      screen.getByRole("button", { name: "save region" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("toggles loop and enables the diff once a match exists", () => {
    const toggleLoop = vi.fn();
    const toggleDiff = vi.fn();
    const { rerender } = render(
      <V3DossierLevels workbench={workbench({ toggleLoop, toggleDiff })} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "loop" }));
    expect(toggleLoop).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "diff" }).hasAttribute("disabled")).toBe(
      true,
    );

    rerender(
      <V3DossierLevels
        workbench={workbench({
          toggleLoop,
          toggleDiff,
          diff: true,
          candidate: {
            fileId: "f2",
            filename: "thunder-close.wav",
            score: 0.9,
          },
        })}
      />,
    );
    expect(
      screen.getByRole("button", { name: "diff" }).hasAttribute("disabled"),
    ).toBe(false);
  });
});

describe("dossier saved regions", () => {
  it("renders nothing until a region is saved", () => {
    const { container } = render(<V3DossierRegions workbench={workbench()} />);
    expect(container.querySelector(".ds-regionbar")).toBeNull();
    expect(screen.queryByText("No saved regions yet")).toBeNull();
  });

  it("applies and removes a saved region", () => {
    const selectRegion = vi.fn();
    const removeRegion = vi.fn(async () => {});
    const region = {
      id: "r1",
      fileId: "f1",
      label: "Attack",
      startSeconds: 0.25,
      endSeconds: 0.75,
      createdAt: "2026-11-02T00:00:00.000Z",
      updatedAt: "2026-11-02T00:00:00.000Z",
    };
    render(
      <V3DossierRegions
        workbench={workbench({
          regions: [region],
          activeRegionId: "r1",
          selectRegion,
          removeRegion,
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /0:00.3/ }));
    expect(selectRegion).toHaveBeenCalledWith(region);

    fireEvent.click(screen.getByRole("button", { name: "Remove region 1" }));
    expect(removeRegion).toHaveBeenCalledWith("r1");
  });

  it("surfaces a regions read error with retry", () => {
    const refreshRegions = vi.fn();
    render(
      <V3DossierRegions
        workbench={workbench({
          regionsError: "Could not load regions",
          refreshRegions,
        })}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not load regions",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refreshRegions).toHaveBeenCalled();
  });
});

describe("dossier blind comparison", () => {
  const candidate = {
    fileId: "f2",
    filename: "thunder-close.wav",
    score: 0.92,
  };

  it("hides the candidate name until a pick and reveals it afterwards", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    const onAudition = vi.fn();
    render(
      <V3DossierBlind
        fileId="f1"
        filename="rain-hit.wav"
        analysis={analysis}
        candidate={candidate}
        workbench={workbench({
          currentPeaks: [0.2, 0.4],
          candidatePeaks: [0.5, 0.7],
        })}
        onAudition={onAudition}
      />,
    );

    expect(screen.queryByText("thunder-close.wav")).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("f2"));

    fireEvent.click(screen.getByRole("button", { name: "Hear 2" }));
    expect(onAudition).toHaveBeenCalledWith("f2");

    fireEvent.click(screen.getByRole("button", { name: "Pick 2" }));
    expect(screen.getByText("thunder-close.wav")).toBeTruthy();
    expect(screen.getByText("0.92")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Compare again" }));
    expect(screen.queryByText("thunder-close.wav")).toBeNull();
  });

  it("renders nothing without a candidate", () => {
    const { container } = render(
      <V3DossierBlind
        fileId="f1"
        filename="rain-hit.wav"
        analysis={analysis}
        candidate={null}
        workbench={workbench()}
        onAudition={vi.fn()}
      />,
    );
    expect(container.querySelector(".ds-blind")).toBeNull();
  });
});
