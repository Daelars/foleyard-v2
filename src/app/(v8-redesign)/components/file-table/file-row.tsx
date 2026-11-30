"use client";

// app-v3 adapter for FileTableFileRow: same selection/drag/toggle contract,
// V8 row treatment (58x42 deterministic artwork tile carrying the real
// waveform in the tile's ink, 15px cleaned title over a dim folder line, a
// TAGS column of up to two chips that folds away while a file is open, the
// length stacked over its extension, the prototype's red favourite star and
// the desktop drag handle). A picked row carries an accent edge; a file
// removed at the last scan reads dim and marked.
//
// The title is a display label, not the stored name: extension, library
// marker and a leading track index are lifted out of the ellipsizing text and
// the final digit-bearing token (`bpm-01`) is pinned so truncation never hides
// it. The raw filename stays on the row title, in the dossier, on Copy name
// and in the drag payload.
import { memo, type CSSProperties } from "react";
import { GripVertical } from "lucide-react";

import { cn } from "@/lib/utils";

import { highlightMatch } from "@/components/FileTable/highlight-match";
import { RowWaveform } from "@/components/FileTable/row-waveform";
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
import { tableGridClass } from "./table-grid";

/**
 * Artwork tones for the row tile, matching the prototype's `artwork.tsx`: a
 * muted ground with a light ink, picked by hashing the file's folder so every
 * sound from one folder shares its colour. The artwork is content, not chrome,
 * so the tint never leaks into buttons or navigation.
 */
const TONES: ReadonlyArray<readonly [bg: string, ink: string]> = [
  ["#1e3a38", "#8fd6c9"],
  ["#3a2a22", "#e2a882"],
  ["#282b42", "#a9b0ef"],
  ["#3a3220", "#dcc07a"],
  ["#2a3325", "#a9c795"],
  ["#332639", "#cba6d6"],
  ["#22303a", "#9fc3d6"],
  ["#3a2428", "#e2a1a9"],
];

type ToneStyle = CSSProperties & {
  "--v8t-tone": string;
  "--v8t-tone-ink": string;
};

function rowTone(file: FileTableFileRecord): { style: ToneStyle; ink: string } {
  const source = file.directory ?? file.path;
  let hash = 0;
  for (let index = 0; index < source.length; index += 1) {
    hash = (hash * 31 + source.charCodeAt(index)) >>> 0;
  }
  const [bg, ink] = TONES[hash % TONES.length];
  return { style: { "--v8t-tone": bg, "--v8t-tone-ink": ink }, ink };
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
  const tone = rowTone(file);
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
      <div role="gridcell" className="v8t-art-cell">
        <button
          type="button"
          className="v8t-art"
          style={tone.style}
          tabIndex={isActive ? 0 : -1}
          data-row-target="play"
          onFocus={() => onRowFocus(virtualIndex)}
          disabled={missing}
          aria-label={playing ? `Pause ${label.name}` : `Play ${label.name}`}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(file, virtualIndex);
          }}
        >
          <span className="v8t-art-wave">
            <RowWaveform
              fileId={file.id}
              sourceVersion={`${file.mtimeMs ?? "unknown"}:${file.fileSize ?? "unknown"}`}
              active={isSelected}
              barColor={tone.ink}
              height={26}
              barRadius={1}
            />
          </span>
        </button>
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
          <span className="v8t-title-head">
            {highlightMatch(label.head, searchQuery)}
          </span>
          {label.tail ? (
            <span className="v8t-title-tail">
              {highlightMatch(label.tail, searchQuery)}
            </span>
          ) : null}
        </span>
        {missing || showFolder ? (
          <span className="v8t-meta">
            {missing ? <span className="v8t-missing">Missing</span> : null}
            {showFolder ? (
              <span className="v8t-where" title={file.directory ?? undefined}>
                {grandparent ? (
                  <>
                    <span className="v8t-where-up">{grandparent}</span>
                    <span className="v8t-where-sep" aria-hidden>
                      /
                    </span>
                  </>
                ) : null}
                <span className="v8t-where-parent">{parent}</span>
              </span>
            ) : null}
          </span>
        ) : null}
        {file.isFavorite ? (
          <span className="v8t-flags" aria-hidden>
            <span className="v8t-flag" title="Favorite">
              ★
            </span>
          </span>
        ) : null}
      </div>
      {compact ? null : (
        <div role="gridcell" className="v8t-tags hidden md:flex">
          {tags.shown.length === 0 ? (
            <span className="v8t-untagged">untagged</span>
          ) : (
            <>
              {tags.shown.map((tag) => (
                <span
                  key={tag.id}
                  className="v8t-tag"
                  data-origin={tag.origin ?? undefined}
                  title={tagTitle(tag)}
                >
                  <span className="v8t-tag-hash" aria-hidden>
                    #
                  </span>
                  {tag.name}
                </span>
              ))}
              {tags.hidden > 0 ? (
                <span className="v8t-tag-more">+{tags.hidden}</span>
              ) : null}
            </>
          )}
        </div>
      )}
      <div role="gridcell" className="v8t-duration">
        <span className="v8t-duration-value">{formatLength(file.duration)}</span>
        {extension ? <span className="v8t-format">{extension}</span> : null}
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
