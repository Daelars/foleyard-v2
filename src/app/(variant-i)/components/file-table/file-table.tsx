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

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (density === "dense" ? 44 : 60),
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

  const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-file-id]",
    );

    if (!row?.dataset.fileId || files.length === 0) {
      return;
    }

    const index = files.findIndex((file) => file.id === row.dataset.fileId);

    if (index === -1) {
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(files[index], index);
      return;
    }

    if (event.key !== "j" && event.key !== "k") {
      return;
    }

    event.preventDefault();
    const nextIndex = (index + (event.key === "j" ? 1 : -1) + files.length) % files.length;
    const neighbor = files[nextIndex];
    virtualizer.scrollToIndex(directories.length + nextIndex, { align: "auto" });
    onSelect(neighbor, nextIndex);
    requestAnimationFrame(() => {
      const neighborRow = parentRef.current?.querySelector<HTMLElement>(
        `[data-file-id="${neighbor.id}"]`,
      );
      neighborRow?.focus();
    });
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
    }
  }, [directories.length, selectedFileId, virtualizer]);

  const menuFilename = (file: FileTableProps["files"][number]) => {
    const extensionIndex = file.filename.lastIndexOf(".");
    const filenameWithoutExtension =
      extensionIndex > 0 && extensionIndex < file.filename.length - 1
        ? file.filename.slice(0, extensionIndex)
        : file.filename;
    return filenameWithoutExtension
      .replaceAll("_", " ")
      .replace(/\s+/g, " ")
      .trim();
  };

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
          <div className={cn("v8t-head", gridClass)}>
            <span>
              <span className="sr-only">Audition</span>
            </span>
            <SortHead
              label="Name"
              active={sortKey === "filename"}
              direction={sortDir}
              onClick={() => onFlipSort("filename")}
            />
            {compact ? null : <span className="hidden md:block">Tags</span>}
            <span>Format</span>
            <SortHead
              label="Length"
              active={sortKey === "duration"}
              direction={sortDir}
              onClick={() => onFlipSort("duration")}
              end
            />
            {desktopActions.desktop ? <span /> : null}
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
            style={{ height: `${Math.max(0, virtualizer.getTotalSize() - scrollMargin)}px` }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const item = items[virtualRow.index];
              const start = virtualRow.start - scrollMargin;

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
                  />
                );
              }

              const file = item.data;
              const isSelected = selectedFileId === file.id;
              const isDragging = desktopActions.draggingFile === file.id;
              const showDesktopActions = desktopActions.desktop && (isSelected || isDragging);

              return (
                <V3FileRow
                  key={`file-${file.id}`}
                  desktop={desktopActions.desktop}
                  file={file}
                  compact={compact}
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
}: {
  label: string;
  active: boolean;
  direction: 1 | -1;
  onClick: () => void;
  end?: boolean;
}) {
  const Arrow = direction === 1 ? ArrowUp : ArrowDown;
  return (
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
  );
}

function V3FileMenu({
  file,
  handleCopyPath,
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
