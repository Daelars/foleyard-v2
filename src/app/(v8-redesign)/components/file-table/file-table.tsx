"use client";

// app-v3 adapter for FileTable: same virtualized list, selection,
// keyboard, scroll-to-selected, load-more and desktop-drag behavior; rows,
// breadcrumbs, empty state and menus use the variant I treatment.
//
// The column is the V8 prototype's `.fy-library`: the header bar (scope title
// and count, scoped search, folder toggle, density), then the table head and
// the virtualized body. Selecting a file folds the tags column away, exactly
// as the prototype's `compact={Boolean(asset)}`.
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";

import { useFileTableDesktopActions } from "@/components/FileTable/desktop-actions";
import { resolveSelectionScrollIndex } from "@/components/FileTable/selection-scroll";
import { useShelfToggle } from "@/components/FileTable/use-shelf-toggle";
import { navigateToParent } from "@/lib/directory-navigation";
import { cn } from "@/lib/utils";
import type { FileTableProps } from "@/components/FileTable/types";

import "./table.css";

import { V3BreadcrumbBar } from "./breadcrumb-bar";
import { V3DirectoryRow, DirectoryScanAction } from "./directory-row";
import { V3EmptyState } from "./empty-state";
import { V3LoadError } from "./error-state";
import { V3FileRow } from "./file-row";
import { V3LibraryHeader, type LibraryDensity } from "./library-header";
import { cleanFileLabel, labelKey, sameDirectory } from "./label";
import { V3RowMenuItems } from "./row-menu";
import { tableGridClass } from "./table-grid";
import { RowContextMenu, useRowContextMenu } from "../context-menu";

export type { FileTableProps } from "@/components/FileTable/types";
export type { LibraryDensity } from "./library-header";

/** The library header bar's state, owned by the workspace root. */
export type LibraryHeaderConfig = {
  title: string;
  /** Null when the scope's population is unknown (a failed first load). */
  count: number | null;
  query: string;
  onSearchCommit: (value: string) => void;
  density: LibraryDensity;
  onDensity: (density: LibraryDensity) => void;
  searchInputRef?: Ref<HTMLInputElement>;
  /** Scope actions the prototype has no slot for (saved search). */
  actions?: ReactNode;
};

type MenuTarget =
  | { kind: "file"; file: FileTableProps["files"][number] }
  | { kind: "directory"; dir: FileTableProps["directories"][number] };

/** The prototype's 40px `thead`. */
const HEAD_HEIGHT = 40;

export const V3FileTable = memo(function V3FileTable({
  files,
  directories,
  currentDirectory,
  currentCollectionName,
  browse,
  onNavigate,
  onNavigateLibrary,
  selectedFileId,
  selectedIds = [],
  isSelectedFilePlaying = false,
  onSelect,
  onToggleFavorite,
  searchQuery,
  isLoading,
  hasMore = false,
  onLoadMore,
  soundShelfEnabled = false,
  shelfFileIds = [],
  makePackEnabled = false,
  onMakePackFile,
  resolveV2FileItems,
  onV2Command,
  onRemoveFile,
  onScanFolder,
  onClearSearch,
  allTags,
  onToggleFileTag,
  sortKey,
  sortDir,
  onFlipSort,
  header,
  error,
  onRetry,
}: FileTableProps & {
  header?: LibraryHeaderConfig;
  /** A failed list load; replaces the empty state with Retry. */
  error?: string | null;
  onRetry?: () => void;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const desktopActions = useFileTableDesktopActions(onSelect, selectedIds);
  // The prototype hides the tags column while a file is open in the dossier.
  const compact = Boolean(selectedFileId);
  const density = header?.density ?? "comfortable";
  const gridClass = tableGridClass(desktopActions.desktop, compact);
  const items = useMemo(
    () => [
      ...directories.map((directory) => ({ type: "directory" as const, data: directory })),
      ...files.map((file) => ({ type: "file" as const, data: file })),
    ],
    [directories, files],
  );
  const shelfFileIdSet = useMemo(() => new Set(shelfFileIds), [shelfFileIds]);
  // Set membership keeps per-row checks O(1) on large selections (#259).
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  // Two rows with the same cleaned name are ambiguous at a glance: those rows
  // borrow one more folder level in their location line.
  const duplicateLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of files) {
      const key = labelKey(cleanFileLabel(file.filename, file.directory));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const duplicates = new Set<string>();
    for (const [key, count] of counts) {
      if (count > 1) duplicates.add(key);
    }
    return duplicates;
  }, [files]);
  const browsingDirectory = currentDirectory?.directory ?? null;
  const rowMenu = useRowContextMenu<MenuTarget>();

  // Stable handlers so the memo'd row components keep their memo (an
  // inline closure per row would defeat it and re-render every visible
  // row on every table re-render).
  const handleFileContextMenu = useCallback(
    (event: React.MouseEvent, file: FileTableProps["files"][number]) => {
      rowMenu.openMenu({ kind: "file", file }, event.clientX, event.clientY);
    },
    [rowMenu.openMenu],
  );
  const handleDirectoryContextMenu = useCallback(
    (event: React.MouseEvent, dir: FileTableProps["directories"][number]) => {
      rowMenu.openMenu({ kind: "directory", dir }, event.clientX, event.clientY);
    },
    [rowMenu.openMenu],
  );

  const showBreadcrumb =
    Boolean(browse?.on || currentDirectory || currentCollectionName) &&
    !searchQuery;
  const showHeader =
    items.length > 0 || Boolean(browse?.on || currentDirectory || currentCollectionName);
  const scrollMargin = showHeader ? HEAD_HEIGHT : 0;
  // The empty state is not a row, so the grid role only applies once the
  // table has something to lay out.
  const isGrid = items.length > 0;
  const headCellRole = isGrid ? "columnheader" : undefined;

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (density === "dense" ? 36 : 44),
    // The column head sticks inside the scrollport; rows measure from below it.
    scrollMargin,
    // Visible rows plus a small buffer. A larger overscan mounted dozens of
    // offscreen rows (and their row tags plus waveform requests) per viewport.
    overscan: 4,
  });

  // Density changes the row height every virtual item was measured at; drop
  // the cached measurements so the translate offsets match the new rows.
  useEffect(() => {
    virtualizer.measure();
  }, [density, virtualizer]);

  const handleBack = () => {
    if (!currentDirectory || currentDirectory.directory === null) {
      onNavigateLibrary?.();
      return;
    }

    onNavigate(navigateToParent(currentDirectory));
  };

  const handleNavigateLibrary = () => {
    if (onNavigateLibrary) {
      onNavigateLibrary();
      return;
    }

    onNavigate(null);
  };

  // Roving tabindex over the grid: one row owns the two tab stops (its select
  // cell and its play button), every other row/cell is -1 and reachable with
  // the arrow keys. Focus moving into a row moves the roving position there.
  const [activeRow, setActiveRow] = useState(0);
  const handleRowFocus = useCallback((index: number) => {
    setActiveRow(index);
  }, []);
  const activeIndex = items.length === 0 ? -1 : Math.min(activeRow, items.length - 1);

  // The head occupies row 1 when it is shown; data rows follow it.
  const rowOffset = showHeader ? 2 : 1;

  const focusRowControl = useCallback(
    (index: number, target: "select" | "play") => {
      const row = parentRef.current?.querySelector<HTMLElement>(
        `[data-row-index="${index}"]`,
      );
      if (!row) return;

      // A folder row has no play cell; the row's select cell is the fallback.
      const control =
        row.querySelector<HTMLElement>(`[data-row-target="${target}"]`) ??
        row.querySelector<HTMLElement>('[data-row-target="select"]');
      control?.focus();
    },
    [],
  );

  const moveActiveRow = useCallback(
    (next: number, column: "select" | "play") => {
      if (items.length === 0) return;

      const bounded = (next + items.length) % items.length;
      const item = items[bounded];
      virtualizer.scrollToIndex(bounded, { align: "auto" });
      setActiveRow(bounded);

      if (item.type === "file") {
        onSelect(item.data, bounded - directories.length);
      }

      requestAnimationFrame(() => focusRowControl(bounded, column));
    },
    [directories.length, focusRowControl, items, onSelect, virtualizer],
  );

  const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>("[data-row-index]");
    const index = Number(row?.dataset.rowIndex);

    if (!row || !Number.isInteger(index) || items.length === 0) {
      return;
    }

    const column = target.closest('[data-row-target="play"]') ? "play" : "select";
    const item = items[index];

    switch (event.key) {
      case "ArrowDown":
      case "j":
        event.preventDefault();
        moveActiveRow(index + 1, column);
        return;
      case "ArrowUp":
      case "k":
        event.preventDefault();
        moveActiveRow(index - 1, column);
        return;
      case "Home":
        event.preventDefault();
        moveActiveRow(0, column);
        return;
      case "End":
        event.preventDefault();
        moveActiveRow(items.length - 1, column);
        return;
      case "ArrowRight":
        if (column === "select") {
          event.preventDefault();
          focusRowControl(index, "play");
        }
        return;
      case "ArrowLeft":
        if (column === "play") {
          event.preventDefault();
          focusRowControl(index, "select");
        }
        return;
      case "Enter":
      case " ": {
        // A focused button activates itself; only the row cell selects here.
        if (target.closest("button")) return;

        event.preventDefault();
        if (item?.type === "file") {
          onSelect(item.data, index - directories.length);
        } else if (item?.type === "directory") {
          onNavigate(item.data);
        }
        return;
      }
      default:
        return;
    }
  };

  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);
  const prevSelectedFileIdRef = useRef<string | null>(null);
  useEffect(() => {
    const target = resolveSelectionScrollIndex({
      files: filesRef.current,
      directoryCount: directories.length,
      selectedFileId,
      prevSelectedFileId: prevSelectedFileIdRef.current,
    });
    prevSelectedFileIdRef.current = selectedFileId;
    if (target !== null) {
      virtualizer.scrollToIndex(target, { align: "auto" });
      // Selection opened elsewhere lands the roving tab position on the row.
      setActiveRow(target);
    }
  }, [directories.length, selectedFileId, virtualizer]);

  const menuFilename = (file: FileTableProps["files"][number]) =>
    cleanFileLabel(file.filename, file.directory).name;

  const menuLabel =
    rowMenu.menu?.item.kind === "file"
      ? menuFilename(rowMenu.menu.item.file)
      : rowMenu.menu?.item.kind === "directory"
        ? rowMenu.menu.item.dir.label
        : "";

  return (
    <div className="v8t" data-density={density}>
      {header ? <V3LibraryHeader {...header} browse={browse} /> : null}

      {showBreadcrumb ? (
        <V3BreadcrumbBar
          currentDirectory={currentDirectory}
          currentCollectionName={currentCollectionName}
          onBack={handleBack}
          onNavigate={onNavigate}
          onNavigateLibrary={handleNavigateLibrary}
        />
      ) : null}

      <div
        ref={parentRef}
        className="v8t-scroll foleyard-library-scroll"
        role={isGrid ? "grid" : undefined}
        aria-label={isGrid ? (header?.title ?? "Library files") : undefined}
        aria-multiselectable={isGrid ? true : undefined}
        aria-rowcount={isGrid ? items.length + (showHeader ? 1 : 0) : undefined}
        aria-colcount={
          isGrid ? (compact ? 5 : 6) + (desktopActions.desktop ? 1 : 0) : undefined
        }
        onKeyDown={handleRowKeyDown}
        onScroll={() => {
          const viewport = parentRef.current;
          if (
            hasMore &&
            viewport &&
            viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 640
          ) {
            onLoadMore?.();
          }
        }}
      >
        {showHeader ? (
          <div
            className={cn("v8t-head", gridClass)}
            role={isGrid ? "row" : undefined}
            aria-rowindex={isGrid ? 1 : undefined}
          >
            <span role={headCellRole} aria-label="Audition">
              <span className="sr-only">Audition</span>
            </span>
            <SortHead
              label="Name"
              active={sortKey === "filename"}
              direction={sortDir}
              onClick={() => onFlipSort("filename")}
              withSemantics={isGrid}
            />
            <span role={headCellRole} aria-label="Waveform">
              <span className="sr-only">Waveform</span>
            </span>
            {compact ? null : (
              <span role={headCellRole} aria-label="Tags" className="hidden md:block">
                Tags
              </span>
            )}
            <span role={headCellRole} aria-label="Format">
              Format
            </span>
            <SortHead
              label="Length"
              active={sortKey === "duration"}
              direction={sortDir}
              onClick={() => onFlipSort("duration")}
              end
              withSemantics={isGrid}
            />
            {desktopActions.desktop ? <span role={headCellRole} /> : null}
          </div>
        ) : null}

        {!isLoading && error ? (
          <V3LoadError message={error} onRetry={onRetry} />
        ) : items.length === 0 && !isLoading ? (
          <V3EmptyState
            searchQuery={searchQuery}
            onClearSearch={onClearSearch}
          />
        ) : (
          <div
            className="v8t-body"
            role={isGrid ? "rowgroup" : undefined}
            style={{ height: `${Math.max(0, virtualizer.getTotalSize() - scrollMargin)}px` }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const item = items[virtualRow.index];
              const start = virtualRow.start - scrollMargin;
              const ariaRowIndex = virtualRow.index + rowOffset;

              if (item.type === "directory") {
                return (
                  <V3DirectoryRow
                    key={`dir-${item.data.key}`}
                    dir={item.data}
                    start={start}
                    onNavigate={onNavigate}
                    desktop={desktopActions.desktop}
                    compact={compact}
                    onContextMenu={handleDirectoryContextMenu}
                    virtualIndex={virtualRow.index}
                    isActive={activeIndex === virtualRow.index}
                    onRowFocus={handleRowFocus}
                    ariaRowIndex={ariaRowIndex}
                  />
                );
              }

              const file = item.data;
              const isSelected = selectedFileId === file.id;
              const isDragging = desktopActions.draggingFile === file.id;
              const showDesktopActions = desktopActions.desktop && (isSelected || isDragging);
              const rowLabel = cleanFileLabel(file.filename, file.directory);

              return (
                <V3FileRow
                  key={`file-${file.id}`}
                  desktop={desktopActions.desktop}
                  file={file}
                  compact={compact}
                  dense={density === "dense"}
                  duplicateLabel={duplicateLabels.has(labelKey(rowLabel))}
                  browsingFolder={
                    Boolean(browsingDirectory) &&
                    sameDirectory(file.directory, browsingDirectory)
                  }
                  handleDragEnd={desktopActions.handleDragEnd}
                  handleNativeDragStart={desktopActions.handleNativeDragStart}
                  isDragging={isDragging}
                  isSelected={isSelected}
                  isMultiSelected={selectedIdSet.has(file.id)}
                  isSelectedFilePlaying={isSelectedFilePlaying}
                  onSelect={onSelect}
                  searchQuery={searchQuery}
                  showDesktopActions={showDesktopActions}
                  start={start}
                  virtualIndex={virtualRow.index}
                  onContextMenu={handleFileContextMenu}
                  isActive={activeIndex === virtualRow.index}
                  onRowFocus={handleRowFocus}
                  ariaRowIndex={ariaRowIndex}
                />
              );
            })}
          </div>
        )}
      </div>

      <RowContextMenu
        state={rowMenu.menu}
        onClose={rowMenu.closeMenu}
        label={menuLabel}
      >
        {(() => {
          const target = rowMenu.menu?.item;
          if (!target) return null;
          if (target.kind === "file") {
            return (
              <V3FileMenu
                file={target.file}
                handleCopyPath={desktopActions.handleCopyPath}
                handleCopyName={desktopActions.handleCopyName}
                onToggleFavorite={onToggleFavorite}
                makePackEnabled={makePackEnabled}
                onMakePackFile={onMakePackFile}
                soundShelfEnabled={soundShelfEnabled}
                inShelf={shelfFileIdSet.has(target.file.id)}
                onToggleShelf={rowMenu.closeMenu}
                allTags={allTags}
                onToggleFileTag={onToggleFileTag}
                onRemoveFile={
                  onRemoveFile
                    ? async (file) => {
                        rowMenu.closeMenu();
                        await onRemoveFile(file);
                      }
                    : undefined
                }
                onClose={rowMenu.closeMenu}
                onRevealInExplorer={
                  desktopActions.desktop
                    ? desktopActions.handleRevealInExplorer
                    : undefined
                }
                resolveV2FileItems={resolveV2FileItems}
                onV2Command={
                  onV2Command ? (item) => onV2Command(item, target.file) : undefined
                }
              />
            );
          }
          return (
            <DirectoryScanAction dir={target.dir} onScanFolder={onScanFolder} />
          );
        })()}
      </RowContextMenu>
    </div>
  );
});

function SortHead({
  label,
  active,
  direction,
  onClick,
  end = false,
  withSemantics = true,
}: {
  label: string;
  active: boolean;
  direction: 1 | -1;
  onClick: () => void;
  end?: boolean;
  /** False when the head is shown outside a grid (empty scope). */
  withSemantics?: boolean;
}) {
  const Arrow = direction === 1 ? ArrowUp : ArrowDown;
  return (
    <div
      role={withSemantics ? "columnheader" : undefined}
      aria-label={withSemantics ? label : undefined}
      aria-sort={
        withSemantics
          ? active
            ? direction === 1
              ? "ascending"
              : "descending"
            : "none"
          : undefined
      }
      className={cn("v8t-headsort", end && "v8t-headsort-end")}
    >
      <button
        type="button"
        onClick={onClick}
        data-on={active ? "true" : undefined}
        aria-label={`Sort by ${label.toLowerCase()}`}
        className={cn("v8t-sort", end && "v8t-sort-end")}
      >
        {label}
        {active ? <Arrow aria-hidden /> : null}
      </button>
    </div>
  );
}

function V3FileMenu({
  file,
  handleCopyPath,
  handleCopyName,
  onToggleFavorite,
  makePackEnabled,
  onMakePackFile,
  soundShelfEnabled,
  inShelf,
  onToggleShelf,
  allTags,
  onToggleFileTag,
  onRemoveFile,
  onClose,
  onRevealInExplorer,
  resolveV2FileItems,
  onV2Command,
}: {
  file: FileTableProps["files"][number];
  handleCopyPath: (file: FileTableProps["files"][number]) => Promise<void>;
  handleCopyName: (file: FileTableProps["files"][number]) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  makePackEnabled: boolean;
  onMakePackFile?: (file: FileTableProps["files"][number]) => Promise<void>;
  soundShelfEnabled: boolean;
  inShelf: boolean;
  onToggleShelf: () => void;
  allTags?: FileTableProps["allTags"];
  onToggleFileTag?: (fileId: string, tagId: string) => void;
  onRemoveFile?: (file: FileTableProps["files"][number]) => Promise<void>;
  onClose?: () => void;
  onRevealInExplorer?: (file: FileTableProps["files"][number]) => void;
  resolveV2FileItems?: (fileId: string) => ReturnType<NonNullable<FileTableProps["resolveV2FileItems"]>>;
  onV2Command?: (item: Parameters<NonNullable<FileTableProps["onV2Command"]>>[0]) => void;
}) {
  const { toggleShelf } = useShelfToggle(file.id, inShelf);
  return (
    <>
      <V3RowMenuItems
        file={file}
        handleCopyPath={handleCopyPath}
        handleCopyName={handleCopyName}
        onToggleFavorite={onToggleFavorite}
        makePackEnabled={makePackEnabled}
        onMakePackFile={onMakePackFile}
        soundShelfEnabled={soundShelfEnabled}
        inShelf={inShelf}
        onToggleShelf={() => {
          void toggleShelf();
          onToggleShelf();
        }}
        allTags={allTags}
        onToggleFileTag={onToggleFileTag}
        onRemoveFile={onRemoveFile}
        onClose={onClose}
        onRevealInExplorer={onRevealInExplorer}
        v2Items={resolveV2FileItems?.(file.id) ?? []}
        onV2Command={onV2Command}
      />
    </>
  );
}
