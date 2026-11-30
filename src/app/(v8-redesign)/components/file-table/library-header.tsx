"use client";

// app-v3 adapter for the V8 library header bar: one line carrying the scope
// title and its real file count, the scoped search, the folder-browse toggle
// and the 44/60 row-density switch. It replaces the old page header (5xl
// scope heading, origin tabs and loose buttons) for library-style views.
//
// Geometry comes from the prototype's `.fy-library-head` (`v3.css`); the
// browse toggle and density well are `.v8-browse-toggle` and `.fy-density`.

import type { ReactNode, Ref } from "react";
import { FolderTree } from "lucide-react";

import { cn } from "@/lib/utils";

import { V3SearchField } from "../search-field";

import "./library-header.css";

export type LibraryDensity = "dense" | "comfortable";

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
        <h2>{title}</h2>
        {count === null ? null : (
          <span className="v8lh-count font-mono">
            {count} {count === 1 ? "file" : "files"}
          </span>
        )}
      </div>

      <div className="v8lh-tools">
        <V3SearchField
          value={query}
          onCommit={onSearchCommit}
          inputRef={searchInputRef}
        />

        {browse ? (
          <button
            type="button"
            className="v8lh-browse"
            aria-pressed={browse.on}
            data-on={browse.on ? "true" : undefined}
            title={browse.on ? "Show all files" : "Browse folders"}
            aria-label={browse.on ? "Show all files" : "Browse folders"}
            onClick={browse.onToggle}
          >
            <FolderTree aria-hidden />
          </button>
        ) : null}

        <div className="v8lh-density" role="group" aria-label="Row density">
          <button
            type="button"
            className={cn("v8lh-density-btn", "font-mono")}
            data-active={density === "dense" ? "true" : "false"}
            aria-pressed={density === "dense"}
            aria-label="Dense rows"
            title="Dense rows · 44px"
            onClick={() => onDensity("dense")}
          >
            44
          </button>
          <button
            type="button"
            className={cn("v8lh-density-btn", "font-mono")}
            data-active={density === "comfortable" ? "true" : "false"}
            aria-pressed={density === "comfortable"}
            aria-label="Comfortable rows"
            title="Comfortable rows · 60px"
            onClick={() => onDensity("comfortable")}
          >
            60
          </button>
        </div>

        {actions}
      </div>
    </header>
  );
}
