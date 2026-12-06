"use client";

// PROTOTYPE ONLY â€” `/p/foleyard/v9-1-settings`, the library list.
//
// The same list as v8-redesign's `library-table.tsx`, drawn with dotlight. Its
// shape is v8's: the scope and its count lead, the search field says what it
// matches, density and folders sit beside it, the columns sort, every row is
// lead (play) · name · clip · tags · format · length, and the tail of the name
// carries Missing / Duplicate plus the favorite and shelf actions. Clicking
// picks, Ctrl- and Shift-click select ranges, right-click opens the row menu,
// a row drags out, and the playing row shows where the transport is.
//
// What dotlight changes is the material: a raised Card holds the pane, the
// search is a TextField, density is a SegmentedControl, folders are List rows
// over a 28px strip of muted column labels, and each row's sound is a DotChart
// over the file's peaks, in the folder's palette name, in blue while it plays.
// Files with no peaks fall back to a profile seeded from their id.

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  Badge,
  Button,
  Card,
  DotChart,
  DotProgress,
  Icon,
  IconButton,
  List,
  ListItem,
  SegmentedControl,
  Text,
  TextField,
  type SegmentOption,
} from "@/components/dotlight";

/**
 * Folder browsing, as the real table has it (`file-table/breadcrumb-bar.tsx`,
 * `directory-row.tsx`): a Library â€º root â€º folder breadcrumb with a back
 * button, directory rows above the files of the current folder, and a
 * folder context menu. Search shows flat results and hides the breadcrumb.
 */
export type DirEntry = { key: string; name: string; count: number };
export type Browse = {
  on: boolean;
  onToggle: () => void;
  crumbs: { label: string; key: string | null }[];
  dirs: DirEntry[];
  onOpen: (key: string | null) => void;
  onBack: () => void;
  onDirMenu: (key: string, x: number, y: number) => void;
};

import { formatClock, type Asset } from "../v3-redesign/fixtures";
import type { AssetMods } from "../v3-redesign/use-inbox";
import { isFavorite, isOnShelf, tagsFor } from "../v3-redesign/use-inbox";
import type { Density } from "../v3-redesign/components/library-table";
import { assetColour, badgeColour, ORIGIN_LABEL } from "./tag-colour";

export type SortKey = "filename" | "format" | "duration";
export type Sort = { key: SortKey; dir: "asc" | "desc" };

export function sortAssets(assets: Asset[], sort: Sort): Asset[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...assets].sort((a, b) => {
    if (sort.key === "filename") return sign * a.filename.localeCompare(b.filename);
    if (sort.key === "format") {
      return sign * a.format.localeCompare(b.format) || a.filename.localeCompare(b.filename);
    }
    return sign * (a.durationSec - b.durationSec) || a.filename.localeCompare(b.filename);
  });
}

// --- Dotlight dressing ------------------------------------------------------

const DENSITIES: readonly SegmentOption<Density>[] = [
  { value: "comfortable", label: "Comfortable" },
  { value: "dense", label: "Compact" },
];

// The folder's colour, chosen from the kit's palette names rather than stored
/** A deterministic fallback for a file whose peaks never arrived. */
function seededPeaks(id: string, count = 96): number[] {
  let state = 0;
  for (let index = 0; index < id.length; index += 1) {
    state = (state * 31 + id.charCodeAt(index)) >>> 0;
  }
  const out: number[] = [];
  for (let index = 0; index < count; index += 1) {
    state = (state * 16807) % 2147483647;
    const swell = 0.4 + 0.6 * Math.abs(Math.sin(index / 6.5 + state % 7));
    out.push(Math.min(1, 0.06 + ((state % 1000) / 1000) * 0.62 * swell));
  }
  return out;
}

/** The file's shape at the width of its cell: the loudest peak of each slice. */
function clipOf(asset: Asset, bars: number): number[] {
  const peaks = asset.peaks.length > 0 ? asset.peaks : seededPeaks(asset.id);
  if (peaks.length <= bars) return peaks;
  const bucket = peaks.length / bars;
  const out: number[] = [];
  for (let index = 0; index < bars; index += 1) {
    const start = Math.floor(index * bucket);
    const end = Math.max(start + 1, Math.floor((index + 1) * bucket));
    let loudest = 0;
    for (let step = start; step < end; step += 1) {
      loudest = Math.max(loudest, peaks[step] ?? 0);
    }
    out.push(loudest);
  }
  return out;
}

/** The part of the filename the search matched, so it can be picked out. */
function marked(text: string, needle: string): ReactNode {
  if (!needle) return text;
  const at = text.toLowerCase().indexOf(needle);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="v8d-tbl__mark">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

// The kit has no heart, bookmark or arrow-left, so those three are drawn here.
function Heart() {
  return (
    <svg className="v8d-tbl__glyph" viewBox="0 0 16 16" width="13" height="13" aria-hidden>
      <path
        d="M8 13.3C5.6 11.7 2.6 9.4 2.6 6.3a2.9 2.9 0 0 1 5.4-1.5 2.9 2.9 0 0 1 5.4 1.5c0 3.1-3 5.4-5.4 7Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Bookmark() {
  return (
    <svg className="v8d-tbl__glyph" viewBox="0 0 16 16" width="13" height="13" aria-hidden>
      <path
        d="M4.4 2.4h7.2v11.2L8 10.4l-3.6 3.2Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SortHead({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: SortKey;
  sort: Sort;
  onSort: (next: Sort) => void;
}) {
  const on = sort.key === column;
  return (
    <Button
      className="v8d-tbl__sort"
      variant="ghost"
      size="sm"
      data-on={on}
      aria-label={`Sort by ${label.toLowerCase()}`}
      iconRight={
        on ? (
          <Icon
            name="chevron-down"
            size={11}
            style={sort.dir === "asc" ? { transform: "rotate(180deg)" } : undefined}
          />
        ) : undefined
      }
      onClick={() => onSort({ key: column, dir: on && sort.dir === "asc" ? "desc" : "asc" })}
    >
      {label}
    </Button>
  );
}

export function LibraryTable({
  title,
  assets,
  total,
  mods,
  query,
  onQuery,
  density,
  onDensity,
  selectedId,
  onSelect,
  onAudition,
  playingId,
  compact,
  sort,
  onSort,
  picked,
  onPick,
  missing,
  onMenu,
  browse,
  flagDuplicates,
  onFavorite,
  onShelf,
  progress,
  onScrub,
  tagColours,
  onLoadMore,
}: {
  browse?: Browse;
  title: string;
  assets: Asset[];
  /** The scope's whole population when only a page is loaded. */
  total?: number;
  mods: Record<string, AssetMods>;
  query: string;
  onQuery: (value: string) => void;
  density: Density;
  onDensity: (density: Density) => void;
  selectedId: string | null;
  onSelect: (assetId: string) => void;
  onAudition: (assetId: string) => void;
  playingId: string | null;
  compact: boolean;
  sort: Sort;
  onSort: (next: Sort) => void;
  picked: string[];
  onPick: (assetId: string, mode: "toggle" | "range") => void;
  missing: string[];
  onMenu: (assetId: string, x: number, y: number) => void;
  /** Folder Janitor is on: a duplicate says so in its row. */
  flagDuplicates: boolean;
  onFavorite: (assetId: string) => void;
  /** Absent while Sound Shelf is off. */
  onShelf?: (assetId: string) => void;
  /** Where the transport is, as a fraction of the file it has loaded. */
  progress: { id: string; fraction: number } | null;
  /** Audition this file from a point on its waveform. */
  onScrub: (assetId: string, fraction: number) => void;
  /** The colour each tag was given in Organize; unset means neutral. */
  tagColours: Map<string, string | null>;
  /** Read the next page when the scroll reaches the end of this one. */
  onLoadMore?: () => void;
}) {
  const open = (event: MouseEvent, id: string) => {
    if (event.ctrlKey || event.metaKey) onPick(id, "toggle");
    else if (event.shiftKey) onPick(id, "range");
    else onSelect(id);
  };
  const dense = density === "dense";
  const field = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLowerCase();
  const folders = browse?.on && !query ? browse : null;
  // A folder level with nothing but folders in it shows the folders alone: the
  // file columns have no files to name.
  const onlyFolders = Boolean(folders && folders.dirs.length > 0 && assets.length === 0);
  const bars = compact ? 28 : 46;

  // --- Windowing -----------------------------------------------------------
  // The table keeps its full scroll height with spacer rows, but only the
  // rows in and around the viewport are real DOM. The 40px row + 4px
  // border-spacing stride matches the v8 table's virtualizer exactly.
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [rowWindow, setRowWindow] = useState(() => ({
    start: 0,
    end: Math.min(assets.length, 40),
  }));
  const stride = dense ? 36 : 44;
  const columns = compact ? 5 : 6;

  const measure = () => {
    const scroll = scrollRef.current;
    const table = tableRef.current;
    if (!scroll || !table) return;
    const head = table.tHead?.offsetHeight ?? 28;
    const scrollRect = scroll.getBoundingClientRect();
    const tableTop =
      table.getBoundingClientRect().top - scrollRect.top + scroll.scrollTop;
    const bodyTop = tableTop + head;
    const first = Math.max(
      0,
      Math.min(
        assets.length,
        Math.floor((scroll.scrollTop - bodyTop) / stride) - 6,
      ),
    );
    const last = Math.max(
      first,
      Math.min(
        assets.length,
        Math.ceil((scroll.scrollTop + scroll.clientHeight - bodyTop) / stride) + 6,
      ),
    );
    setRowWindow((current) =>
      current.start === first && current.end === last
        ? current
        : { start: first, end: Math.max(first, last) },
    );
  };

  useEffect(() => {
    measure();
    const scroll = scrollRef.current;
    if (!scroll || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(scroll);
    return () => observer.disconnect();
    // Re-measure when the list or its geometry changes.
  }, [assets.length, dense, compact]);

  // A new scope or a new query is a new list: start at its top.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    setRowWindow({ start: 0, end: Math.min(assets.length, 40) });
  }, [query, title]);

  const scrollFrame = useRef(0);
  useEffect(
    () => () => {
      if (scrollFrame.current) cancelAnimationFrame(scrollFrame.current);
    },
    [],
  );
  const onScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    if (scrollFrame.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = 0;
      measure();
      if (
        element.scrollHeight - element.scrollTop - element.clientHeight <
        700
      ) {
        onLoadMore?.();
      }
    });
  };

  const visibleAssets = assets.slice(rowWindow.start, rowWindow.end);
  const topPad =
    rowWindow.start > 0
      ? Math.max(0, rowWindow.start * stride - 4)
      : 0;
  const bottomPad =
    rowWindow.end < assets.length
      ? Math.max(0, (assets.length - rowWindow.end) * stride - 4)
      : 0;

  // ListItem owns its own button, so a right-click on a folder is resolved by
  // the row's position in the list rather than by a handler of its own.
  const dirMenu = (event: MouseEvent<HTMLUListElement>) => {
    if (!folders) return;
    const row = (event.target as HTMLElement).closest("li");
    if (!row) return;
    const dir = folders.dirs[Array.from(event.currentTarget.children).indexOf(row)];
    if (!dir) return;
    event.preventDefault();
    folders.onDirMenu(dir.key, event.clientX, event.clientY);
  };

  return (
    <Card
      variant="raised"
      className="v8d-tbl"
      data-density={density}
      data-compact={compact ? "true" : undefined}
    >
      <header className="v8d-tbl__head">
        <Text
          as="h2"
          className="v8d-tbl__scope"
          size="lg"
          weight="semibold"
          tone="primary"
          truncate
        >
          {title}
        </Text>
        {assets.length > 0 ? (
          <Text size="sm" tone="muted" mono numeric className="v8d-tbl__count">
            {total ?? assets.length}
          </Text>
        ) : null}
        <TextField
          ref={field}
          className="v8d-tbl__search"
          size="md"
          value={query}
          onChange={(event) => onQuery(event.currentTarget.value)}
          placeholder="Search by name, folder or tag"
          aria-label="Search library"
          icon={<Icon name="search" size={14} />}
          trailing={
            query ? (
              <IconButton
                className="v8d-tbl__clear"
                variant="ghost"
                size="sm"
                aria-label="Clear search"
                icon={<Icon name="x" size={12} />}
                onClick={() => {
                  onQuery("");
                  field.current?.focus();
                }}
              />
            ) : undefined
          }
        />
        {browse ? (
          <IconButton
            className="v8d-tbl__browse"
            variant="ghost"
            size="sm"
            aria-pressed={browse.on}
            data-tip={browse.on ? "Show all files" : "Browse folders"}
            aria-label={browse.on ? "Show all files" : "Browse folders"}
            icon={<Icon name="folder" size={14} />}
            onClick={browse.onToggle}
          />
        ) : null}
        <SegmentedControl
          size="sm"
          aria-label="Row density"
          options={DENSITIES}
          value={density}
          onChange={onDensity}
        />
      </header>

      {folders ? (
        <div className="v8d-tbl__crumbs">
          <IconButton
            className="v8d-tbl__back"
            variant="ghost"
            size="sm"
            aria-label="Go back"
            disabled={folders.crumbs.length <= 1}
            icon={
              <Icon
                name="chevron-right"
                size={13}
                style={{ transform: "rotate(180deg)" }}
              />
            }
            onClick={folders.onBack}
          />
          <nav className="v8d-tbl__trail" aria-label="Breadcrumb">
            {folders.crumbs.map((crumb, index) => (
              <span key={crumb.key ?? "library"} className="v8d-tbl__crumbwrap">
                {index > 0 ? (
                  <Icon name="chevron-right" size={11} className="v8d-tbl__sep" />
                ) : null}
                <Button
                  className="v8d-tbl__crumb"
                  variant="ghost"
                  size="sm"
                  aria-current={index === folders.crumbs.length - 1 ? "location" : undefined}
                  onClick={() => folders.onOpen(crumb.key)}
                >
                  {crumb.label}
                </Button>
              </span>
            ))}
          </nav>
        </div>
      ) : null}

      <div className="v8d-tbl__scroll" ref={scrollRef} onScroll={onScroll}>
        {folders && folders.dirs.length > 0 ? (
          <List className="v8d-tbl__dirs" aria-label="Folders" onContextMenu={dirMenu}>
            {folders.dirs.map((dir) => (
              <ListItem
                key={dir.key}
                className="v8d-tbl__dir"
                icon={<Icon name="folder" size={13} />}
                label={dir.name}
                description={
                  <Text size="xs" tone="muted" mono numeric>
                    {dir.count} {dir.count === 1 ? "sound" : "sounds"}
                  </Text>
                }
                trailing={<Icon name="chevron-right" size={12} />}
                onClick={() => folders.onOpen(dir.key)}
              />
            ))}
          </List>
        ) : null}

        <table ref={tableRef} className="v8d-tbl__table" hidden={onlyFolders}>
          <thead>
            <tr>
              <th scope="col" className="v8d-tbl__c-play">
                <span className="v8d-tbl__sr">Audition</span>
              </th>
              <th scope="col" className="v8d-tbl__c-name">
                <SortHead label="Name" column="filename" sort={sort} onSort={onSort} />
              </th>
              <th scope="col" className="v8d-tbl__c-clip">
                <span className="v8d-tbl__sr">Waveform</span>
              </th>
              {compact ? null : (
                <th scope="col" className="v8d-tbl__c-tags">
                  <Text size="xs" tone="muted">
                    Tags
                  </Text>
                </th>
              )}
              <th scope="col" className="v8d-tbl__c-format">
                <SortHead label="Format" column="format" sort={sort} onSort={onSort} />
              </th>
              <th scope="col" className="v8d-tbl__c-time">
                <SortHead label="Length" column="duration" sort={sort} onSort={onSort} />
              </th>
            </tr>
          </thead>
          <tbody>
            {topPad > 0 ? (
              <tr aria-hidden className="v8d-tbl__spacer">
                <td colSpan={columns} style={{ height: topPad }} />
              </tr>
            ) : null}
            {visibleAssets.map((asset) => {
              const modsFor = mods[asset.id];
              const tags = tagsFor(asset, modsFor);
              const selected = selectedId === asset.id;
              const playing = playingId === asset.id;
              const gone = missing.includes(asset.id);
              const favorite = isFavorite(asset, modsFor);
              const shelved = isOnShelf(asset, modsFor);
              const at = progress?.id === asset.id ? progress.fraction : 0;
              // One colour per sound, from its tag, on every surface.
              const colour = assetColour(tags, tagColours);
              // Pin the final digit-bearing token (`bpm-01`) so a truncated
              // duplicate still says which take it is.
              const display = asset.displayName ?? asset.filename;
              const lastSpace = display.lastIndexOf(" ");
              const lastWord = lastSpace > 0 ? display.slice(lastSpace + 1) : "";
              const pinTail =
                display.length > 36 &&
                lastWord.length <= 20 &&
                /\d/.test(lastWord);
              const head = pinTail ? display.slice(0, lastSpace) : display;
              const tail = pinTail ? lastWord : "";
              const status = gone
                ? { tone: "red" as const, label: "Missing" }
                : flagDuplicates && asset.duplicateOf
                  ? { tone: "yellow" as const, label: "Duplicate" }
                  : null;
              return (
                <tr
                  key={asset.id}
                  data-selected={selected ? "true" : "false"}
                  data-picked={picked.includes(asset.id) ? "true" : undefined}
                  data-missing={gone ? "true" : undefined}
                  data-playing={playing ? "true" : undefined}
                  draggable={!gone}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "copy";
                    event.dataTransfer.setData(
                      "text/plain",
                      `D:/Sound Library/${asset.folder}/${asset.filename}`,
                    );
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    onMenu(asset.id, event.clientX, event.clientY);
                  }}
                >
                  <td className="v8d-tbl__c-play">
                    <IconButton
                      className="v8d-tbl__play"
                      variant="ghost"
                      size="sm"
                      disabled={gone}
                      aria-label={playing ? `Stop ${asset.filename}` : `Audition ${asset.filename}`}
                      icon={
                        <Icon
                          name={playing ? "pause" : "play"}
                          size={11}
                          color={playing ? "blue" : undefined}
                        />
                      }
                      onClick={() => onAudition(asset.id)}
                    />
                  </td>
                  <th scope="row" className="v8d-tbl__c-name">
                    <div className="v8d-tbl__row">
                      <button
                        type="button"
                        className="v8d-tbl__open"
                        onClick={(event) => open(event, asset.id)}
                        data-tip={asset.filename}
                      >
                        <span className="v8d-tbl__title">
                          <Text as="span" size="md" weight="semibold" tone="primary" truncate>
                            {marked(head, needle)}
                          </Text>
                          {tail ? (
                            <Text
                              as="span"
                              size="md"
                              weight="semibold"
                              tone="primary"
                              className="v8d-tbl__title-tail"
                            >
                              {marked(tail, needle)}
                            </Text>
                          ) : null}
                          {status ? (
                            <Badge color={status.tone} variant="outline" dot>
                              {status.label}
                            </Badge>
                          ) : null}
                        </span>
                        {dense ? null : (
                          <span className="v8d-tbl__meta">
                            <Text as="span" size="xs" tone="faint" mono truncate>
                              {asset.folderLabel ?? asset.folder}
                            </Text>
                            <Text as="span" size="xs" tone="faint">
                              ·
                            </Text>
                            <Text as="span" size="xs" tone="faint">
                              {asset.addedLabel}
                            </Text>
                          </span>
                        )}
                      </button>
                      <span className="v8d-tbl__pins">
                        <IconButton
                          className="v8d-tbl__pin"
                          variant="ghost"
                          size="sm"
                          aria-pressed={favorite}
                          aria-label={`Favorite ${asset.filename}`}
                          data-tip="Favorite"
                          icon={<Heart />}
                          onClick={() => onFavorite(asset.id)}
                        />
                        {onShelf ? (
                          <IconButton
                            className="v8d-tbl__pin"
                            variant="ghost"
                            size="sm"
                            aria-pressed={shelved}
                            aria-label={`Sound Shelf ${asset.filename}`}
                            data-tip="Sound Shelf"
                            icon={<Bookmark />}
                            onClick={() => onShelf(asset.id)}
                          />
                        ) : null}
                      </span>
                    </div>
                  </th>
                  <td className="v8d-tbl__c-clip">
                    <div className="v8d-tbl__clipbox">
                      <div className="v8d-tbl__clip" aria-hidden>
                        <DotChart
                          data={clipOf(asset, bars)}
                          color={colour}
                          height={dense ? 16 : 24}
                          dot={2}
                          gap={1.4}
                          glow={playing ? 1 : 0}
                          focus={null}
                        />
                      </div>
                      {gone ? null : (
                        <input
                          className="v8d-tbl__scrub"
                          type="range"
                          min={0}
                          max={1000}
                          step={4}
                          value={Math.round(at * 1000)}
                          aria-label={`Audition ${asset.filename} from a point`}
                          aria-valuetext={`${formatClock(at * asset.durationSec)} of ${formatClock(
                            asset.durationSec,
                          )}`}
                          onChange={(event) => onScrub(asset.id, Number(event.target.value) / 1000)}
                        />
                      )}
                      <div className="v8d-tbl__line">
                        {playing ? (
                          <DotProgress
                            value={at}
                            color="blue"
                            height={3}
                            aria-label={`${asset.filename} playing`}
                          />
                        ) : null}
                      </div>
                    </div>
                  </td>
                  {compact ? null : (
                    <td className="v8d-tbl__c-tags">
                      {tags.length === 0 ? null : (
                        <span className="v8d-tbl__tags">
                          {tags.slice(0, 2).map((tag) => (
                            <Badge
                              key={`${tag.name}-${tag.origin}`}
                              color={badgeColour(tagColours.get(tag.name) ?? null)}
                              variant="outline"
                              dot
                              data-tip={ORIGIN_LABEL[tag.origin] ?? tag.origin}
                            >
                              {tag.name}
                            </Badge>
                          ))}
                          {tags.length > 2 ? (
                            <Text
                              size="xs"
                              tone="muted"
                              mono
                              numeric
                              data-tip={tags
                                .slice(2)
                                .map((tag) => tag.name)
                                .join(", ")}
                            >
                              +{tags.length - 2}
                            </Text>
                          ) : null}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="v8d-tbl__c-format">
                    <Text size="xs" tone="faint" mono>
                      {asset.format}
                    </Text>
                  </td>
                  <td className="v8d-tbl__c-time">
                    <Text size="sm" tone="secondary" mono numeric>
                      {formatClock(asset.durationSec)}
                    </Text>
                  </td>
                </tr>
              );
            })}
            {bottomPad > 0 ? (
              <tr aria-hidden className="v8d-tbl__spacer">
                <td colSpan={columns} style={{ height: bottomPad }} />
              </tr>
            ) : null}
          </tbody>
        </table>

        {assets.length === 0 && !onlyFolders ? (
          <div className="v8d-tbl__empty">
            <Text size="sm" tone="muted">
              {query ? "Nothing matches that search." : "Nothing here yet."}
            </Text>
            {query ? (
              <Button variant="ghost" size="sm" onClick={() => onQuery("")}>
                Clear search
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}


