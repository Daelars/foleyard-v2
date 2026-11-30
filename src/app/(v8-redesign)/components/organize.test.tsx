// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { V3OrganizeView } from "./organize";

// Area: Organize (V8 restyle). One list, two kinds; merge, colour and delete
// act on the real tag/collection callbacks, and destructive verbs ask with the
// inline confirm before they fire.

const TAGS = [
  { id: "t1", name: "storm", color: "#7ab8ff", fileCount: 3, aliases: ["tempest"] },
  { id: "t2", name: "thunder", color: "#e8c468", fileCount: 1, aliases: [] },
];

const COLLECTIONS = [
  { id: "c1", name: "Jungle", color: "#9adc6e", fileCount: 4, isSmart: false },
  {
    id: "c2",
    name: "Rain",
    color: null,
    fileCount: 0,
    isSmart: true,
    filter: JSON.stringify({ q: "rain" }),
  },
];

function setup(overrides: Partial<Parameters<typeof V3OrganizeView>[0]> = {}) {
  const props = {
    tags: TAGS,
    collections: COLLECTIONS,
    onOpenCollection: vi.fn(),
    onCreateCollection: vi.fn(async () => "new"),
    onRenameCollection: vi.fn(async () => {}),
    onUpdateCollectionFilter: vi.fn(),
    onConvertToRegularCollection: vi.fn(),
    onDeleteCollection: vi.fn(),
    onUpdateCollectionColor: vi.fn(),
    onCreateTag: vi.fn(async () => "new"),
    onRenameTag: vi.fn(async () => {}),
    onMergeTag: vi.fn(),
    onDeleteTag: vi.fn(),
    onUpdateTagColor: vi.fn(),
    ...overrides,
  };
  render(<V3OrganizeView {...props} />);
  return props;
}

describe("organize tags", () => {
  it("shows a retired name and asks before deleting", () => {
    const props = setup();

    expect(screen.getByText("#storm")).toBeTruthy();
    expect(screen.getByText("also #tempest")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete storm" }));
    expect(props.onDeleteTag).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete from 3" }));
    expect(props.onDeleteTag).toHaveBeenCalledWith("t1");
  });

  it("merges into the chosen tag after the check", () => {
    const props = setup();

    fireEvent.click(screen.getByRole("button", { name: "Merge storm" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Merge storm into" }), {
      target: { value: "t2" },
    });
    expect(props.onMergeTag).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm merge" }));
    expect(props.onMergeTag).toHaveBeenCalledWith("t1", "t2");
  });

  it("recolours and renames from the row", () => {
    const props = setup();

    fireEvent.click(screen.getByRole("button", { name: "Colour of storm" }));
    fireEvent.click(screen.getByRole("radio", { name: "#f0503c" }));
    expect(props.onUpdateTagColor).toHaveBeenCalledWith("t1", "#f0503c");

    fireEvent.click(screen.getByRole("button", { name: "Rename storm" }));
    const input = screen.getByLabelText("Tag name");
    fireEvent.change(input, { target: { value: "Gale" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onRenameTag).toHaveBeenCalledWith("t1", "Gale");
  });

  it("creates a tag from the New row and filters the list", () => {
    const props = setup();

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    const input = screen.getByLabelText("Tag name");
    fireEvent.change(input, { target: { value: "Hiss" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onCreateTag).toHaveBeenCalledWith("Hiss");

    fireEvent.change(screen.getByLabelText("Filter tags"), {
      target: { value: "thun" },
    });
    expect(screen.queryByText("#storm")).toBeNull();
    expect(screen.getByText("#thunder")).toBeTruthy();
  });
});

describe("organize collections", () => {
  it("opens a collection and edits a smart filter", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("tab", { name: /Collections/ }));

    fireEvent.click(screen.getByRole("button", { name: "Jungle" }));
    expect(props.onOpenCollection).toHaveBeenCalledWith("c1");

    expect(screen.getByText("name contains “rain”")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit filter for Rain" }));
    const input = screen.getByLabelText("Name contains");
    fireEvent.change(input, { target: { value: "drizzle" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onUpdateCollectionFilter).toHaveBeenCalledWith(
      "c2",
      JSON.stringify({ q: "drizzle" }),
    );
  });

  it("converts a smart collection only after the check", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("tab", { name: /Collections/ }));

    fireEvent.click(
      screen.getByRole("button", { name: "Convert Rain to a regular collection" }),
    );
    expect(props.onConvertToRegularCollection).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm make regular" }));
    expect(props.onConvertToRegularCollection).toHaveBeenCalledWith("c2");
  });

  it("deletes a collection after the check", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("tab", { name: /Collections/ }));

    fireEvent.click(screen.getByRole("button", { name: "Delete Jungle" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.onDeleteCollection).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete Jungle" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    expect(props.onDeleteCollection).toHaveBeenCalledWith("c1");
  });
});

describe("organize entry", () => {
  it("opens the list the caller names", () => {
    setup({ tab: "collections" });

    // The sidebar's Collections manage button lands on Collections, not Tags.
    expect(
      screen.getByRole("tab", { name: /Collections/ }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: "Jungle" })).toBeTruthy();
    expect(screen.queryByText("#storm")).toBeNull();
  });

  it("follows a later request while open", () => {
    const props = {
      tags: TAGS,
      collections: COLLECTIONS,
      onOpenCollection: vi.fn(),
      onCreateCollection: vi.fn(async () => "new"),
      onRenameCollection: vi.fn(async () => {}),
      onUpdateCollectionFilter: vi.fn(),
      onConvertToRegularCollection: vi.fn(),
      onDeleteCollection: vi.fn(),
      onUpdateCollectionColor: vi.fn(),
      onCreateTag: vi.fn(async () => "new"),
      onRenameTag: vi.fn(async () => {}),
      onMergeTag: vi.fn(),
      onDeleteTag: vi.fn(),
      onUpdateTagColor: vi.fn(),
    };
    const { rerender } = render(<V3OrganizeView {...props} tab="tags" />);
    expect(screen.getByText("#storm")).toBeTruthy();

    rerender(<V3OrganizeView {...props} tab="collections" />);
    expect(
      screen.getByRole("tab", { name: /Collections/ }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("reports a tab switch to a controlled caller", () => {
    const onTabChange = vi.fn();
    setup({ tab: "tags", onTabChange });

    fireEvent.click(screen.getByRole("tab", { name: /Collections/ }));
    expect(onTabChange).toHaveBeenCalledWith("collections");
  });
});
