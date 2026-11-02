"use client";

// app-v3 adapter for FileTableDirectoryRow: same navigation contract and
// folder-janitor menu action, V8 folder row (40px tile, 15px label over a
// dim mono location line, trailing chevron). The tags spacer folds away with
// the tags column while a file is open, matching the file rows beside it.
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
}: {
  dir: FileTableDirectory;
  start: number;
  onNavigate: (dir: FileTableDirectory) => void;
  desktop?: boolean;
  compact?: boolean;
  onContextMenu: (event: React.MouseEvent, dir: FileTableDirectory) => void;
}) {
  return (
    <div
      className={cn("v8t-row v8t-dir", tableGridClass(desktop, compact))}
      style={{ transform: `translateY(${start}px)` }}
      onClick={() => onNavigate(dir)}
      onContextMenu={(event) => onContextMenu(event, dir)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onNavigate(dir);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open folder ${dir.label}`}
    >
      <span className="v8t-tile" aria-hidden>
        <Folder />
      </span>
      <span className="v8t-name">
        <span className="v8t-title">{dir.label}</span>
        <span className="v8t-meta">{getDirectorySubtitle(dir)}</span>
      </span>
      {compact ? null : <span className="hidden md:block" />}
      <span />
      <span className="v8t-chev-cell">
        <ChevronRight className="v8t-chev" aria-hidden />
      </span>
      {desktop ? <span /> : null}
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
