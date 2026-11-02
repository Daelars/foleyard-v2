// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FileTableFileRecord } from "@/components/FileTable/types";

import { V3RowMenuItems } from "./row-menu";

// Area: file row menu (V8 piece 1). Remove from library asks on the menu's own
// line before it fires; the cross and Escape step back.

const file: FileTableFileRecord = {
  id: "f1",
  filename: "impact.wav",
  path: "/lib/impact.wav",
  directory: "/lib",
  format: "wav",
  duration: 1.2,
  fileSize: 1024,
  isFavorite: false,
  tags: [],
};

function setup() {
  const onRemoveFile = vi.fn(async () => {});
  render(
    <V3RowMenuItems
      file={file}
      handleCopyPath={vi.fn(async () => {})}
      onToggleFavorite={vi.fn(async () => {})}
      makePackEnabled={false}
      soundShelfEnabled={false}
      inShelf={false}
      onToggleShelf={vi.fn()}
      onRemoveFile={onRemoveFile}
    />,
  );
  return { onRemoveFile };
}

describe("file row menu", () => {
  it("asks before removing the file from the library", () => {
    const { onRemoveFile } = setup();

    fireEvent.click(screen.getByRole("menuitem", { name: /Remove from library/ }));
    expect(onRemoveFile).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.getByRole("menuitem", { name: /Remove from library/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: /Remove from library/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm remove from library" }),
    );
    expect(onRemoveFile).toHaveBeenCalledWith(file);
  });
});
