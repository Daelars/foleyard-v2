"use client";

// The V8 workspace column (V8 pieces 7 and 8): places on top, the Extensions
// section sunk to the base, one tab stop with arrows walking the rows.
//
//   - Places are All files (with the real scan pip), Favorites, Tags, and the
//     Collections list. Library folders stay in Settings; All files already
//     is every folder.
//   - Tags and the Collections head's manage button open Organize on their
//     own list (`openOrganize("tags" | "collections")`); the Tags row is
//     current only while the Tags list is showing.
//   - Extensions is built over today's `sidebar` contributions: one 36px
//     accordion row per extension that is enabled and approved, one open at a
//     time. The badge is the whole status — a pip while a v2 job runs, plus a
//     count where one is already loaded cheaply.
//   - Opening an extension mounts its resolved `shelf` in place through the
//     shared ExtensionShelf view: status word, detail lines, hover verbs and
//     the shelf tail. Extensions without a shelf keep their `sidebar` items,
//     so anything that contributes only those still opens to something.
//   - Pinned tools get their own row (per-device list in localStorage); the
//     rest sit in a collapsed More tools group.
//   - The section head's manage button opens Settings → Extensions. There is
//     no install flow: extensions are bundled and enabled in Settings.
//   - The desktop mount is 256px wide and resizable (208–380) through the
//     handle on the column's right edge; the mobile dialog owns no width.

import type { KeyboardEvent, PointerEvent } from "react";
import { useRef, useState } from "react";
import {
  ArrowDownToLine,
  Bookmark,
  ChevronDown,
  Eraser,
  Files,
  Folder,
  FolderInput,
  Heart,
  Package,
  Pin,
  Settings,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Tags,
} from "lucide-react";

import type { LibraryView } from "@/app/library/file-query";
import type { CollectionRecord } from "@/app/library/types";
import { useV2RunningExtensions } from "@/app/library/use-v2-running-jobs";
import { ExtensionShelfView } from "@/components/extensions-v2/extension-shelf";
import { Icon, IconButton, TextField } from "@/components/dotlight";
import { useV2Shelf } from "@/lib/extensions-v2/shelves";
import type { V2ResolvedContribution, V2ResolvedShelf } from "@yard-core";
import { cn } from "@/lib/utils";

import type { SidebarExtension } from "./model";
import {
  loadPinnedExtensions,
  persistPinnedExtensions,
  togglePinnedExtension,
} from "./pins";

import "./sidebar.css";

const OFF = -1;

/** The V9.1 column's measured width: 280 default, 208–380, 16px arrow steps. */
const DEFAULT_WIDTH = 280;
const MIN_WIDTH = 208;
const MAX_WIDTH = 380;
const WIDTH_STEP = 16;

function clampWidth(value: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value));
}

// The badge is the real count. It used to cap at "999+" while the library
// header showed the full population, so the same library read as two numbers.

/** Each bundled tool's catalog glyph; the extension draws it in the row. */
function extensionGlyph(extensionId: string) {
  switch (extensionId) {
    case "auto-tag-v2":
      return <Tags aria-hidden />;
    case "sound-shelf-v2":
      return <Bookmark aria-hidden />;
    case "make-pack-v2":
      return <Package aria-hidden />;
    case "smart-collections-v2":
      return <Sparkles aria-hidden />;
    case "folder-janitor-v2":
      return <Eraser aria-hidden />;
    case "library-gatherer-v2":
      return <FolderInput aria-hidden />;
    case "drop-rules-v2":
      return <ArrowDownToLine aria-hidden />;
    default:
      return <Shapes aria-hidden />;
  }
}

// --- Row parts ---------------------------------------------------------------

function PlaceRow({
  label,
  icon: Icon,
  count,
  live,
  active,
  tint,
  tabIndex,
  onSelect,
}: {
  label: string;
  icon: typeof Files;
  count?: number;
  /** A job working on this place: the pip takes the count's slot. */
  live?: string;
  active: boolean;
  /** A collection's colour, carried by its icon. */
  tint?: string | null;
  tabIndex: number;
  onSelect: () => void;
}) {
  return (
    <li className="v8sb-row" data-active={active}>
      <button
        type="button"
        className="v8sb-row-main"
        data-nav
        tabIndex={tabIndex}
        aria-current={active ? "page" : undefined}
        aria-label={
          live
            ? `${label}, scanning`
            : typeof count === "number"
              ? `${label}, ${count}`
              : undefined
        }
        onClick={onSelect}
      >
        <span className="v8sb-icon" aria-hidden style={tint ? { color: tint } : undefined}>
          <Icon />
        </span>
        <span className="v8sb-name">{label}</span>
        {live ? (
          <span className="v8sb-live" role="img" aria-label={live} title={live}>
            <span className="v8sb-pip" aria-hidden />
          </span>
        ) : typeof count === "number" ? (
          <span className="v8sb-count">{count}</span>
        ) : null}
      </button>
    </li>
  );
}

/** The section head: the label toggles, the manage button opens Organize/Settings. */
function SectionHead({
  label,
  open,
  manageLabel,
  onToggle,
  onManage,
  tabIndex,
}: {
  label: string;
  open: boolean;
  manageLabel: string;
  onToggle: () => void;
  onManage: () => void;
  tabIndex: number;
}) {
  return (
    <div className="v8sb-head">
      <button
        type="button"
        className="v8sb-head-toggle"
        data-nav
        tabIndex={tabIndex}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="v8sb-head-label">{label}</span>
        <span className="v8sb-rule" aria-hidden />
        <ChevronDown className="v8sb-chev" data-open={open} aria-hidden />
      </button>
      <button
        type="button"
        className="v8sb-head-manage"
        aria-label={manageLabel}
        title={manageLabel}
        onClick={onManage}
      >
        <SlidersHorizontal aria-hidden />
      </button>
    </div>
  );
}

/** One extension's live shelf, with the column's running state injected. */
function ExtensionShelfRows({
  shelf,
  running,
}: {
  shelf: V2ResolvedShelf;
  running: boolean;
}) {
  // The column already owns the jobs rollup, so the shelf must not poll.
  const controller = useV2Shelf(shelf, { pollJobs: false });
  return (
    <ExtensionShelfView
      shelf={shelf}
      controller={controller}
      running={running}
      showHeader={false}
      className="v8sb-shelf"
    />
  );
}

function ExtensionRow({
  extension,
  open,
  pinned,
  running,
  count,
  depth = 0,
  tabIndex,
  onToggle,
  onTogglePin,
  onInvoke,
}: {
  extension: SidebarExtension;
  open: boolean;
  pinned: boolean;
  running: boolean;
  count?: number;
  depth?: number;
  tabIndex: number;
  onToggle: () => void;
  onTogglePin: () => void;
  onInvoke: (item: V2ResolvedContribution) => void;
}) {
  const glyph = extensionGlyph(extension.id);
  const shelf = extension.shelf;
  const pinLabel = `${pinned ? "Unpin" : "Pin"} ${extension.name}`;
  const status = [
    running ? "running" : null,
    typeof count === "number" && count > 0 ? String(count) : null,
  ]
    .filter((part): part is string => part !== null)
    .join(", ");
  const rowLabel = status ? `${extension.name}, ${status}` : extension.name;

  // The shelf is a sibling of the row: an open extension and its items read
  // as one block, and the row keeps its own hover/active rules.
  return (
    <>
      <li className="v8sb-row v8sb-ext" data-active={open} data-open={open}>
        <button
          type="button"
          className="v8sb-row-main"
          data-nav
          tabIndex={tabIndex}
          style={depth > 0 ? { paddingLeft: 8 + depth * 12 } : undefined}
          aria-expanded={open}
          aria-label={rowLabel}
          onClick={onToggle}
        >
          <span className="v8sb-icon" aria-hidden>
            {glyph}
          </span>
          <span className="v8sb-name">{extension.name}</span>
          <span className="v8sb-badge">
            {running ? <span className="v8sb-pip" role="img" aria-label="Running" /> : null}
            {typeof count === "number" && count > 0 ? (
              <span className="v8sb-count">{count}</span>
            ) : null}
          </span>
        </button>
        <button
          type="button"
          className="v8sb-pin"
          data-nav
          tabIndex={OFF}
          aria-pressed={pinned}
          aria-label={pinLabel}
          title={pinLabel}
          onClick={onTogglePin}
        >
          <Pin aria-hidden />
        </button>
      </li>
      {open ? (
        <li className="v8sb-nest" data-shelf={shelf ? "true" : undefined}>
          {shelf ? (
            <ExtensionShelfRows shelf={shelf} running={running} />
          ) : (
            <ul className="v8sb-list">
              {extension.contributions.map((item) => (
                <li key={item.key} className="v8sb-row v8sb-item">
                  <button
                    type="button"
                    className="v8sb-row-main"
                    data-nav
                    tabIndex={OFF}
                    title={item.title}
                    onClick={() => onInvoke(item)}
                  >
                    <span className="v8sb-name">{item.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </li>
      ) : null}
    </>
  );
}

function GroupRow({
  label,
  open,
  running,
  count,
  tabIndex,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  running: boolean;
  count: number;
  tabIndex: number;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <>
      <li className="v8sb-row v8sb-group" data-open={open}>
        <button
          type="button"
          className="v8sb-row-main"
          data-nav
          tabIndex={tabIndex}
          aria-expanded={open}
          aria-label={[
            label,
            running ? "running" : null,
            count > 0 ? String(count) : null,
          ]
            .filter((part): part is string => part !== null)
            .join(", ")}
          onClick={onToggle}
        >
          <span className="v8sb-icon" aria-hidden>
            <Shapes />
          </span>
          <span className="v8sb-name">{label}</span>
          <span className="v8sb-badge">
            {running ? <span className="v8sb-pip" role="img" aria-label="Running" /> : null}
            {count > 0 ? <span className="v8sb-count">{count}</span> : null}
          </span>
          <ChevronDown className="v8sb-chev" data-open={open} aria-hidden />
        </button>
      </li>
      {open ? (
        <li className="v8sb-nest" data-group="true">
          <ul className="v8sb-list">{children}</ul>
        </li>
      ) : null}
    </>
  );
}

// --- The column --------------------------------------------------------------

export function V3WorkspaceSidebar({
  currentView,
  organizeTab = "tags",
  selectedCollection,
  libraryCount,
  favoritesCount,
  tagsCount,
  collections,
  hasLibrary,
  scanRunning,
  scanPhase,
  extensions,
  extensionCounts,
  onSelectAll,
  onSelectFavorites,
  onSelectOrganize,
  onSelectCollection,
  onManageCollections,
  onInvokeContribution,
  onManageExtensions,
  onOpenSettings,
  onNavigate,
  resizable,
  className,
}: {
  currentView: LibraryView;
  /** Which Organize list is open; the Tags row is active only on its own. */
  organizeTab?: "tags" | "collections";
  selectedCollection: string | null;
  /** Active files in the index; undefined until settings are loaded. */
  libraryCount?: number;
  favoritesCount: number;
  tagsCount: number;
  collections: CollectionRecord[];
  /** False before the first library folder exists: places only, as in V8. */
  hasLibrary: boolean;
  scanRunning: boolean;
  scanPhase: string;
  /** Extensions with an available `sidebar` contribution, enabled and approved. */
  extensions: SidebarExtension[];
  /** Counts that are already loaded (Sound Shelf items today). */
  extensionCounts?: Record<string, number>;
  onSelectAll: () => void;
  onSelectFavorites: () => void;
  onSelectOrganize: () => void;
  onSelectCollection: (collectionId: string) => void;
  onManageCollections: () => void;
  onInvokeContribution: (item: V2ResolvedContribution) => void;
  onManageExtensions: () => void;
  onOpenSettings: () => void;
  /** Called after every navigation (the mobile surface closes its dialog). */
  onNavigate?: () => void;
  /** Desktop mount: the column owns its width and the resize handle. */
  resizable?: boolean;
  className?: string;
}) {
  const [collectionsOpen, setCollectionsOpen] = useState(true);
  const [sectionOpen, setSectionOpen] = useState(true);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [openExtensionId, setOpenExtensionId] = useState<string | null>(null);
  // Read once per mount. The extension rows only exist once the client
  // catalog has loaded, so the stored list can never change server-rendered
  // markup (the same pattern as zoom and the other renderer preferences).
  const [pinned, setPinned] = useState<string[]>(loadPinnedExtensions);
  const [filter, setFilter] = useState("");

  const running = useV2RunningExtensions(hasLibrary && extensions.length > 0);
  const columnRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [dragging, setDragging] = useState(false);
  const grab = useRef<{ x: number; width: number } | null>(null);

  // The handle captures the pointer, so a drag survives leaving the 6px strip.
  const startDrag = (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    grab.current = { x: event.clientX, width };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: PointerEvent<HTMLSpanElement>) => {
    const origin = grab.current;
    if (!origin) return;
    setWidth(clampWidth(origin.width + (event.clientX - origin.x)));
  };

  const endDrag = (event: PointerEvent<HTMLSpanElement>) => {
    if (!grab.current) return;
    grab.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const resizeByKey = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" ? -WIDTH_STEP : WIDTH_STEP;
    setWidth((current) => clampWidth(current + delta));
  };

  const pinnedExtensions = extensions.filter((extension) => pinned.includes(extension.id));
  const moreExtensions = extensions.filter((extension) => !pinned.includes(extension.id));

  // The column's one filter: places, collections and extensions narrow
  // together. A non-empty filter opens the sections it is searching.
  const needle = filter.trim().toLowerCase();
  const matches = (label: string) =>
    needle.length === 0 || label.toLowerCase().includes(needle);
  const showAllRow = matches("All files");
  const showFavoritesRow = matches("Favorites");
  const showTagsRow = hasLibrary && matches("Tags");
  const visibleCollections = collections.filter(
    (collection) => !collection.isSmart && matches(collection.name),
  );
  const visiblePinned = pinnedExtensions.filter((extension) => matches(extension.name));
  const visibleMore = moreExtensions.filter((extension) => matches(extension.name));
  const showCollections = collectionsOpen || needle.length > 0;
  const showExtensions = sectionOpen || needle.length > 0;
  const showTools = toolsOpen || needle.length > 0;
  const nothingMatched =
    needle.length > 0 &&
    !showAllRow &&
    !showFavoritesRow &&
    !showTagsRow &&
    visibleCollections.length === 0 &&
    visiblePinned.length === 0 &&
    visibleMore.length === 0;

  const activePlaceKey =
    currentView === "favorites"
      ? "favorites"
      : currentView === "organize"
        ? "tags"
        : currentView === "collection" && selectedCollection
          ? `collection:${selectedCollection}`
          : currentView === "all" || currentView === "directory"
            ? "all"
            : null;
  const tabbableKey = activePlaceKey ?? "all";
  const tabIndexFor = (key: string) => (key === tabbableKey ? 0 : OFF);

  const flipExtension = (extensionId: string) =>
    setOpenExtensionId((current) => (current === extensionId ? null : extensionId));

  const handleTogglePin = (extensionId: string) => {
    setPinned((current) => {
      const next = togglePinnedExtension(current, extensionId);
      persistPinnedExtensions(next);
      return next;
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = Array.from(
      columnRef.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? [],
    );
    const index = rows.indexOf(event.target as HTMLElement);
    if (index === -1) return;
    const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  /** Run a navigation action, then let the host surface close itself. */
  const select = (action: () => void) => () => {
    action();
    onNavigate?.();
  };

  const invokeContribution = (item: V2ResolvedContribution) => {
    onInvokeContribution(item);
    onNavigate?.();
  };

  const extensionRow = (extension: SidebarExtension, depth = 0) => (
    <ExtensionRow
      key={extension.id}
      extension={extension}
      open={openExtensionId === extension.id}
      pinned={pinned.includes(extension.id)}
      running={running.has(extension.id)}
      count={extensionCounts?.[extension.id]}
      depth={depth}
      tabIndex={OFF}
      onToggle={() => flipExtension(extension.id)}
      onTogglePin={() => handleTogglePin(extension.id)}
      onInvoke={invokeContribution}
    />
  );

  return (
    <div
      className={cn("v8sb", className)}
      ref={columnRef}
      style={resizable ? { width } : undefined}
      onKeyDown={handleKeyDown}
    >
      <div className="v8sb-filter">
        <TextField
          className="v8sb-filter-field"
          size="md"
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.currentTarget.value)}
          placeholder="Filter inbox"
          aria-label="Filter sidebar"
          icon={<Icon name="search" size={14} />}
        />
        <IconButton
          className="v8sb-filter-add"
          variant="ghost"
          size="sm"
          aria-label="Add extension"
          title="Add extension"
          icon={<Icon name="plus" size={14} />}
          onClick={select(onManageExtensions)}
        />
      </div>

      <nav aria-label="Primary" className="v8sb-top">
        <ul className="v8sb-list">
          {showAllRow ? (
            <PlaceRow
              label="All files"
              icon={Files}
              count={libraryCount}
              live={scanRunning ? `Scanning · ${scanPhase}` : undefined}
              active={currentView === "all" || currentView === "directory"}
              tabIndex={tabIndexFor("all")}
              onSelect={select(onSelectAll)}
            />
          ) : null}
          {showFavoritesRow ? (
            <PlaceRow
              label="Favorites"
              icon={Heart}
              count={favoritesCount}
              active={currentView === "favorites"}
              tabIndex={tabIndexFor("favorites")}
              onSelect={select(onSelectFavorites)}
            />
          ) : null}
          {showTagsRow ? (
            <PlaceRow
              label="Tags"
              icon={Tag}
              count={tagsCount}
              active={currentView === "organize" && organizeTab === "tags"}
              tabIndex={tabIndexFor("tags")}
              onSelect={select(onSelectOrganize)}
            />
          ) : null}
        </ul>

        {hasLibrary ? (
          <section className="v8sb-section" aria-label="Collections">
            <SectionHead
              label="Collections"
              open={showCollections}
              manageLabel="Manage collections"
              tabIndex={OFF}
              onToggle={() => setCollectionsOpen((open) => !open)}
              onManage={select(onManageCollections)}
            />
            {showCollections && visibleCollections.length > 0 ? (
              <ul className="v8sb-list">
                {visibleCollections.map((collection) => {
                  const key = `collection:${collection.id}`;
                  return (
                    <PlaceRow
                      key={key}
                      label={collection.name}
                      icon={Folder}
                      tint={collection.color}
                      count={collection.fileCount}
                      active={currentView === "collection" && selectedCollection === collection.id}
                      tabIndex={tabIndexFor(key)}
                      onSelect={select(() => onSelectCollection(collection.id))}
                    />
                  );
                })}
              </ul>
            ) : null}
          </section>
        ) : null}

        {nothingMatched ? (
          <p className="v8sb-empty">No matches</p>
        ) : null}
      </nav>

      {hasLibrary ? (
        <section className="v8sb-base" aria-label="Extensions">
          <SectionHead
            label="Extensions"
            open={showExtensions}
            manageLabel="Manage extensions"
            tabIndex={OFF}
            onToggle={() => setSectionOpen((open) => !open)}
            onManage={select(onManageExtensions)}
          />
          {showExtensions && (visiblePinned.length > 0 || visibleMore.length > 0) ? (
            <ul className="v8sb-list">
              {visiblePinned.map((extension) => extensionRow(extension))}
              {visibleMore.length > 0 ? (
                <GroupRow
                  label="More tools"
                  open={showTools}
                  count={showTools ? 0 : visibleMore.length}
                  running={!showTools && visibleMore.some((entry) => running.has(entry.id))}
                  tabIndex={OFF}
                  onToggle={() => setToolsOpen((open) => !open)}
                >
                  {visibleMore.map((extension) => extensionRow(extension, 1))}
                </GroupRow>
              ) : null}
            </ul>
          ) : null}
        </section>
      ) : null}

      <footer className="v8sb-foot">
        <button
          type="button"
          className="v8sb-foot-btn"
          data-nav
          tabIndex={OFF}
          aria-label="Settings"
          title="Settings  Ctrl+,"
          onClick={select(onOpenSettings)}
        >
          <Settings aria-hidden />
        </button>
      </footer>

      {resizable ? (
        <span
          className="v8sb-resize"
          data-dragging={dragging ? "true" : undefined}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={resizeByKey}
        />
      ) : null}
    </div>
  );
}
