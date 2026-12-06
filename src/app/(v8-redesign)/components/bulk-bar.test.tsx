// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { V3SelectionBulkBar } from "./bulk-bar";

// Area: app-v3 adapter wiring. The bulk pill maps the selection's verbs to
// the real handlers, asks for removal inline (V8), and takes its removal
// target from Settings → General's default.

const BASE = {
  count: 3,
  tags: [{ id: "t1", name: "rain", color: "#5ad1e6" }],
  soundShelfEnabled: true,
  removeDefault: "library" as "library" | "disk",
  asking: false,
  onSaveAll: () => {},
  onAddToQueue: () => {},
  onAddToShelf: () => {},
  onTag: () => {},
  onAskRemove: () => {},
  onConfirmRemove: () => {},
  onCancelRemove: () => {},
  onClear: () => {},
};

describe("V3SelectionBulkBar", () => {
  it("asks inline before removing, with the default target in the verb", () => {
    const onAskRemove = vi.fn();
    const onConfirmRemove = vi.fn();
    const onCancelRemove = vi.fn();
    const { rerender } = render(
      <V3SelectionBulkBar
        {...BASE}
        onAskRemove={onAskRemove}
        onConfirmRemove={onConfirmRemove}
        onCancelRemove={onCancelRemove}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onAskRemove).toHaveBeenCalledTimes(1);

    rerender(
      <V3SelectionBulkBar
        {...BASE}
        asking
        onConfirmRemove={onConfirmRemove}
        onCancelRemove={onCancelRemove}
      />,
    );
    expect(screen.getByText("Remove 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove 3" }));
    expect(onConfirmRemove).toHaveBeenCalledTimes(1);

    rerender(
      <V3SelectionBulkBar
        {...BASE}
        asking
        removeDefault="disk"
        onConfirmRemove={onConfirmRemove}
        onCancelRemove={onCancelRemove}
      />,
    );
    expect(screen.getByText("Delete 3 from disk")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancelRemove).toHaveBeenCalledTimes(1);
  });

  it("hides the shelf action when the extension is off", () => {
    render(<V3SelectionBulkBar {...BASE} soundShelfEnabled={false} />);
    expect(screen.queryByRole("button", { name: "Add to Shelf" })).toBeNull();
  });

  it("opens the tag menu and applies a tag", () => {
    const onTag = vi.fn();
    render(<V3SelectionBulkBar {...BASE} onTag={onTag} />);
    fireEvent.click(screen.getByRole("button", { name: "Tag" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /rain/ }));
    expect(onTag).toHaveBeenCalledWith("t1");
  });

  it("opens the tag picker as the transport's own layer", () => {
    render(<V3SelectionBulkBar {...BASE} />);
    fireEvent.click(screen.getByRole("button", { name: "Tag" }));

    const layer = screen.getByRole("menu", { name: "Tag 3 sounds" });
    expect(within(layer).getByRole("menuitem", { name: "#rain" })).toBeTruthy();
  });

  it("clears the selection from the pill", () => {
    const onClear = vi.fn();
    render(<V3SelectionBulkBar {...BASE} onClear={onClear} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
