// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useExtensionUi } from "@/app/library/use-extension-ui";
import { emptyV2UiState } from "@/lib/extensions-v2/contributions";
import { subscribeMakePack } from "@/lib/make-pack-request";
import { useV2PaletteBridge } from "./use-v2-palette";

// Area: v2 dialog routing. v2 scan/gather commands return values and
// plans, never UI intents, so palette invocation must open the dialogs
// that orchestrate them (janitor report, gather grants) instead of
// invoking headless. Only immediate per-item commands run headless.

const callbacks = {
  showShelf: () => {},
  openSettings: () => {},
  requestClearShelf: () => {},
  getSelectedFile: () => null,
  addToCollection: async () => {},
  addToShelf: async () => {},
  saveSearch: async () => true,
  renameCollection: async () => {},
};

describe("v2 palette dialog routing", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens the janitor dialog for scans and deletes, headless otherwise", () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, outcome: { kind: "immediate", value: {} } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const ui = renderHook(() => useExtensionUi(callbacks));
    const onOpenJanitor = vi.fn(ui.result.current.openJanitorLibrary);
    const { result } = renderHook(() =>
      useV2PaletteBridge([], null, emptyV2UiState(), { onOpenJanitor }),
    );

    act(() => {
      result.current.runV2Command("folder-janitor-v2", "folder-janitor-v2.scan-library");
      result.current.runV2Command("folder-janitor-v2", "folder-janitor-v2.delete-folders");
    });
    expect(onOpenJanitor).toHaveBeenCalledTimes(2);
    expect(ui.result.current.folderJanitorOpen).toBe(true);
    expect(ui.result.current.folderJanitorTarget).toBe("library");
    expect(fetchMock).not.toHaveBeenCalled();

    result.current.runV2Command("folder-janitor-v2", "folder-janitor-v2.remove-files");
    expect(onOpenJanitor).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("opens the gather dialog for gather commands", () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, outcome: { kind: "immediate", value: {} } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const ui = renderHook(() => useExtensionUi(callbacks));
    expect(ui.result.current.gatherOpen).toBe(false);
    const onOpenGather = vi.fn(ui.result.current.openGatherDialog);
    const { result } = renderHook(() =>
      useV2PaletteBridge([], null, emptyV2UiState(), { onOpenGather }),
    );

    act(() => {
      result.current.runV2Command("library-gatherer-v2", "library-gatherer-v2.preview-gather");
      result.current.runV2Command("library-gatherer-v2", "library-gatherer-v2.gather");
    });
    expect(onOpenGather).toHaveBeenCalledTimes(2);
    expect(ui.result.current.gatherOpen).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("opens the Drop Rules preview over the selection", () => {    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, outcome: { kind: "immediate", value: {} } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const onOpenDropRulesPreview = vi.fn();
    const { result } = renderHook(() =>
      useV2PaletteBridge(["a", "b"], null, emptyV2UiState(), {
        onOpenDropRulesPreview,
      }),
    );

    act(() => {
      result.current.runV2Command("drop-rules-v2", "drop-rules-v2.preview");
    });
    expect(onOpenDropRulesPreview).toHaveBeenCalledWith(["a", "b"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("hands make pack commands to the dialog instead of running headless", () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, outcome: { kind: "immediate", value: {} } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() =>
      useV2PaletteBridge(["a", "b"], null, emptyV2UiState()),
    );
    const seen: Array<{ source: string; fileIds: string[] }> = [];
    const unsubscribe = subscribeMakePack((request) => seen.push(request));

    act(() => {
      result.current.runV2Command("make-pack-v2", "make-pack-v2.from-shelf");
      result.current.runV2Command("make-pack-v2", "make-pack-v2.from-recent");
    });
    unsubscribe();

    expect(seen).toEqual([
      { source: "shelf", fileIds: ["a", "b"] },
      { source: "recent", fileIds: ["a", "b"] },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stays headless without openers", () => {    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, outcome: { kind: "immediate", value: {} } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() =>
      useV2PaletteBridge([], null, emptyV2UiState()),
    );

    result.current.runV2Command("folder-janitor-v2", "folder-janitor-v2.scan-library");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
