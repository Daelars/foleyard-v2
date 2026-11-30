"use client";

// app-v3 adapter for CommandPalette, drawn in V8 (flows.css): one search
// row, then plain command rows with the bound key on the right. The same
// entries, cursor, hover and selection behavior as before.
import { useEffect, useRef, type RefObject } from "react";
import { Search } from "lucide-react";

import type { PaletteEntry } from "@/components/CommandPalette/command-palette";

import "./palette.css";

/** Section names are navigation metadata, not row detail (V8 shows none). */
const SECTION_HINTS = new Set(["view", "transport", "file", "tool", "sound"]);

/** Settings is bound to Ctrl+, — the row shows the chord, not the bare key. */
function shortcutLabel(entry: PaletteEntry): string | undefined {
  if (!entry.shortcut) return undefined;
  return entry.id === "view:settings" ? `Ctrl+${entry.shortcut}` : entry.shortcut;
}

export function V3CommandPalette({
  open,
  query,
  entries,
  activeIndex,
  inputRef,
  onQueryChange,
  onHoverEntry,
  onSelectEntry,
  onClose,
}: {
  open: boolean;
  query: string;
  entries: PaletteEntry[];
  activeIndex: number;
  inputRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (query: string) => void;
  onHoverEntry: (index: number) => void;
  onSelectEntry: (entry: PaletteEntry) => void;
  onClose: () => void;
}) {
  const entryRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      entryRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/55 p-4 pt-[14vh]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="v8f-pal"
        onClick={(event) => event.stopPropagation()}
      >
        <label className="v8f-pal-search">
          <Search aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Type a command or sound…"
            aria-label="Type a command or sound"
            aria-controls="command-palette-results"
            aria-activedescendant={
              activeIndex >= 0 ? `command-palette-entry-${activeIndex}` : undefined
            }
          />
        </label>
        <div
          id="command-palette-results"
          role="listbox"
          aria-label="Command results"
          className="vi-scroll v8f-pal-list"
        >
          {entries.length === 0 ? (
            <p className="v8f-pal-empty">No matches.</p>
          ) : (
            entries.map((entry, index) => (
              <button
                key={entry.id}
                ref={(node) => {
                  entryRefs.current[index] = node;
                }}
                type="button"
                id={`command-palette-entry-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                data-on={index === activeIndex}
                className="v8f-pal-row"
                onClick={() => onSelectEntry(entry)}
                onMouseEnter={() => onHoverEntry(index)}
              >
                <span>{entry.label}</span>
                {shortcutLabel(entry) ? (
                  <kbd className="v8f-pal-hint">{shortcutLabel(entry)}</kbd>
                ) : entry.hint && !SECTION_HINTS.has(entry.hint) ? (
                  <span className="v8f-pal-hint">{entry.hint}</span>
                ) : null}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
