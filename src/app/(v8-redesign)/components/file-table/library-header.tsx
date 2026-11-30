"use client";

// app-v3 adapter for the library header bar: one line carrying the scope
// title and its real count, the scoped search, the folder-browse toggle and
// the Comfortable/Compact density switch. Every control is the dotlight kit's
// own — Text, TextField, IconButton, SegmentedControl — so the bar has the
// same inset edges, dot grid and focus glow as the prototype.

import type { ReactNode, Ref } from "react";

import {
  Icon,
  IconButton,
  SegmentedControl,
  Text,
} from "@/components/dotlight";

import { V3SearchField } from "../search-field";

import "./library-header.css";

export type LibraryDensity = "dense" | "comfortable";

const DENSITY_OPTIONS = [
  { value: "comfortable" as const, label: "Comfortable" },
  { value: "dense" as const, label: "Compact" },
];

export function V3LibraryHeader({
  title,
  count,
  query,
  onSearchCommit,
  searchInputRef,
  browse,
  density,
  onDensity,
  actions,
}: {
  title: string;
  /** Null when the scope's population is unknown (a failed first load). */
  count: number | null;
  query: string;
  onSearchCommit: (value: string) => void;
  searchInputRef?: Ref<HTMLInputElement>;
  browse?: { on: boolean; onToggle: () => void };
  density: LibraryDensity;
  onDensity: (density: LibraryDensity) => void;
  /** Extra scope actions (saved-search) that the prototype has no slot for. */
  actions?: ReactNode;
}) {
  return (
    <header className="v8lh">
      <div className="v8lh-title">
        <Text
          as="h2"
          size="lg"
          weight="semibold"
          tone="primary"
          truncate
          className="v8lh-title-text"
        >
          {title}
        </Text>
        {count === null ? null : (
          <Text size="sm" tone="muted" mono numeric className="v8lh-count">
            {count}
          </Text>
        )}
      </div>

      <div className="v8lh-tools">
        <V3SearchField
          value={query}
          onCommit={onSearchCommit}
          inputRef={searchInputRef}
        />

        {browse ? (
          <IconButton
            className="v8lh-browse"
            variant="ghost"
            size="sm"
            aria-pressed={browse.on}
            data-on={browse.on ? "true" : undefined}
            aria-label={browse.on ? "Show all files" : "Browse folders"}
            icon={<Icon name="folder" size={14} />}
            onClick={browse.onToggle}
          />
        ) : null}

        <SegmentedControl
          className="v8lh-density"
          size="sm"
          aria-label="Row density"
          options={DENSITY_OPTIONS}
          value={density}
          onChange={onDensity}
        />

        {actions}
      </div>
    </header>
  );
}
