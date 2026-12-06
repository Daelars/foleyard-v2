// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FileRegion } from "@yard-core";

vi.mock("@/lib/dossier/client", () => ({
  fetchFileRegions: vi.fn(),
  createFileRegionRequest: vi.fn(),
  updateFileRegionRequest: vi.fn(),
  deleteFileRegionRequest: vi.fn(),
}));

import {
  createFileRegionRequest,
  deleteFileRegionRequest,
  fetchFileRegions,
  updateFileRegionRequest,
} from "@/lib/dossier/client";
import { FILE_REGIONS_CHANGED_EVENT } from "@/lib/region-events";

import { useFileRegions } from "./use-file-regions";

// Area: Dossier regions hook. The server order is restored locally after
// mutations, other hooks are notified through the renderer-local event,
// and an external event refetches this hook's file only.

function region(overrides: Partial<FileRegion> = {}): FileRegion {
  return {
    id: "rgn_1",
    fileId: "file-a",
    label: "Region",
    startSeconds: 1,
    endSeconds: 2,
    createdAt: "2026-11-02T00:00:00.000Z",
    updatedAt: "2026-11-02T00:00:00.000Z",
    ...overrides,
  };
}

const fetchMock = vi.mocked(fetchFileRegions);
const createMock = vi.mocked(createFileRegionRequest);
const updateMock = vi.mocked(updateFileRegionRequest);
const deleteMock = vi.mocked(deleteFileRegionRequest);

describe("useFileRegions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads and sorts regions by start time", async () => {
    fetchMock.mockResolvedValueOnce([
      region({ id: "rgn_2", startSeconds: 5 }),
      region({ id: "rgn_1", startSeconds: 1 }),
    ]);
    const { result } = renderHook(() => useFileRegions("file-a"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.regions.map((entry) => entry.id)).toEqual([
      "rgn_1",
      "rgn_2",
    ]);
  });

  it("creates a region, keeps order and notifies other hooks", async () => {
    fetchMock.mockResolvedValue([region()]);
    const created = region({ id: "rgn_2", startSeconds: 0.5 });
    createMock.mockResolvedValueOnce(created);
    const onChange = vi.fn();
    window.addEventListener(FILE_REGIONS_CHANGED_EVENT, onChange);

    const { result } = renderHook(() => useFileRegions("file-a"));
    await waitFor(() => expect(result.current.regions).toHaveLength(1));

    await act(async () => {
      await result.current.createRegion({ startSeconds: 0.5, endSeconds: 1 });
    });

    expect(createMock).toHaveBeenCalledWith("file-a", {
      startSeconds: 0.5,
      endSeconds: 1,
    });
    expect(result.current.regions.map((entry) => entry.id)).toEqual([
      "rgn_2",
      "rgn_1",
    ]);
    expect(onChange).toHaveBeenCalledTimes(1);
    window.removeEventListener(FILE_REGIONS_CHANGED_EVENT, onChange);
  });

  it("updates and deletes through the API", async () => {
    fetchMock.mockResolvedValue([region()]);
    updateMock.mockResolvedValueOnce(region({ label: "Tail", endSeconds: 3 }));
    deleteMock.mockResolvedValueOnce();

    const { result } = renderHook(() => useFileRegions("file-a"));
    await waitFor(() => expect(result.current.regions).toHaveLength(1));

    await act(async () => {
      await result.current.updateRegion("rgn_1", { label: "Tail", endSeconds: 3 });
    });
    expect(result.current.regions[0]).toMatchObject({
      label: "Tail",
      endSeconds: 3,
    });

    await act(async () => {
      await result.current.deleteRegion("rgn_1");
    });
    expect(deleteMock).toHaveBeenCalledWith("rgn_1");
    expect(result.current.regions).toEqual([]);
  });

  it("refetches when another hook reports a change for the same file", async () => {
    let current = [region()];
    fetchMock.mockImplementation(async () => current);
    const { result } = renderHook(() => useFileRegions("file-a"));
    await waitFor(() => expect(result.current.regions).toHaveLength(1));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    current = [region({ id: "rgn_2" })];
    act(() => {
      window.dispatchEvent(
        new CustomEvent(FILE_REGIONS_CHANGED_EVENT, {
          detail: { fileId: "file-a" },
        }),
      );
    });
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() =>
      expect(result.current.regions.map((entry) => entry.id)).toEqual(["rgn_2"]),
    );
  });

  it("ignores changes for another file", async () => {
    fetchMock.mockResolvedValue([region()]);
    renderHook(() => useFileRegions("file-a"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    act(() => {
      window.dispatchEvent(
        new CustomEvent(FILE_REGIONS_CHANGED_EVENT, {
          detail: { fileId: "file-b" },
        }),
      );
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
