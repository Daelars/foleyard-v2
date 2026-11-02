// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FileTableDirectory, FileTableFileRecord } from "@/components/FileTable/types";

import { formatLength, relativeAge } from "./file-row";
import { V3FileTable } from "./file-table";

// Area: V8 piece 4. The table keeps its virtualized contract; these cover the
// converted surface: the All files folder toggle, sortable head, picked-row
// edge, dimmed removed rows, folder rows and the empty state.

const virtualizerOptions = vi.hoisted(() => ({
  current: null as null | { overscan?: number },
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: (options: { count: number; overscan?: number }) => {
    virtualizerOptions.current = options;
    return {
      getTotalSize: () => options.count * 60,
      getVirtualItems: () =>
        Array.from({ length: options.count }, (_, index) => ({
          index,
          start: index * 60,
          size: 60,
          key: index,
        })),
      scrollToIndex: () => {},
      measure: () => {},
    };
  },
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
  it("shows the library header bar only when the workspace passes one", () => {
    const { rerender, container } = renderTable();
    expect(container.querySelector(".v8lh")).toBeNull();

    rerender(
      <V3FileTable
        files={[file()]}
        directories={[]}
        currentDirectory={null}
        selectedFileId={null}
        onSelect={() => {}}
        onToggleFavorite={async () => {}}
        searchQuery=""
        isLoading={false}
        sortKey="filename"
        sortDir={1}
        onFlipSort={() => {}}
        onNavigate={() => {}}
        header={{
          title: "All files",
          count: 1,
          query: "",
          onSearchCommit: () => {},
          density: "comfortable",
          onDensity: () => {},
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "All files" })).toBeTruthy();
    expect(screen.getByText("1 file")).toBeTruthy();
    expect(screen.getByLabelText("Row density")).toBeTruthy();
  });

  it("shows a failed load with Retry instead of the empty state", () => {
    const onRetry = vi.fn();
    renderTable({
      files: [],
      selectedFileId: null,
      error: "Couldn't load your library",
      onRetry,
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "Couldn't load your library",
    );
    expect(screen.queryByText("Nothing here yet.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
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

  it("gives each row one cell per column head", () => {
    const { container } = renderTable({ directories: [DIR] });
    const head = container.querySelector(".v8t-head");
    const row = container.querySelector('[data-file-id="a"]');
    const dir = container.querySelector(".v8t-dir");
    expect(head).toBeTruthy();
    expect(row?.children.length).toBe(head?.children.length);
    expect(dir?.children.length).toBe(head?.children.length);
  });

  it("heads the tags, format and length columns", () => {
    const { container } = renderTable({ selectedFileId: null });
    const head = container.querySelector(".v8t-head");
    expect(head?.textContent).toContain("Tags");
    expect(head?.textContent).toContain("Format");
    expect(head?.textContent).toContain("Length");
    expect(head?.textContent).not.toContain("Wave");
  });

  it("hides the tags column while a file is open", () => {
    const { container } = renderTable();
    const head = container.querySelector(".v8t-head");
    expect(head?.textContent).not.toContain("Tags");
    expect(container.querySelector(".v8t-tags")).toBeNull();
  });

  it("lists up to two tag chips and counts the rest", () => {
    renderTable({
      selectedFileId: null,
      files: [
        file({
          tags: [
            { id: "t1", name: "door" },
            { id: "t2", name: "creak", origin: "manual" },
            { id: "t3", name: "wood", origin: "semantic_ai", confidence: 0.71 },
          ],
        }),
      ],
    });
    expect(screen.getByText("door")).toBeTruthy();
    expect(screen.getByText("creak")).toBeTruthy();
    expect(screen.queryByText("wood")).toBeNull();
    expect(screen.getByText("+1")).toBeTruthy();
  });

  it("says untagged when a file carries no tags", () => {
    renderTable({ selectedFileId: null });
    expect(screen.getAllByText("untagged")).toHaveLength(2);
  });

  it("shows the format pill and a zero-padded length", () => {
    renderTable({
      files: [file({ format: "flac", duration: 120 })],
    });
    expect(screen.getByText("flac", { selector: ".v8t-format" })).toBeTruthy();
    expect(screen.getByText("02:00")).toBeTruthy();
  });

  it("derives the provenance age from mtimeMs", () => {
    const now = Date.now();
    renderTable({
      files: [
        file({
          directory: "Library/ambience",
          mtimeMs: now - 2 * 60 * 60 * 1000,
        }),
      ],
    });
    const row = document.querySelector('[data-file-id="a"]');
    expect(row?.textContent).toContain("Library/ambience");
    expect(row?.textContent).toContain("2h ago");
  });

  it("leaves the age out of a record with no mtime", () => {
    renderTable({ files: [file({ directory: "drums" })] });
    const row = document.querySelector('[data-file-id="a"]');
    expect(row?.textContent).toContain("drums");
    expect(row?.textContent).not.toMatch(/ago|just now|yesterday/);
  });

  it("formats relative ages and lengths deterministically", () => {
    const now = Date.UTC(2026, 10, 2, 12, 0, 0);
    expect(relativeAge(now - 28 * 60_000, now)).toBe("28m ago");
    expect(relativeAge(now - 2 * 3_600_000, now)).toBe("2h ago");
    expect(relativeAge(now - 30 * 3_600_000, now)).toBe("yesterday");
    expect(relativeAge(now - 10 * 86_400_000, now)).toBe("1w ago");
    expect(relativeAge(now - 40 * 86_400_000, now)).toBe("1mo ago");
    expect(relativeAge(null, now)).toBeNull();
    expect(formatLength(120)).toBe("02:00");
    expect(formatLength(7)).toBe("00:07");
    expect(formatLength(null)).toBe("-");
  });

  it("mounts only the visible rows plus a small overscan buffer", () => {
    renderTable();
    const overscan = virtualizerOptions.current?.overscan;
    expect(overscan).toBeGreaterThan(0);
    expect(overscan).toBeLessThanOrEqual(8);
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
