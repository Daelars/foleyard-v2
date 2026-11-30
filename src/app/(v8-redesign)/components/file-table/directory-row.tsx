"use client";

// app-v3 adapter for FileTableDirectoryRow: same navigation contract and
// folder-janitor menu action, V9.1 folder row — a 24px folder lead, the 13px
// label over a dim mono location line, and the trailing chevron. The empty
// clip/tags/format cells keep the grid aligned with the file rows beside it.
import { memo } from "react";
import { ChevronRight, Folder, Scan } from "lucide-react";

import { cn } from "@/lib/utils";
import { getDirectorySubtitle } from "@/lib/directory-navigation";
import type { FileTableDirectory } from "@/components/FileTable/types";

import { V8MenuItem } from "../menu";
import { tableGridClass } from "./table-grid";

export const V3DirectoryRow = memo(function V3DirectoryRow({
  dir,
  start,
  onNavigate,
  desktop = false,
  compact = false,
  onContextMenu,
  virtualIndex,
  isActive,
  onRowFocus,
  ariaRowIndex,
}: {
  dir: FileTableDirectory;
  start: number;
  onNavigate: (dir: FileTableDirectory) => void;
  desktop?: boolean;
  compact?: boolean;
  onContextMenu: (event: React.MouseEvent, dir: FileTableDirectory) => void;
  virtualIndex: number;
  /** The roving tabindex row: its name cell is the row's single tab stop. */
  isActive: boolean;
  onRowFocus: (index: number) => void;
  ariaRowIndex: number;
}) {
  return (
    <div
      className={cn("v8t-row v8t-dir", tableGridClass(desktop, compact))}
      style={{ transform: `translateY(${start}px)` }}
      onClick={() => onNavigate(dir)}
      onContextMenu={(event) => onContextMenu(event, dir)}
      role="row"
      aria-rowindex={ariaRowIndex}
      data-row-index={virtualIndex}
    >
      <div role="gridcell" className="v8t-play-cell">
        <span className="v8t-dir-icon" aria-hidden>
          <Folder />
        </span>
      </div>
      <div
        role="gridcell"
        className="v8t-name"
        tabIndex={isActive ? 0 : -1}
        data-row-target="select"
        onFocus={() => onRowFocus(virtualIndex)}
        aria-label={`Open folder ${dir.label}`}
      >
        <span className="v8t-title">{dir.label}</span>
        <span className="v8t-meta">{getDirectorySubtitle(dir)}</span>
      </div>
      <div role="gridcell" className="v8t-clip-cell" aria-hidden />
      {compact ? null : <div role="gridcell" className="hidden md:block" />}
      <div role="gridcell" className="v8t-format-cell" aria-hidden />
      <div role="gridcell" className="v8t-chev-cell">
        <ChevronRight className="v8t-chev" aria-hidden />
      </div>
      {desktop ? <div role="gridcell" /> : null}
    </div>
  );
});

/** Folder-janitor scan action for the directory context menu. */
export function DirectoryScanAction({
  dir,
  onScanFolder,
}: {
  dir: FileTableDirectory;
  onScanFolder?: (folderPath: string) => void;
}) {
  if (!onScanFolder) return null;
  return (
    <V8MenuItem icon={<Scan />} onClick={() => onScanFolder(dir.absolutePath)}>
      Scan folder for issues
    </V8MenuItem>
  );
}
