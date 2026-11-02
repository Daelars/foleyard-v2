"use client";

// app-v3 adapter for FileTableFileRow: same selection/drag/toggle contract,
// V8 row treatment (60px line, 40px play tile, 15px title over a dim mono
// location line, real waveform, right-aligned mono duration, heart and drag
// handle). A picked row carries an accent edge; a file removed at the last
// scan reads dim and marked.
import { memo } from "react";
import { GripVertical, Heart, Pause, Play } from "lucide-react";

import { TagOriginMark } from "@/components/FileTable/tag-origin-mark";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/lib/format";

import { highlightMatch } from "@/components/FileTable/highlight-match";
import { fileTableGridClass } from "@/components/FileTable/layout";
import { RowWaveform } from "@/components/FileTable/row-waveform";
import type { FileTableFileRecord, SelectModifiers } from "@/components/FileTable/types";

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
  const metaParts: React.ReactNode[] = [];
  if (file.directory) {
    metaParts.push(<span key="directory">{file.directory}</span>);
  }
  if (file.format) {
    metaParts.push(<span key="format">{file.format}</span>);
  }
  for (const tag of file.tags.slice(0, 2)) {
    metaParts.push(
      <span key={tag.id}>
        {tag.name} <TagOriginMark origin={tag.origin} confidence={tag.confidence} />
      </span>,
    );
  }
  if (file.tags.length > 2) {
    metaParts.push(
      <span key="more-tags" className="v8t-more-tags">
        +{file.tags.length - 2}
      </span>,
    );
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
      data-playing={isSelected && isSelectedFilePlaying ? "true" : undefined}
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
        className="v8t-tile"
        disabled={missing}
        aria-label={
          isSelected && isSelectedFilePlaying
            ? `Pause ${file.filename}`
            : `Play ${file.filename}`
        }
        onClick={(event) => {
          event.stopPropagation();
          onSelect(file, virtualIndex);
        }}
      >
        {isSelected && isSelectedFilePlaying ? (
          <Pause aria-hidden />
        ) : (
          <Play aria-hidden />
        )}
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
      <span className="hidden min-w-0 sm:block">
        <RowWaveform
          fileId={file.id}
          sourceVersion={`${file.mtimeMs ?? "unknown"}:${file.fileSize ?? "unknown"}`}
          active={isSelected}
          sizeBytes={file.fileSize}
        />
      </span>
      <span className="v8t-duration">{formatDuration(file.duration)}</span>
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
