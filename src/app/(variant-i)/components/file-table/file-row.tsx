"use client";

// app-v3 adapter for FileTableFileRow: same selection/drag/toggle contract,
// V8 row treatment (60px line, 40px deterministic artwork tile carrying the
// real waveform, 15px title over a dim mono provenance line, a TAGS column of
// up to two chips, a FORMAT pill, right-aligned mono length, heart and drag
// handle). A picked row carries an accent edge; a file removed at the last
// scan reads dim and marked.
import { memo, type CSSProperties } from "react";
import { GripVertical, Heart, Pause, Play } from "lucide-react";

import { cn } from "@/lib/utils";

import { highlightMatch } from "@/components/FileTable/highlight-match";
import { fileTableGridClass } from "@/components/FileTable/layout";
import { RowWaveform } from "@/components/FileTable/row-waveform";
import type {
  FileTableFileRecord,
  SelectModifiers,
} from "@/components/FileTable/types";

/**
 * Artwork tones for the row tile, keyed by the file id: the artwork is
 * content, not chrome, so the tint never leaks into buttons or navigation.
 * A deterministic hash picks one pair per file; no image pipeline involved.
 */
const ROW_TONES: ReadonlyArray<readonly [string, string]> = [
  ["#1e3a38", "#12211f"],
  ["#3a2a22", "#251a14"],
  ["#282b42", "#191b2b"],
  ["#3a3220", "#251f13"],
  ["#2a3325", "#1b2117"],
  ["#332639", "#211a25"],
  ["#22303a", "#161f26"],
  ["#3a2428", "#25171a"],
];

type ToneStyle = CSSProperties & { "--v8t-tone-a": string; "--v8t-tone-b": string };

function rowTone(fileId: string): ToneStyle {
  let hash = 0;
  for (let index = 0; index < fileId.length; index += 1) {
    hash = (hash * 31 + fileId.charCodeAt(index)) >>> 0;
  }
  const [from, to] = ROW_TONES[hash % ROW_TONES.length];
  return { "--v8t-tone-a": from, "--v8t-tone-b": to };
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
  onToggleFavorite,
  searchQuery,
  showDesktopActions,
  handleDragEnd,
  handleNativeDragStart,
  onContextMenu,
  virtualIndex,
  start,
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
  onToggleFavorite: (id: string) => Promise<void>;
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
}) {
  const missing = Boolean(file.removedAt);
  const playing = isSelected && isSelectedFilePlaying;
  const metaParts: React.ReactNode[] = [];
  if (file.directory) {
    metaParts.push(<span key="directory">{file.directory}</span>);
  }
  if (file.format) {
    metaParts.push(<span key="format">{file.format}</span>);
  }
  const age = relativeAge(file.mtimeMs);
  if (age) {
    metaParts.push(<span key="age">{age}</span>);
  }

  return (
    <div
      className={cn("v8t-row group", fileTableGridClass(desktop))}
      style={{ transform: `translateY(${start}px)` }}
      tabIndex={0}
      role="row"
      aria-selected={isSelected || isMultiSelected}
      data-file-id={file.id}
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
      <button
        type="button"
        className="v8t-art"
        style={rowTone(file.id)}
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
          />
        </span>
        <span className="v8t-art-glyph" aria-hidden>
          {playing ? <Pause /> : <Play />}
        </span>
      </button>
      <span className="v8t-name">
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
      </span>
      <span className="v8t-tags hidden md:flex">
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
      </span>
      <span className="v8t-format-cell">
        {file.format ? <span className="v8t-format">{file.format}</span> : null}
      </span>
      <span className="v8t-duration">{formatLength(file.duration)}</span>
      <button
        type="button"
        aria-label={file.isFavorite ? `Unsave ${file.filename}` : `Save ${file.filename}`}
        aria-pressed={file.isFavorite}
        onClick={(event) => {
          event.stopPropagation();
          void onToggleFavorite(file.id);
        }}
        className="v8t-fav"
      >
        <Heart aria-hidden />
      </button>
      {desktop ? (
        <div
          role="button"
          tabIndex={0}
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
      ) : null}
    </div>
  );
});

export type { FileTableFileRecord, FileTableFileTag } from "@/components/FileTable/types";
