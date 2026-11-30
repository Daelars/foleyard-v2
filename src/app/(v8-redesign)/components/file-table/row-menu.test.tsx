// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FileTableFileRecord } from "@/components/FileTable/types";

import { V3RowMenuItems } from "./row-menu";

// Area: V8 piece 4 menus. The file menu keeps every real verb, drops the
// section eyebrow, and confirms removal inline on the same line.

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

const BASE = {
  file: file(),
  handleCopyPath: async () => {},
  onToggleFavorite: async () => {},
  makePackEnabled: false,
  soundShelfEnabled: false,
  inShelf: false,
  onToggleShelf: () => {},
};

describe("V3RowMenuItems", () => {
  it("copies the stored filename verbatim from Copy name", () => {
    const handleCopyName = vi.fn(async () => {});
    render(<V3RowMenuItems {...BASE} handleCopyName={handleCopyName} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy name" }));
    expect(handleCopyName).toHaveBeenCalledWith(BASE.file);
  });

  it("confirms removal inline before calling onRemoveFile", () => {
    const onRemoveFile = vi.fn(async () => {});
    const onClose = vi.fn();
    render(
      <V3RowMenuItems
        {...BASE}
        onRemoveFile={onRemoveFile}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from library" }));
    expect(screen.getByText("Remove from library", { selector: "span" })).toBeTruthy();
    expect(onRemoveFile).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm remove from library" }),
    );
    expect(onRemoveFile).toHaveBeenCalledWith(BASE.file);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("cancels the inline confirm without removing", () => {
    const onRemoveFile = vi.fn(async () => {});
    render(<V3RowMenuItems {...BASE} onRemoveFile={onRemoveFile} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from library" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onRemoveFile).not.toHaveBeenCalled();
    expect(
      screen.getByRole("menuitem", { name: "Remove from library" }),
    ).toBeTruthy();
  });

  it("lists the real tags without a section eyebrow", () => {
    const onToggleFileTag = vi.fn();
    render(
      <V3RowMenuItems
        {...BASE}
        file={file({ tags: [{ id: "t1", name: "rain", origin: "manual" }] })}
        allTags={[{ id: "t1", name: "rain" }]}
        onToggleFileTag={onToggleFileTag}
      />,
    );
    expect(screen.queryByText("Tags")).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /rain/ }));
    expect(onToggleFileTag).toHaveBeenCalledWith("a", "t1");
  });

  it("offers Show in Explorer only on the desktop bridge", () => {
    const onRevealInExplorer = vi.fn();
    const { rerender } = render(<V3RowMenuItems {...BASE} />);
    expect(screen.queryByRole("menuitem", { name: "Show in Explorer" })).toBeNull();
    rerender(
      <V3RowMenuItems {...BASE} onRevealInExplorer={onRevealInExplorer} />,
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Show in Explorer" }));
    expect(onRevealInExplorer).toHaveBeenCalledWith(BASE.file);
  });
});
