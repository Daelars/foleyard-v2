"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`, the column's parts.
//
// v7 C's one column: places on top, work sunk to the base, one tab stop, the
// arrows walk it. What this file owns is everything a place, a section head, an
// Auto Tag row and the file's opened proposals are made of; `inbox.tsx`
// composes them into the column.
//
// The reading of v8 is unchanged:
//
//   - Places are All files, Favorites, Tags and the Collections' rows. Library
//     folders are configured in Settings, as in the app, and never listed here.
//   - Tags and the Collections head open Organize in the main area; nothing
//     about managing lives in the column.
//   - Auto Tag rows state why they are here (Duplicate → Suggested N →
//     Untagged, derived by `fileStatus`), and the row's yes and no sit in its
//     own tail. Opened, the proposals are the row's body, weakest first.
//   - Before the library has a folder (`empty`), the column is just its places.
//
// Surface: 40px rows on `.dl-list__row`, a 32px head that is a quiet 11.5px
// muted label plus its caret and a hairline (`Divider`), counts in mono at
// `--dl-text-4`, statuses as `Badge`, confidence as `DotMeter`, artwork as a
// dot seam (`AssetGlyph`). A collection carries its colour as a 6px swatch.

import type { CSSProperties } from "react";
import { Badge, DotMeter, Icon, IconButton, Text, cx } from "@/components/dotlight";
import type { ColorValue, IconName } from "@/components/dotlight";

import { filterAssets } from "../v3-redesign/components/library-sidebar";
import { COLLECTIONS, type Asset } from "../v3-redesign/fixtures";
import type { AssetMods } from "../v3-redesign/use-inbox";
import { statusOf } from "../v6-redesign/tag-column";
import { acceptPending, weakestFirst } from "../v6-redesign/dropdown/column";
import { pendingCount, type TagFile, type TagRunApi } from "../sidebar/auto-tag/tag-model";
import { cap } from "../sidebar-v7/shell";
import { SMART_COLLECTIONS } from "../v8-redesign/extensions";
import { AssetGlyph, TONE_COLOR, type Tone } from "./shelves";

const OFF = -1;

export type Main = "library" | "tag" | "organize";

// --- Places ----------------------------------------------------------------

export function labelOf(scope: string): string {
  if (scope === "all") return "All files";
  if (scope === "favorites") return "Favorites";
  if (scope === "shelf") return "Shelf";
  if (scope.startsWith("collection:")) {
    const id = scope.slice("collection:".length);
    return COLLECTIONS.find((item) => item.id === id)?.name ?? "Collection";
  }
  if (scope.startsWith("smart:")) {
    const id = scope.slice("smart:".length);
    return SMART_COLLECTIONS.find((item) => item.id === id)?.name ?? "Collection";
  }
  return "All files";
}

/** A smart collection is a saved query; everything else is the v3 filter. */
export function assetsFor(
  assets: Asset[],
  mods: Record<string, AssetMods>,
  scope: string,
): Asset[] {
  if (!scope.startsWith("smart:")) return filterAssets(assets, mods, scope);
  const smart = SMART_COLLECTIONS.find((item) => `smart:${item.id}` === scope);
  if (!smart) return [];
  return assets.filter((asset) => asset.filename.includes(smart.query));
}

// --- Glyphs the kit does not carry -----------------------------------------

/** A place's glyph: a dotlight icon, or one of the two marks it lacks. */
export type PlaceGlyph = IconName | "heart" | "tag";

function HeartMark() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M8 13.2C8 13.2 2 9.7 2 6a3.1 3.1 0 0 1 6-1.3A3.1 3.1 0 0 1 14 6c0 3.7-6 7.2-6 7.2Z" strokeLinejoin="round" />
    </svg>
  );
}

function TagMark() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M8.7 2H14v5.3l-6.2 6.2L2.5 8.2Z" strokeLinejoin="round" />
      <circle cx="11" cy="5" r="1.1" />
    </svg>
  );
}

function PlaceIcon({ name }: { name: PlaceGlyph }) {
  if (name === "heart") return <HeartMark />;
  if (name === "tag") return <TagMark />;
  return <Icon name={name} size={15} />;
}

/** Organize's eight swatch colours, read as dotlight's nine names. */
const SWATCH_TONE: Record<string, string> = {
  "#f0503c": "red",
  "#d9a27f": "orange",
  "#e5c07b": "yellow",
  "#4fc47d": "green",
  "#5fb3b3": "teal",
  "#8fb8e0": "blue",
  "#a78bfa": "violet",
  "#d68fb8": "pink",
};

const swatchOf = (color: string | null | undefined) =>
  (color && SWATCH_TONE[color.toLowerCase()]) || "slate";

// --- Row parts -------------------------------------------------------------

export function PlaceRow({
  label,
  icon,
  count,
  live,
  active,
  onSelect,
  tabIndex = OFF,
  dim,
  tint,
}: {
  label: string;
  icon: PlaceGlyph;
  count?: number;
  /** A job working on this place: the badge takes the count's slot. */
  live?: string;
  active: boolean;
  onSelect: () => void;
  tabIndex?: number;
  dim?: boolean;
  /** A collection's colour, carried by its 6px swatch. */
  tint?: string | null;
}) {
  return (
    <li
      className={cx("dl-list__item", "v8d-col-item", active && "is-focus")}
      data-dim={dim ? "true" : undefined}
    >
      <button
        type="button"
        className="dl-list__row v8d-col-row"
        data-nav
        tabIndex={tabIndex}
        aria-current={active ? "true" : undefined}
        onClick={onSelect}
      >
        <span className="v8d-col-slot" aria-hidden>
          {tint ? (
            <span
              className="dl-legend__swatch v8d-col-swatch"
              style={{ "--dl-c": `var(--dl-${swatchOf(tint)})` } as CSSProperties}
            />
          ) : (
            <PlaceIcon name={icon} />
          )}
        </span>
        <Text size="md" truncate tone={active ? "primary" : "secondary"} className="v8d-col-name">
          {label}
        </Text>
        {live ? (
          <Badge color="yellow" dot pulse>
            {live}
          </Badge>
        ) : count === undefined ? null : (
          <Text size="xs" mono numeric tone="faint">
            {cap(count)}
          </Text>
        )}
      </button>
    </li>
  );
}

/** The status word a closed Auto Tag row states, and the tone it is said in. */
export function fileStatus(file: TagFile): { tone: Tone; label: string } | null {
  if (file.asset.duplicateOf) return { tone: "warn", label: "Duplicate" };
  const base = statusOf(file);
  if (!base) return null;
  const pending = pendingCount(file);
  // Blue is the app's one selection colour; a suggestion is the quietest thing
  // in the column, not the brightest.
  if (pending > 0) return { tone: "muted", label: `Suggested ${pending}` };
  return { tone: "muted", label: base.label };
}

/** The confidence band v6 coloured: a strong match green, a guess slate. */
const bandColor = (confidence: number) =>
  confidence >= 0.85 ? "green" : confidence >= 0.6 ? "yellow" : "slate";

/**
 * The opened file's proposals. v8 drew each as a 24px bar; dotlight draws the
 * reading as `DotMeter` and keeps ✓ / ✗ on the reading's own line, weakest
 * first — the ones worth reading are at the top.
 */
export function TagDetail({
  run,
  file,
  proposals,
}: {
  run: TagRunApi;
  file: TagFile;
  proposals: TagFile["proposals"];
}) {
  return (
    <ul className="v8d-col-lines">
      {proposals.map((proposal) => (
        <li key={proposal.id} className="v8d-col-prop" data-decision={proposal.decision}>
          <span className="v8d-col-prop-top">
            <Text
              size="sm"
              truncate
              tone={proposal.decision === "pending" ? "secondary" : "faint"}
              className="v8d-col-name"
            >
              {proposal.name}
            </Text>
            <Text size="xs" mono numeric tone="faint">
              {proposal.confidence.toFixed(2)}
            </Text>
            <span className="v8d-col-prop-acts">
              <IconButton
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Accept ${proposal.name}`}
                icon={<Icon name="check" size={13} />}
                onClick={() => run.acceptTag(file.key, proposal.id)}
              />
              <IconButton
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Reject ${proposal.name}`}
                icon={<Icon name="x" size={13} />}
                onClick={() => run.rejectTag(file.key, proposal.id)}
              />
            </span>
          </span>
          <span className="v8d-col-prop-bar">
            <DotMeter
              value={proposal.confidence}
              color={bandColor(proposal.confidence)}
              width="100%"
              aria-label={`${proposal.name} confidence`}
            />
          </span>
        </li>
      ))}
      {proposals.length === 0 ? (
        <li className="v8d-col-prop">
          <Text size="sm" tone="faint">
            No proposals for this file.
          </Text>
        </li>
      ) : null}
    </ul>
  );
}

/** v6 dropdown A in v7's row: the ✓ is in the head line while the row is open. */
export function TagRow({
  run,
  file,
  open,
  colour,
  onOpen,
}: {
  run: TagRunApi;
  file: TagFile;
  open: boolean;
  /** The file's colour, from its tags. */
  colour: ColorValue;
  onOpen: () => void;
}) {
  const status = fileStatus(file);
  const focused = run.focusKey === file.key;
  const pending = pendingCount(file);
  const showAccept = !open || pending > 0;

  return (
    <li
      className={cx("dl-list__item", "v8d-col-item", focused && !open && "is-focus")}
      data-open={open ? "true" : undefined}
      data-active={focused ? "true" : undefined}
    >
      <button
        type="button"
        className="dl-list__row v8d-col-row"
        data-nav
        tabIndex={OFF}
        aria-current={focused ? "true" : undefined}
        aria-expanded={open}
        onClick={onOpen}
      >
        <AssetGlyph asset={file.asset} colour={colour} />
        <Text size="md" truncate tone={focused || open ? "primary" : "secondary"} className="v8d-col-name">
          {file.asset.filename}
        </Text>
        {open || !status ? null : (
          <span className="v8d-col-tail">
            <Badge color={TONE_COLOR[status.tone]} variant={status.tone === "muted" ? "outline" : "soft"}>
              {status.label}
            </Badge>
          </span>
        )}
      </button>

      <span className="v8d-col-acts">
        {showAccept ? (
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`Accept ${file.asset.filename}`}
            data-tip={open ? "Accept every tag still pending" : "Accept every tag"}
            icon={<Icon name="check" size={14} />}
            onClick={() => (open ? acceptPending(run, file) : run.acceptFile(file.key))}
          />
        ) : null}
        <IconButton
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`Reject ${file.asset.filename}`}
          data-tip="Reject every tag"
          icon={<Icon name="x" size={14} />}
          onClick={() => run.skipFile(file.key)}
        />
      </span>

      {open ? <TagDetail run={run} file={file} proposals={weakestFirst(file)} /> : null}
    </li>
  );
}

/** The section head, with its own action: the label toggles, the action adds. */
export function SectionHead({
  label,
  open,
  onToggle,
  onAdd,
  addLabel = "Manage",
  addIcon = "plus",
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  onAdd: () => void;
  addLabel?: string;
  addIcon?: IconName;
}) {
  return (
    <div className="v8d-col-section">
      <button
        type="button"
        className="dl-list__row v8d-col-head"
        data-nav
        tabIndex={OFF}
        aria-expanded={open}
        onClick={onToggle}
      >
        <Text size="xs" weight="medium" truncate tone="muted" className="v8d-col-head-label">
          {label}
        </Text>
        <span className="dl-divider v8d-col-rule" aria-hidden />
        <Icon
          name="chevron-down"
          size={12}
          className="v8d-col-chev"
          style={{ transform: open ? undefined : "rotate(-90deg)" }}
        />
      </button>
      <IconButton
        type="button"
        size="sm"
        variant="ghost"
        aria-label={addLabel}
        data-tip={addLabel}
        icon={<Icon name={addIcon} size={14} />}
        onClick={onAdd}
      />
    </div>
  );
}
