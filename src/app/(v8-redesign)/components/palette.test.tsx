// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { V3CommandPalette } from "./palette";
import type { PaletteEntry } from "@/components/CommandPalette/command-palette";

// Area: V8 command palette. Plain rows (no section headings) with the
// bound key on the right; the same entries, cursor and selection.

const entries: PaletteEntry[] = [
  { id: "transport:toggle-play", label: "Pause", section: "transport", hint: "transport", shortcut: "Space" },
  { id: "sound:1", label: "kick.wav", section: "sound", hint: "WAV · 0:02" },
  { id: "view:settings", label: "Open settings", section: "view", hint: "view", shortcut: "," },
];

beforeAll(() => {
  // jsdom has no layout engine; the palette scrolls the active row.
  Element.prototype.scrollIntoView = vi.fn();
});

describe("V8 command palette", () => {
  it("renders rows with the bound key, not section headings", () => {
    render(
      <V3CommandPalette
        open
        query=""
        entries={entries}
        activeIndex={0}
        inputRef={createRef<HTMLInputElement>()}
        onQueryChange={() => {}}
        onHoverEntry={() => {}}
        onSelectEntry={() => {}}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("Pause")).toBeTruthy();
    expect(screen.getByText("Space")).toBeTruthy();
    expect(screen.getByText("Ctrl+,")).toBeTruthy();
    expect(screen.getByText("WAV · 0:02")).toBeTruthy();
    expect(screen.queryByText("transport")).toBeNull();
    expect(screen.queryByText("sound")).toBeNull();
  });

  it("selects the entry on click", () => {
    const onSelect = vi.fn();
    render(
      <V3CommandPalette
        open
        query=""
        entries={entries}
        activeIndex={0}
        inputRef={createRef<HTMLInputElement>()}
        onQueryChange={() => {}}
        onHoverEntry={() => {}}
        onSelectEntry={onSelect}
        onClose={() => {}}
      />,
    );

    const row = screen.getByText("kick.wav").closest("button");
    expect(row).not.toBeNull();
    fireEvent.click(row as HTMLButtonElement);
    expect(onSelect).toHaveBeenCalledWith(entries[1]);
  });
});
