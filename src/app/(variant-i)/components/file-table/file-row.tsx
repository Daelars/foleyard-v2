"use client";

// app-v3 adapter for FileTableFileRow: same selection/drag/toggle contract,
// V8 row treatment (58x42 deterministic artwork tile carrying the real
// waveform in the tile's ink, 15px title over a dim mono provenance line, a
// TAGS column of up to two chips that folds away while a file is open, a
// FORMAT pill, right-aligned mono length, the prototype's red favourite star
// and the desktop drag handle). A picked row carries an accent edge; a file
// removed at the last scan reads dim and marked.
import { memo, type CSSProperties } from "react";
import { GripVertical } from "lucide-react";

import { cn } from "@/lib/utils";

import { highlightMatch } from "@/components/FileTable/highlight-match";
import { RowWaveform } from "@/components/FileTable/row-waveform";
import type {
  FileTableFileRecord,
  SelectModifiers,
} from "@/components/FileTable/types";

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

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * Compact age from a file's mtime, e.g. "28m ago", "yesterday", "1mo ago".
 * Returns null when the record carries no mtime, so a line never invents one.
 */
export function relativeAge(
  mtimeMs: number | null | undefined,
  now = Date.now(),
): string | null {
  if (typeof mtimeMs !== "number" || !Number.isFinite(mtimeMs)) return null;
  const seconds = Math.max(0, (now - mtimeMs) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < HOUR) return `${Math.max(1, Math.round(seconds / MINUTE))}m ago`;
  if (seconds < DAY) return `${Math.round(seconds / HOUR)}h ago`;
  if (seconds < 2 * DAY) return "yesterday";
  if (seconds < WEEK) return `${Math.round(seconds / DAY)}d ago`;
  if (seconds < MONTH) return `${Math.round(seconds / WEEK)}w ago`;
  if (seconds < YEAR) return `${Math.round(seconds / MONTH)}mo ago`;
  return `${Math.round(seconds / YEAR)}y ago`;
}

/** Zero-padded mm:ss, the prototype's LENGTH column. */
export function formatLength(seconds: number | null): string {
  if (!seconds) return "-";
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / MINUTE)).padStart(2, "0")}:${String(
    total % MINUTE,
  ).padStart(2, "0")}`;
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
}) {
  const missing = Boolean(file.removedAt);
  const playing = isSelected && isSelectedFilePlaying;
  const tone = rowTone(file);
  const metaParts: React.ReactNode[] = [];
  if (file.directory) {
    metaParts.push(<span key="directory">{file.directory}</span>);
  }
  const age = relativeAge(file.mtimeMs);
  if (age) {
    metaParts.push(<span key="age">{age}</span>);
  }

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
          aria-label={playing ? `Pause ${file.filename}` : `Play ${file.filename}`}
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
              sizeBytes={file.fileSize}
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
      >
        <span className="v8t-title" title={file.filename}>
          {highlightMatch(file.filename, searchQuery)}
        </span>
        {missing || metaParts.length > 0 ? (
          <span className="v8t-meta">
            {missing ? <span className="v8t-missing">Missing</span> : null}
            {metaParts.map((part, index) => (
              <span key={index}>
                {index > 0 || missing ? <span className="v8t-dot">·</span> : null}
                {part}
              </span>
            ))}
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
          {file.tags.length === 0 ? (
            <span className="v8t-untagged">untagged</span>
          ) : (
            <>
              {file.tags.slice(0, 2).map((tag) => (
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
              {file.tags.length > 2 ? (
                <span className="v8t-tag-more">+{file.tags.length - 2}</span>
              ) : null}
            </>
          )}
        </div>
      )}
      <div role="gridcell" className="v8t-format-cell">
        {file.format ? <span className="v8t-format">{file.format}</span> : null}
      </div>
      <div role="gridcell" className="v8t-duration">
        {formatLength(file.duration)}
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
            aria-label={`Drag ${file.filename} into another app`}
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
