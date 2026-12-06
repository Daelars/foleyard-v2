// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useLibraryView } from "./use-library-view";

// Area: #227. If the shelf extension goes away while the shelf view is
// current, the view falls back to the Library instead of running the shelf
// load path against a disabled extension.

describe("useLibraryView shelf availability", () => {
  it("leaves the Library untouched when the shelf is available", () => {
    const { result } = renderHook(() => useLibraryView({ shelfAvailable: true }));
    act(() => {
      result.current.showLibrary();
    });
    expect(result.current.currentView).toBe("all");
  });

  it("redirects an open shelf to the Library when it becomes unavailable", () => {
    const { result, rerender } = renderHook(
      ({ shelfAvailable }: { shelfAvailable: boolean }) =>
        useLibraryView({ shelfAvailable }),
      { initialProps: { shelfAvailable: true } },
    );

    act(() => {
      result.current.showShelf();
    });
    expect(result.current.currentView).toBe("shelf");

    rerender({ shelfAvailable: false });
    expect(result.current.currentView).toBe("all");
  });

  it("keeps a non-shelf view when the shelf is unavailable", () => {
    const { result } = renderHook(() => useLibraryView({ shelfAvailable: false }));
    act(() => {
      result.current.showFavorites();
    });
    expect(result.current.currentView).toBe("favorites");
  });
});

describe("useLibraryView browse folders", () => {
  const dir = {
    key: '["/lib","drums"]',
    label: "drums",
    libraryRoot: "/lib",
    directory: "drums",
    absolutePath: "/lib/drums",
    isRoot: false,
    showRoot: true,
  };

  it("flips the All files folder mode without leaving the view", () => {
    const { result } = renderHook(() => useLibraryView());
    expect(result.current.browseFolders).toBe(false);
    act(() => {
      result.current.toggleBrowseFolders();
    });
    expect(result.current.browseFolders).toBe(true);
    expect(result.current.currentView).toBe("all");
  });

  it("returns to the flat list when folder mode closes inside a folder", () => {
    const { result } = renderHook(() => useLibraryView());
    act(() => {
      result.current.toggleBrowseFolders();
      result.current.navigateDirectory(dir);
    });
    expect(result.current.currentView).toBe("directory");
    expect(result.current.selectedDirectory).toEqual(dir);
    act(() => {
      result.current.toggleBrowseFolders();
    });
    expect(result.current.browseFolders).toBe(false);
    expect(result.current.currentView).toBe("all");
    expect(result.current.selectedDirectory).toBeNull();
  });
});
