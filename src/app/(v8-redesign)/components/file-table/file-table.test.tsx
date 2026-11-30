// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FileTableDirectory, FileTableFileRecord } from "@/components/FileTable/types";

import { formatLength, relativeAge } from "./label";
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

vi.mock("./row-dot-chart", () => ({
  RowDotChart: () => null,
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
    expect(screen.getByText("1")).toBeTruthy();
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
    fireEvent.click(screen.getByRole("gridcell", { name: "Open folder drums" }));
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

  it("heads the name, waveform, tags, format and length columns", () => {
    const { container } = renderTable({ selectedFileId: null });
    const head = container.querySelector(".v8t-head");
    expect(head?.textContent).toContain("Tags");
    expect(head?.textContent).toContain("Format");
    expect(head?.textContent).toContain("Length");
    expect(head?.textContent).toContain("Waveform");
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

  it("stacks the extension under a tabular length", () => {
    renderTable({
      files: [file({ filename: "loop.flac", format: "flac", duration: 120 })],
    });
    expect(screen.getByText("flac", { selector: ".v8t-format" })).toBeTruthy();
    expect(screen.getByText("2:00", { selector: ".v8t-duration-value" })).toBeTruthy();
  });

  it("cleans the displayed name and keeps the raw filename reachable", () => {
    const { container } = renderTable({
      files: [
        file({
          filename:
            "001_Designed Kick_Cinematic_Reverse Reverb_Rhythmic_Tension_Loop_120 bpm-01 (SFX).wav",
          directory: "SFX\\Percussion Loops (SFX)",
        }),
      ],
    });
    const row = container.querySelector('[data-file-id="a"]');
    expect(row?.getAttribute("title")).toContain("(SFX).wav");
    expect(container.querySelector(".v8t-index")?.textContent).toBe("001");
    expect(container.querySelector(".v8t-title-head")?.textContent).toBe(
      "Designed Kick Cinematic Reverse Reverb Rhythmic Tension Loop 120",
    );
    expect(container.querySelector(".v8t-title-tail")?.textContent).toBe("bpm-01");
    expect(row?.textContent).not.toContain("(SFX)");
    expect(container.querySelector(".v8t-format")?.textContent).toBe("wav");
    expect(container.querySelector(".v8t-where")?.textContent).toBe(
      "Percussion Loops",
    );
  });

  it("adds one folder level when two rows share a cleaned name", () => {
    const filename =
      "001_Designed Kick_Cinematic_Reverse Reverb_Rhythmic_Tension_Loop_120 bpm-01 (SFX).wav";
    const { container } = renderTable({
      files: [
        file({ id: "a", filename, directory: "SFX\\Percussion Loops (SFX)" }),
        file({
          id: "b",
          filename,
          directory:
            "SFX\\Cinematic (SFX)\\01-Cinematic percussion - Loops (SFX)",
        }),
      ],
    });
    expect(
      container.querySelector('[data-file-id="a"] .v8t-where')?.textContent,
    ).toBe("Percussion Loops");
    expect(
      container.querySelector('[data-file-id="b"] .v8t-where')?.textContent,
    ).toBe("Cinematic/01-Cinematic percussion - Loops");
  });

  it("hides the folder line for rows in the folder being browsed", () => {
    const browsed = {
      ...DIR,
      label: "Percussion Loops",
      directory: "SFX\\Percussion Loops (SFX)",
    };
    const { container } = renderTable({
      currentDirectory: browsed,
      files: [
        file({
          filename: "kick (SFX).wav",
          directory: "SFX\\Percussion Loops (SFX)",
        }),
      ],
    });
    expect(container.querySelector(".v8t-where")).toBeNull();
  });

  it("prefers a specific tag over the sfx collection tag", () => {
    renderTable({
      selectedFileId: null,
      files: [
        file({
          tags: [
            { id: "t1", name: "sfx" },
            { id: "t2", name: "kick", origin: "manual" },
          ],
        }),
      ],
    });
    expect(screen.getByText("kick")).toBeTruthy();
    expect(screen.queryByText("sfx")).toBeNull();
  });

  it("leaves age out of the row and shows only the cleaned folder", () => {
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
    expect(row?.textContent).toContain("ambience");
    expect(row?.textContent).not.toContain("Library/ambience");
    expect(row?.textContent).not.toMatch(/ago|just now|yesterday/);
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
    expect(formatLength(120)).toBe("2:00");
    expect(formatLength(132.1)).toBe("2:12");
    expect(formatLength(12.08)).toBe("0:12");
    expect(formatLength(8)).toBe("8.0s");
    expect(formatLength(0.648)).toBe("0.6s");
    expect(formatLength(null)).toBe("–");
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

describe("V3FileTable grid semantics", () => {
  it("exposes the list as a labelled grid of rows and cells", () => {
    const { container } = renderTable({
      directories: [DIR],
      selectedFileId: null,
      header: {
        title: "All files",
        count: 2,
        query: "",
        onSearchCommit: () => {},
        density: "comfortable",
        onDensity: () => {},
      },
    });
    const grid = screen.getByRole("grid", { name: "All files" });
    expect(grid.getAttribute("aria-rowcount")).toBe("4");
    expect(grid.getAttribute("aria-colcount")).toBe("6");

    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(rows[0].getAttribute("aria-rowindex")).toBe("1");
    expect(rows[1].getAttribute("aria-rowindex")).toBe("2");
    // Two file rows expose six cells; the folder row exposes four (its empty
    // clip and format cells are decorative and hidden from the tree).
    expect(screen.getAllByRole("gridcell").length).toBe(16);
    expect(container.querySelectorAll('[role="columnheader"]')).toHaveLength(6);
  });

  it("reports the sort direction on the column head", () => {
    renderTable({ sortKey: "filename", sortDir: -1 });
    const nameHead = screen.getByRole("columnheader", { name: "Name" });
    expect(nameHead.getAttribute("aria-sort")).toBe("descending");
    const lengthHead = screen.getByRole("columnheader", { name: "Length" });
    expect(lengthHead.getAttribute("aria-sort")).toBe("none");
    expect(screen.getByRole("button", { name: "Sort by name" })).toBeTruthy();
  });

  it("makes only the active row's cells the roving tab stops", () => {
    const { container } = renderTable({ selectedFileId: "a" });
    const rowA = container.querySelector('[data-file-id="a"]');
    const rowB = container.querySelector('[data-file-id="b"]');
    const selectA = rowA?.querySelector('[data-row-target="select"]');
    const playA = rowA?.querySelector('[data-row-target="play"]');
    expect(selectA?.getAttribute("tabindex")).toBe("0");
    expect(playA?.getAttribute("tabindex")).toBe("0");
    expect(rowB?.querySelector('[data-row-target="select"]')?.getAttribute("tabindex")).toBe("-1");
    expect(rowB?.querySelector('[data-row-target="play"]')?.getAttribute("tabindex")).toBe("-1");
  });

  it("moves the roving tab stop and the selection with the arrow keys", () => {
    const onSelect = vi.fn();
    const { container } = renderTable({ selectedFileId: "a", onSelect });
    const selectA = container.querySelector(
      '[data-file-id="a"] [data-row-target="select"]',
    ) as HTMLElement;

    fireEvent.keyDown(selectA, { key: "ArrowDown" });

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "b" }),
      1,
    );
    const selectB = container.querySelector(
      '[data-file-id="b"] [data-row-target="select"]',
    ) as HTMLElement;
    expect(selectB.getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(selectB, { key: "ArrowUp" });
    expect(onSelect).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "a" }),
      0,
    );
  });

  it("leaves the empty state outside the grid role", () => {
    renderTable({ files: [], searchQuery: "kick" });
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.getByText("Nothing matches that search.")).toBeTruthy();
  });
});
