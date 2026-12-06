"use client";

// app-v3 adapter for FileTableFileRow: same selection/drag/toggle contract,
// drawn with the dotlight kit. The row is the prototype's: a 24px audition
// lead, the cleaned title over a mono folder line, a dotted clip, the tags
// column (which folds away while a file is open), Format and Length columns,
// and the desktop drag handle. A picked row carries a blue edge; a file
// removed at the last scan reads dim and marked.
//
// The title is a display label, not the stored name: extension, library
// marker and a leading track index are lifted out of the ellipsizing text and
// the final digit-bearing token (`bpm-01`) is pinned so truncation never hides
// it. The raw filename stays on the row title, in the dossier, on Copy name
// and in the drag payload.
import { memo } from "react";
import { GripVertical, Heart } from "lucide-react";

import { Badge, Icon, IconButton, Text } from "@/components/dotlight";
import { cn } from "@/lib/utils";

import { highlightMatch } from "@/components/FileTable/highlight-match";
import type {
  FileTableFileRecord,
  SelectModifiers,
} from "@/components/FileTable/types";

import {
  cleanFileLabel,
  folderSegments,
  formatLength,
  rowTagPreview,
} from "./label";
import { RowDotChart } from "./row-dot-chart";
import { tableGridClass } from "./table-grid";

/** A tag's origin is its colour; the name is never the signal. */
function tagColour(origin: string | undefined) {
  if (origin === "semantic_ai") return "violet" as const;
  if (origin === "deterministic") return "teal" as const;
  return "slate" as const;
}

function tagTitle(tag: FileTableFileRecord["tags"][number]): string {
  if (tag.origin === "manual") return "Added by hand";
  if (tag.origin === "deterministic") return "Fired by a filename rule";
  if (tag.origin === "semantic_ai") {
    return tag.confidence == null
      ? "Suggested automatically"
      : `Suggested automatically at ${tag.confidence.toFixed(2)} confidence`;
  }
  return tag.name;
}

export const V3FileRow = memo(function V3FileRow({
  desktop,
  file,
  isDragging,
  isSelected,
  isMultiSelected = false,
  isSelectedFilePlaying,
  onSelect,
  searchQuery,
  showDesktopActions,
  handleDragEnd,
  handleNativeDragStart,
  onContextMenu,
  virtualIndex,
  start,
  compact,
  dense = false,
  isActive,
  onRowFocus,
  ariaRowIndex,
  duplicateLabel = false,
  browsingFolder = false,
}: {
  desktop: boolean;
  file: FileTableFileRecord;
  isDragging: boolean;
  isSelected: boolean;
  isMultiSelected?: boolean;
  isSelectedFilePlaying: boolean;
  onSelect: (
    file: FileTableFileRecord,
    index: number,
    modifiers?: SelectModifiers,
  ) => void;
  searchQuery: string;
  showDesktopActions: boolean;
  handleDragEnd: () => void;
  handleNativeDragStart: (
    event: React.DragEvent<HTMLElement>,
    file: FileTableFileRecord,
    index: number,
  ) => void;
  onContextMenu: (event: React.MouseEvent, file: FileTableFileRecord) => void;
  virtualIndex: number;
  start: number;
  /** A file is open in the dossier: the tags column is folded away. */
  compact: boolean;
  /** Dense rows use the 16px clip. */
  dense?: boolean;
  /** The roving tabindex row: its select cell and play button are the tab stops. */
  isActive: boolean;
  onRowFocus: (index: number) => void;
  ariaRowIndex: number;
  /** Another visible row shows the same cleaned name: add one folder level. */
  duplicateLabel?: boolean;
  /** The row is already inside the folder being browsed: the folder line is noise. */
  browsingFolder?: boolean;
}) {
  const missing = Boolean(file.removedAt);
  const playing = isSelected && isSelectedFilePlaying;
  const label = cleanFileLabel(file.filename, file.directory);
  const folders = folderSegments(file.directory);
  const parent = folders.length > 0 ? folders[folders.length - 1] : null;
  const grandparent =
    duplicateLabel && folders.length > 2 ? folders[folders.length - 2] : null;
  const showFolder = Boolean(parent) && !browsingFolder;
  const extension =
    label.extension || (file.format ?? "").replace(/^\./, "").toLowerCase();
  const tags = rowTagPreview(file.tags);

  return (
    <div
      className={cn("v8t-row group", tableGridClass(desktop, compact))}
      style={{ transform: `translateY(${start}px)` }}
      role="row"
      aria-rowindex={ariaRowIndex}
      aria-selected={isSelected || isMultiSelected}
      data-file-id={file.id}
      data-row-index={virtualIndex}
      data-selected={isSelected ? "true" : undefined}
      data-picked={isMultiSelected && !isSelected ? "true" : undefined}
      data-playing={playing ? "true" : undefined}
      data-missing={missing ? "true" : undefined}
      title={file.filename}
      onClick={(event) =>
        onSelect(file, virtualIndex, {
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
        })
      }
      onContextMenu={(event) => onContextMenu(event, file)}
    >
      <div role="gridcell" className="v8t-play-cell">
        <IconButton
          className="v8t-play"
          variant="ghost"
          size="sm"
          tabIndex={isActive ? 0 : -1}
          data-row-target="play"
          data-playing={playing ? "true" : undefined}
          onFocus={() => onRowFocus(virtualIndex)}
          disabled={missing}
          aria-label={playing ? `Pause ${label.name}` : `Play ${label.name}`}
          icon={
            <Icon
              name={playing ? "pause" : "play"}
              size={11}
              color={playing ? "blue" : undefined}
            />
          }
          onClick={(event) => {
            event.stopPropagation();
            onSelect(file, virtualIndex);
          }}
        />
      </div>
      <div
        role="gridcell"
        className="v8t-name"
        tabIndex={isActive ? 0 : -1}
        data-row-target="select"
        onFocus={() => onRowFocus(virtualIndex)}
        aria-label={label.name}
      >
        <span className="v8t-title">
          {label.index ? <span className="v8t-index">{label.index}</span> : null}
          <Text as="span" size="md" tone="primary" truncate className="v8t-title-head">
            {highlightMatch(label.head, searchQuery)}
          </Text>
          {label.tail ? (
            <Text as="span" size="md" tone="primary" className="v8t-title-tail">
              {highlightMatch(label.tail, searchQuery)}
            </Text>
          ) : null}
        </span>
        {missing || showFolder ? (
          <span className="v8t-meta">
            {missing ? (
              <Text as="span" size="xs" tone="faint">
                Missing
              </Text>
            ) : null}
            {showFolder ? (
              <span className="v8t-where" title={file.directory ?? undefined}>
                {grandparent ? (
                  <>
                    <Text as="span" size="sm" tone="faint" mono>
                      {grandparent}
                    </Text>
                    <Text as="span" size="xs" tone="faint">
                      /
                    </Text>
                  </>
                ) : null}
                <Text as="span" size="sm" tone="faint" mono truncate>
                  {parent}
                </Text>
              </span>
            ) : null}
          </span>
        ) : null}
        {file.isFavorite ? (
          <span className="v8t-flags" aria-hidden>
            <Heart className="v8t-flag" aria-hidden />
          </span>
        ) : null}
      </div>
      <div role="gridcell" className="v8t-clip-cell">
        <span className="v8t-clip">
          <RowDotChart
            fileId={file.id}
            sourceVersion={`${file.mtimeMs ?? "unknown"}:${file.fileSize ?? "unknown"}`}
            color={playing ? "blue" : "teal"}
            height={dense ? 16 : 24}
            glow={playing ? 1 : 0.6}
            bars={dense ? 32 : 48}
          />
        </span>
      </div>
      {compact ? null : (
        <div role="gridcell" className="v8t-tags hidden md:flex">
          {tags.shown.length === 0 ? (
            <Text as="span" size="xs" tone="faint">
              untagged
            </Text>
          ) : (
            <>
              {tags.shown.map((tag) => (
                <Badge
                  key={tag.id}
                  color={tagColour(tag.origin)}
                  variant="outline"
                  dot
                  title={tagTitle(tag)}
                >
                  {tag.name}
                </Badge>
              ))}
              {tags.hidden > 0 ? (
                <Text as="span" size="xs" tone="muted" mono numeric>
                  +{tags.hidden}
                </Text>
              ) : null}
            </>
          )}
        </div>
      )}
      <div role="gridcell" className="v8t-format-cell">
        {extension ? (
          <Text as="span" size="sm" tone="faint" mono className="v8t-format">
            {extension}
          </Text>
        ) : null}
      </div>
      <div role="gridcell" className="v8t-duration">
        <Text
          as="span"
          size="sm"
          tone="secondary"
          mono
          numeric
          className="v8t-duration-value"
        >
          {formatLength(file.duration)}
        </Text>
      </div>
      {desktop ? (
        <div role="gridcell" className="v8t-grip-cell">
          <div
            role="button"
            tabIndex={isActive ? 0 : -1}
            draggable
            className="v8t-grip"
            data-dragging={isDragging ? "true" : undefined}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
              event.stopPropagation();
              if (event.button === 0 && !isMultiSelected) {
                onSelect(file, virtualIndex);
              }
            }}
            onDragStart={(event) => handleNativeDragStart(event, file, virtualIndex)}
            onDragEnd={handleDragEnd}
            aria-label={`Drag ${label.name} into another app`}
            title="Drag into another app"
            style={showDesktopActions || isDragging ? { opacity: 1 } : undefined}
          >
            <GripVertical aria-hidden />
          </div>
        </div>
      ) : null}
    </div>
  );
});

export type { FileTableFileRecord, FileTableFileTag } from "@/components/FileTable/types";
