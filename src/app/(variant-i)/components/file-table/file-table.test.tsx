// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FileTableDirectory, FileTableFileRecord } from "@/components/FileTable/types";

import { V3FileTable } from "./file-table";

// Area: V8 piece 4. The table keeps its virtualized contract; these cover the
// converted surface: the All files folder toggle, sortable head, picked-row
// edge, dimmed removed rows, folder rows and the empty state.

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 60,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 60,
        size: 60,
        key: index,
      })),
    scrollToIndex: () => {},
  }),
}));

vi.mock("@/components/FileTable/row-waveform", () => ({
  RowWaveform: () => null,
}));

function file(overrides: Partial<FileTableFileRecord> = {}): FileTableFileRecord {
  return {
    id: "a",
    filename: "a.wav",
    path: "/lib/a.wav",
    directory: null,
    format: "wav",
    duration: 3,
    fileSize: 100,
    isFavorite: false,
    tags: [],
    ...overrides,
  };
}

const DIR: FileTableDirectory = {
  key: '["/lib","drums"]',
  label: "drums",
  libraryRoot: "/lib",
  directory: "drums",
  absolutePath: "/lib/drums",
  isRoot: false,
  showRoot: false,
};

function renderTable(
  overrides: Partial<React.ComponentProps<typeof V3FileTable>> = {},
) {
  return render(
    <V3FileTable
      files={[file(), file({ id: "b", filename: "b.wav" })]}
      directories={[]}
      currentDirectory={null}
      selectedFileId="a"
      onSelect={() => {}}
      onToggleFavorite={async () => {}}
      searchQuery=""
      isLoading={false}
      sortKey="filename"
      sortDir={1}
      onFlipSort={() => {}}
      onNavigate={() => {}}
      {...overrides}
    />,
  );
}

describe("V3FileTable V8 surfaces", () => {
  it("toggles folder browsing from the table head", () => {
    const onToggle = vi.fn();
    const { rerender } = renderTable({
      browse: { on: false, onToggle },
    });
    const toggle = screen.getByRole("button", { name: "Browse folders" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <V3FileTable
        files={[file()]}
        directories={[]}
        currentDirectory={null}
        selectedFileId="a"
        onSelect={() => {}}
        onToggleFavorite={async () => {}}
        searchQuery=""
        isLoading={false}
        sortKey="filename"
        sortDir={1}
        onFlipSort={() => {}}
        onNavigate={() => {}}
        browse={{ on: true, onToggle }}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Show all files" }).getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
  });
  it("hides the folder toggle outside the All files view", () => {
    renderTable();
    expect(screen.queryByRole("button", { name: "Browse folders" })).toBeNull();
  });

  it("flips sort from the column head", () => {
    const onFlipSort = vi.fn();
    renderTable({ onFlipSort });
    fireEvent.click(screen.getByRole("button", { name: "Sort by name" }));
    expect(onFlipSort).toHaveBeenCalledWith("filename");
    fireEvent.click(screen.getByRole("button", { name: "Sort by length" }));
    expect(onFlipSort).toHaveBeenCalledWith("duration");
  });

  it("marks the selected row and the picked rows differently", () => {
    const { container } = renderTable({ selectedIds: ["a", "b"] });
    const rows = container.querySelectorAll("[data-file-id]");
    expect(rows[0].getAttribute("data-selected")).toBe("true");
    expect(rows[0].getAttribute("data-picked")).toBeNull();
    expect(rows[1].getAttribute("data-picked")).toBe("true");
  });

  it("dims a file removed at the last scan and marks it", () => {
    const { container } = renderTable({
      files: [file({ removedAt: "2026-11-01T00:00:00.000Z" })],
    });
    const row = container.querySelector('[data-file-id="a"]');
    expect(row?.getAttribute("data-missing")).toBe("true");
    expect(screen.getByText("Missing")).toBeTruthy();
  });

  it("opens a folder row and shows its location line", () => {
    const onNavigate = vi.fn();
    renderTable({ directories: [DIR], onNavigate });
    expect(screen.getByText("drums")).toBeTruthy();
    expect(screen.getByText("Folder")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open folder drums" }));
    expect(onNavigate).toHaveBeenCalledWith(DIR);
  });

  it("offers to clear the search from the empty state", () => {
    const onClearSearch = vi.fn();
    renderTable({
      files: [],
      searchQuery: "kick",
      onClearSearch,
    });
    expect(screen.getByText("Nothing matches that search.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onClearSearch).toHaveBeenCalledTimes(1);
  });
});
