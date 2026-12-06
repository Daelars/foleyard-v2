"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`: the open file's panel, v8's mixed
// dossier (`../v8-redesign/dossier.tsx`) re-drawn in dotlight.
//
// Same order, same copy, same decisions:
//
//   the sleeve   the file's name, its path, favorite / shelf / + / close, the
//                tone clip with its in and out handles, the spec line
//   what needs you  a file the scan could not find (one line, Remove); the
//                janitor's duplicate, which opens into the blind comparison;
//                Auto Tag's suggestions, weakest first, each with its own ✓ ✗
//   the shelves  Region (five readouts and the line of verbs), Tags (with their
//                origins and what is still suggested), Similar, Used in,
//                History — count only while collapsed
//
// Only the surface is new. The clip is `DotChart` over the fixture peaks, the
// artwork is `DotHeatmap` seeded from them, the meters are `DotMeter`, and the
// tags, statuses and counts are `Badge`, `List` and `Text`.
//
// The two fixed contracts written alongside this file:
//   ./inbox   — `Card`, `ShelfHead`, `Entry`, `Source` (icons are IconName)
//   ./shelves — `AssetGlyph` and the file's `accentOf`
// Shelf `Entry`s carry dotlight glyph names, never components: dotlight's Icon
// takes a name, so `status.icon` and `verbs[].icon` are `IconName` values.

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  Badge,
  Button,
  Card as KitCard,
  Divider,
  DotChart,
  DotHeatmap,
  DotMeter,
  Icon,
  IconButton,
  List,
  ListItem,
  Muted,
  Notice,
  Path,
  Strong,
  Text,
  type ColorValue,
  type IconName,
} from "@/components/dotlight";

import {
  COLLECTIONS,
  assetById,
  type Asset,
  type TagOrigin,
} from "../v3-redesign/fixtures";
import { isFavorite, isOnShelf, tagsFor, type InboxApi } from "../v3-redesign/use-inbox";
import {
  ACTOR_LABEL,
  ORIGIN_LABEL,
  blindOrder,
  clock,
  formatDb,
  level,
  samplePeaks,
  splitEvent,
  usedIn,
  type Actor,
} from "../v4-redesign/dossier/data";
import {
  Keys,
  type DossierProps,
} from "../v4-redesign/dossier/parts";
import { acceptPending, weakestFirst } from "../v6-redesign/dropdown/column";
import { pendingCount, type TagFile, type TagRunApi } from "../sidebar/auto-tag/tag-model";
import { approved, type Extension } from "../v8-redesign/extensions";
import { ConfirmInline, useConfirm } from "./confirm";
import { ShelfCard, ShelfHead, type Entry, type Source } from "./inbox";
import { AssetGlyph } from "./shelves";
import { WaveClip } from "./wave";
import { assetColour, badgeColour, NO_TAG_COLOURS } from "./tag-colour";

/** An extension's glyph, matching the column's (`inbox.tsx`). */
const EXT_GLYPH: Record<string, IconName> = {
  "auto-tag": "sparkle",
  "sound-shelf": "music",
  "smart-collections": "search",
  "make-pack": "box",
  "drop-rules": "upload",
  "folder-janitor": "trash",
  "library-gatherer": "download",
};

const sourceOf = (ext: Extension): Source => ({
  id: ext.id,
  name: ext.name,
  icon: EXT_GLYPH[ext.id] ?? "gear",
});

const ACTOR_ICON: Record<Actor, IconName> = {
  scan: "rescan",
  rules: "document",
  clap: "sparkle",
  you: "user",
  duplicate: "apps",
  other: "document",
};

/** How a tag names the thing that made it; the colour is the tag's own. */
/** Ten columns of ten: the file's own peaks as a dot matrix square, tinted
 *  with the accent the column gives the same file (`shelves.tsx`). */
function artworkOf(asset: Asset): number[][] {
  const values = samplePeaks(asset.peaks, 100);
  return Array.from({ length: 10 }, (_, column) =>
    Array.from({ length: 10 }, (_, row) => values[column * 10 + row] ?? 0),
  );
}

/** Recent drags out, as the Drop Rules shelf lists them (`shelves.tsx`). */
const DROPS: Record<string, { into: string; did: string }> = {
  "rain_gutter_drip_night_01.flac": { into: "Reaper · ep104", did: "copied" },
  "door_oak_creak_long_01.wav": { into: "Pro Tools · ep104", did: "renamed" },
};

type ShelfId = "region" | "tags" | "similar" | "used" | "history";

// --- Glyphs dotlight does not carry -----------------------------------------

/** A heart, a bookmark, a loop and layers: 13px stroked, `currentColor`. */
function Glyph({ kind }: { kind: "heart" | "bookmark" | "loop" | "layers" }) {
  const paths: Record<typeof kind, ReactNode> = {
    heart: (
      <path d="M8 13.2 2.7 8.1A3.1 3.1 0 0 1 8 3.8a3.1 3.1 0 0 1 5.3 4.3Z" />
    ),
    bookmark: <path d="M4.3 2.3h7.4v11.4L8 10.6l-3.7 3.1Z" />,
    loop: <path d="M3 7.2a4.2 4.2 0 0 1 7.2-2.9l1.3 1.3M13 8.8a4.2 4.2 0 0 1-7.2 2.9l-1.3-1.3M11.6 2.6v3h-3M4.4 13.4v-3h3" />,
    layers: <path d="M8 2.2 13.4 5 8 7.8 2.6 5ZM2.6 8 8 10.8 13.4 8M2.6 11 8 13.8 13.4 11" />,
  };
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {paths[kind]}
    </svg>
  );
}

// --- The clip ---------------------------------------------------------------

type Edge = "in" | "out";

/**
 * v8's band: the peaks, the played head, the in/out handles and the scrub. The
 * peaks are `DotChart`; the range input underneath it stays native, so the
 * keyboard and screen readers work unchanged.
 */
function Clip({
  asset,
  other,
  position,
  duration,
  inPoint,
  outPoint,
  loop,
  accent,
  otherAccent,
  onSeek,
  onRegion,
}: {
  asset: Asset;
  other: Asset | null;
  position: number;
  duration: number;
  inPoint: number;
  outPoint: number;
  loop: boolean;
  accent: ColorValue;
  otherAccent: ColorValue;
  onSeek: (fraction: number) => void;
  onRegion: (next: { inPoint: number; outPoint: number }) => void;
}) {
  const band = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ edge: Edge; other: number } | null>(null);

  useEffect(() => {
    if (!drag) return;
    const move = (event: PointerEvent) => {
      const rect = band.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return;
      const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const seconds = fraction * duration;
      if (drag.edge === "in") {
        onRegion({ inPoint: Math.min(seconds, drag.other - 0.1), outPoint: drag.other });
      } else {
        onRegion({ inPoint: drag.other, outPoint: Math.max(seconds, drag.other + 0.1) });
      }
    };
    const stop = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [drag, duration, onRegion]);

  const start = (edge: Edge) => (event: ReactPointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.currentTarget.focus();
    setDrag({ edge, other: edge === "in" ? outPoint : inPoint });
  };

  const nudge = (edge: Edge) => (event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step = (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : 1);
    if (edge === "in") onRegion({ inPoint: inPoint + step, outPoint });
    else onRegion({ inPoint, outPoint: outPoint + step });
  };

  const inPct = Math.min(100, Math.max(0, (inPoint / duration) * 100));
  const outPct = Math.min(100, Math.max(inPct, (outPoint / duration) * 100));
  const progress = duration > 0 ? position / duration : 0;
  const pct = Math.max(0, Math.min(1, progress));
  const peaks = asset.peaks;
  const theirs = other ? other.peaks : null;

  return (
    <div className="v8d-dsr-clip" data-drag={drag ? "true" : "false"}>
      <div className="v8d-dsr-clip__track" ref={band}>
        <div className="v8d-dsr-clip__wave" aria-hidden>
          <WaveClip peaks={peaks} color={accent} height={other ? 44 : 74} glow={0.5} />
          {theirs && other ? (
            <WaveClip peaks={theirs} color={otherAccent} height={26} dot={1.6} gap={1.2} glow={0.3} />
          ) : null}
        </div>

        <span
          className="v8d-dsr-clip__shade"
          style={{ left: 0, width: `${inPct}%` }}
          aria-hidden
        />
        <span
          className="v8d-dsr-clip__shade"
          style={{ left: `${outPct}%`, right: 0 }}
          aria-hidden
        />
        {loop ? (
          <span
            className="v8d-dsr-clip__loop"
            style={{ left: `${inPct}%`, width: `${outPct - inPct}%` }}
            aria-hidden
          />
        ) : null}
        <span className="v8d-dsr-clip__head" style={{ left: `${pct * 100}%` }} aria-hidden />

        <input
          type="range"
          className="v8d-dsr-clip__input"
          min={0}
          max={1000}
          step={4}
          value={Math.round(pct * 1000)}
          aria-label={`Scrub ${asset.filename}`}
          aria-valuetext={
            duration
              ? `${clock(pct * duration)} of ${clock(duration)}`
              : `${Math.round(pct * 100)} percent`
          }
          onChange={(event) => onSeek(Number(event.target.value) / 1000)}
        />

        <span
          className="v8d-dsr-clip__edge"
          data-edge="in"
          style={{ left: `${inPct}%` }}
          role="slider"
          tabIndex={0}
          aria-label="In point"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={Math.round(inPoint * 10) / 10}
          aria-valuetext={clock(inPoint, true)}
          onPointerDown={start("in")}
          onKeyDown={nudge("in")}
        />
        <span
          className="v8d-dsr-clip__edge"
          data-edge="out"
          style={{ left: `${outPct}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Out point"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={Math.round(outPoint * 10) / 10}
          aria-valuetext={clock(outPoint, true)}
          onPointerDown={start("out")}
          onKeyDown={nudge("out")}
        />
      </div>
    </div>
  );
}

// --- The blind comparison ---------------------------------------------------

/** v8's blind test, on dot clips: hear each, then say which is closer. */
function Blind({
  asset,
  similar,
  playback,
  pick,
  colourOf,
  onPick,
  onReset,
}: {
  asset: Asset;
  similar: { asset: Asset; score: number; note: string };
  playback: DossierProps["playback"];
  pick: 1 | 2 | null;
  colourOf: (asset: Asset) => ColorValue;
  onPick: (slot: 1 | 2) => void;
  onReset: () => void;
}) {
  const slots = blindOrder(asset, similar.asset);
  const revealed = pick !== null;

  const hear = (target: Asset) => {
    if (playback.id === target.id) {
      playback.seek(0);
      if (!playback.playing) playback.toggle();
      return;
    }
    playback.load(target.id, target.durationSec);
    playback.toggle();
  };

  return (
    <KitCard variant="inset" className="v8d-dsr-blind">
      <div className="v8d-dsr-blind__body">
        <div className="v8d-dsr-blind__slots">
          {slots.map((slot, index) => {
            const num = (index + 1) as 1 | 2;
            return (
              <div key={slot.id} className="v8d-dsr-blind__slot">
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label={`Hear ${num}`}
                  data-tip={`Hear ${num}`}
                  icon={<Icon name="play" size={12} />}
                  onClick={() => hear(slot)}
                />
                <Text size="xs" mono tone="faint">
                  {num}
                </Text>
                <div className="v8d-dsr-blind__wave" aria-hidden>
                  <DotChart
                    data={samplePeaks(slot.peaks, 36)}
                    max={1}
                    color={colourOf(slot)}
                    height={22}
                    dot={1.5}
                    gap={1.1}
                    glow={0.3}
                  />
                </div>
                {revealed ? (
                  <Text size="xs" tone="muted" truncate className="v8d-dsr-blind__name">
                    {slot.id === asset.id ? "this file" : slot.filename}
                  </Text>
                ) : null}
              </div>
            );
          })}
        </div>

        {revealed ? (
          <div className="v8d-dsr-row">
            <Text size="sm" mono numeric weight="medium">
              {similar.score.toFixed(2)}
            </Text>
            <Text size="xs" tone="faint">
              similarity
            </Text>
            <span className="v8d-dsr-grow" aria-hidden />
            <IconButton
              size="sm"
              variant="ghost"
              aria-label="Compare again"
              data-tip="Compare again"
              icon={<Icon name="rescan" size={13} />}
              onClick={onReset}
            />
          </div>
        ) : (
          <div className="v8d-dsr-row">
            <Text size="sm" tone="muted">
              Which is closer?
            </Text>
            <span className="v8d-dsr-grow" aria-hidden />
            <Button size="sm" aria-label="Pick 1" onClick={() => onPick(1)}>
              1
            </Button>
            <Button size="sm" aria-label="Pick 2" onClick={() => onPick(2)}>
              2
            </Button>
          </div>
        )}
      </div>
    </KitCard>
  );
}

// --- Auto Tag's proposals ---------------------------------------------------

/** Weakest first, each with its own meter and ✓ ✗ (`tag-column`'s detail). */
function Proposals({
  run,
  file,
  proposals,
}: {
  run: TagRunApi;
  file: TagFile;
  proposals: TagFile["proposals"];
}) {
  return (
    <ul className="v8d-dsr-props">
      {proposals.map((proposal) => (
        <li key={proposal.id} className="v8d-dsr-prop" data-decision={proposal.decision}>
          <Text size="sm" truncate className="v8d-dsr-prop__name">
            {proposal.name}
          </Text>
          <DotMeter
            value={proposal.confidence}
            color={proposal.confidence >= 0.85 ? "green" : proposal.confidence >= 0.6 ? "teal" : "orange"}
            width={64}
            aria-label={`${proposal.name} confidence ${proposal.confidence.toFixed(2)}`}
          />
          <Text size="xs" mono numeric tone="faint">
            {proposal.confidence.toFixed(2)}
          </Text>
          <IconButton
            size="sm"
            variant="ghost"
            aria-label={`Accept ${proposal.name}`}
            icon={<Icon name="check" size={13} />}
            onClick={() => run.acceptTag(file.key, proposal.id)}
          />
          <IconButton
            size="sm"
            variant="ghost"
            aria-label={`Reject ${proposal.name}`}
            icon={<Icon name="x" size={13} />}
            onClick={() => run.rejectTag(file.key, proposal.id)}
          />
        </li>
      ))}
      {proposals.length === 0 ? (
        <li>
          <Text size="sm" tone="faint">
            No proposals for this file.
          </Text>
        </li>
      ) : null}
    </ul>
  );
}

// --- The panel --------------------------------------------------------------

export function Dossier(
  props: DossierProps & {
    api: InboxApi;
    run: TagRunApi;
    extensions: Extension[];
    /** The last scan could not find this file. */
    missing: boolean;
    onRemove: (id: string) => void;
    onAuditionAsset: (asset: Asset) => void;
    onMakePack: () => void;
    onDropPreview: () => void;
    /** Organize's tag colours, so a chip is the colour the tag was given. */
    tagColours?: Map<string, string | null>;
  },
) {
  const {
    asset,
    collections,
    tags,
    suggestions,
    similar,
    playback,
    work,
    api,
    run,
    extensions,
    tagColours,
  } = props;

  const [open, setOpen] = useState<Record<ShelfId, boolean>>({
    region: true,
    tags: true,
    similar: true,
    used: false,
    history: false,
  });
  // The first card is open until you close it; the choice belongs to the file.
  const [card, setCard] = useState<{ id: string; key: string | null } | null>(null);
  const [kept, setKept] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const confirm = useConfirm();

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if ((event.target as HTMLElement | null)?.closest(".v8d-dsr-start")) return;
      setMenuOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  const flip = (id: ShelfId) => setOpen((current) => ({ ...current, [id]: !current[id] }));
  const source = (id: string) =>
    extensions.find((ext) => ext.id === id && ext.enabled && approved(ext));

  // --- The sleeve -----------------------------------------------------------
  const playing = playback.playing && playback.id === asset.id;
  const position = playback.id === asset.id ? playback.position : 0;
  const best = similar[0] ?? null;
  const base = level(asset, 0, work.inPoint, work.outPoint);
  const shown = level(asset, work.gainApplied ? base.gainToTarget : 0, work.inPoint, work.outPoint);
  const rawStem = asset.filename.replace(/\.[^.]+$/, "");
  const stem = asset.displayName ?? rawStem;
  const ext = asset.filename.slice(rawStem.length);
  const favorite = isFavorite(asset, api.mods[asset.id]);
  const shelved = isOnShelf(asset, api.mods[asset.id]);
  const accent = assetColour(tags, tagColours ?? NO_TAG_COLOURS);
  const otherAccent = best
    ? assetColour(tagsFor(best.asset, api.mods[best.asset.id]), tagColours ?? NO_TAG_COLOURS)
    : accent;
  /** The same rule for any file the pane shows, e.g. the blind pair's two sides. */
  const colourOf = (target: Asset | undefined) =>
    target
      ? assetColour(tagsFor(target, api.mods[target.id]), tagColours ?? NO_TAG_COLOURS)
      : "slate";

  const makePack = source("make-pack");
  const dropRules = source("drop-rules");
  const starts: { id: string; icon: IconName; label: string; run: () => void }[] = [
    ...(makePack
      ? [
          {
            id: "pack",
            icon: sourceOf(makePack).icon,
            label: "New pack from this file…",
            run: props.onMakePack,
          },
        ]
      : []),
    ...(dropRules
      ? [
          {
            id: "drop",
            icon: sourceOf(dropRules).icon,
            label: "Preview drop rules",
            run: props.onDropPreview,
          },
        ]
      : []),
  ];

  // --- What this file still needs -------------------------------------------
  const entries: (Entry & { detail: ReactNode })[] = [];

  const janitor = source("folder-janitor");
  const original = asset.duplicateOf ? assetById(asset.duplicateOf) : undefined;
  const pair = original ? similar.find((item) => item.asset.id === original.id) : undefined;
  if (janitor && original && !kept.includes(asset.id)) {
    entries.push({
      key: "folder-janitor:duplicate",
      source: sourceOf(janitor),
      name: `Duplicate of ${original.filename}`,
      status: { tone: "warn", label: "Duplicate", icon: "apps" },
      meta: original.folder,
      aside: pair ? pair.score.toFixed(2) : undefined,
      verbs: [
        {
          id: "keep",
          icon: "check",
          label: "Keep both",
          word: "Keep",
          run: () => setKept((current) => [...current, asset.id]),
        },
        {
          id: "remove",
          icon: "trash",
          label: "Remove this file",
          confirm: "Remove",
          destructive: true,
          run: () => props.onRemove(asset.id),
        },
      ],
      lines: [],
      rank: 1,
      detail: pair ? (
        <Blind
          asset={asset}
          similar={pair}
          playback={playback}
          pick={work.pick}
          colourOf={colourOf}
          onPick={work.pickSlot}
          onReset={work.resetBlind}
        />
      ) : null,
    });
  }

  const autoTag = source("auto-tag");
  const file = run.files.find((candidate) => candidate.key === asset.id);
  if (autoTag && file?.state === "review") {
    const pending = pendingCount(file);
    const none = file.proposals.length === 0;
    entries.push({
      key: "auto-tag:review",
      source: sourceOf(autoTag),
      name: none ? "No tags found" : pending === 1 ? "1 tag suggested" : `${pending} tags suggested`,
      status: none
        ? { tone: "muted", label: "Untagged", icon: "document" }
        : { tone: "muted", label: "Suggested", icon: "sparkle" },
      meta: none ? undefined : file.source,
      verbs: none
        ? [{ id: "dismiss", icon: "x", label: "Dismiss", run: () => run.skipFile(file.key) }]
        : [
            { id: "accept", icon: "check", label: "Accept", run: () => acceptPending(run, file) },
            { id: "reject", icon: "x", label: "Reject", run: () => run.skipFile(file.key) },
          ],
      lines: [],
      rank: 2,
      detail: none ? null : (
        <Proposals run={run} file={file} proposals={weakestFirst(file)} />
      ),
    });
  }

  const openKey = card?.id === asset.id ? card.key : (entries[0]?.key ?? null);

  // --- What is already known ------------------------------------------------
  const decided = (file?.proposals ?? []).filter(
    (proposal) =>
      proposal.decision === "accepted" && !tags.some((tag) => tag.name === proposal.name),
  );
  const tagCount = tags.length + decided.length;
  const added = suggestions.filter(
    (name) => !work.rejected.includes(name) && !tags.some((tag) => tag.name === name),
  );
  const usage = usedIn(asset, collections);
  const dropped = dropRules ? DROPS[asset.filename] : undefined;
  const events = asset.tagEvents.map(splitEvent);
  const blindInCard = Boolean(pair) && entries.some((entry) => entry.key === "folder-janitor:duplicate");

  return (
    <div className="v8d-dsr">
      <div className="v8d-dsr__scroll">
        <div className="v8d-dsr__head">
          <div className="v8d-dsr__art">
            <DotHeatmap
              data={artworkOf(asset)}
              color={accent}
              cell={3}
              gap={1.2}
              aria-label={`Artwork for ${asset.filename}`}
            />
          </div>
          <div className="v8d-dsr__id">
            <Text as="h1" size="md" weight="semibold" truncate className="v8d-dsr__name">
              {stem}
              <Muted>{ext}</Muted>
            </Text>
            <Path>{asset.folder}</Path>
          </div>

          <div className="v8d-dsr__acts">
            <IconButton
              size="lg"
              variant="soft"
              aria-pressed={playing}
              aria-label={`Audition ${asset.filename}`}
              icon={<Icon name={playing ? "pause" : "play"} size={14} />}
              onClick={props.onAudition}
            />
            <IconButton
              size="sm"
              variant="ghost"
              aria-pressed={favorite}
              aria-label="Favorite"
              data-tip="Favorite"
              icon={<Glyph kind="heart" />}
              onClick={() => api.patchAsset(asset.id, { favorite: !favorite })}
            />
            {source("sound-shelf") ? (
              <IconButton
                size="sm"
                variant="ghost"
                aria-pressed={shelved}
                aria-label="Sound Shelf"
                data-tip="Sound Shelf"
                icon={<Glyph kind="bookmark" />}
                onClick={() => api.patchAsset(asset.id, { onShelf: !shelved })}
              />
            ) : null}
            {starts.length > 0 ? (
              <div
                className="v8d-dsr-start"
                onKeyDown={(event) => {
                  if (event.key === "Escape") setMenuOpen(false);
                }}
              >
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Extensions"
                  data-tip="Extensions"
                  icon={<Icon name="plus" size={13} />}
                  onClick={() => setMenuOpen((current) => !current)}
                />
                {menuOpen ? (
                  <KitCard variant="raised" role="menu" aria-label="Extensions" className="v8d-dsr-menu">
                    {starts.map((start) => (
                      <Button
                        key={start.id}
                        type="button"
                        role="menuitem"
                        size="sm"
                        variant="ghost"
                        icon={<Icon name={start.icon} size={13} />}
                        onClick={() => {
                          setMenuOpen(false);
                          start.run();
                        }}
                      >
                        {start.label}
                      </Button>
                    ))}
                  </KitCard>
                ) : null}
              </div>
            ) : null}
            <IconButton
              size="sm"
              variant="ghost"
              aria-label="Close dossier"
              data-tip="Close dossier (Esc)"
              icon={<Icon name="x" size={13} />}
              onClick={props.onClose}
            />
          </div>
        </div>

        <Clip
          asset={asset}
          other={work.overlay ? (best?.asset ?? null) : null}
          position={position}
          duration={work.duration}
          inPoint={work.inPoint}
          outPoint={work.outPoint}
          loop={work.loop}
          accent={accent}
          otherAccent={otherAccent}
          onSeek={props.onSeek}
          onRegion={work.setRegion}
        />

        <div className="v8d-dsr__spec">
          {[clock(work.duration), asset.format, asset.sampleRate, asset.channels, asset.size].map(
            (value, index) => (
              <Text key={index} size="xs" mono tone="muted">
                {value}
              </Text>
            ),
          )}
        </div>

        <Divider className="v8d-dsr-rule" />

        {props.missing ? (
          <Notice
            className="v8d-dsr-missing"
            messageKey={`${asset.id}:missing`}
            icon={<Icon name="warning" size={14} />}
            color="red"
            action={
              confirm.pending === "remove" ? (
                <ConfirmInline
                  verb="Remove"
                  onConfirm={() => {
                    confirm.cancel();
                    props.onRemove(asset.id);
                  }}
                  onCancel={confirm.cancel}
                />
              ) : (
                <Button
                  size="sm"
                  variant="danger"
                  aria-label="Remove from the library"
                  onClick={() => confirm.ask("remove")}
                >
                  Remove
                </Button>
              )
            }
          >
            <span className="v8d-dsr-missing__line">
              <Strong>Not found in the last scan</Strong>
              <Badge color="red" variant="outline">
                Missing
              </Badge>
              <Path>{asset.folder}</Path>
            </span>
          </Notice>
        ) : null}

        {entries.length > 0 ? (
          <ul className="v8d-dsr-cards" aria-label="Needs you">
            {entries.map((entry) => (
              <ShelfCard
                key={entry.key}
                entry={entry}
                open={openKey === entry.key}
                active={false}
                tabIndex={0}
                onOpen={() =>
                  setCard({ id: asset.id, key: openKey === entry.key ? null : entry.key })
                }
                detail={entry.detail}
              />
            ))}
          </ul>
        ) : null}

        <div className="v8d-dsr-shelves">
          <section>
            <ShelfHead
              label="Region"
              count={work.regions.length}
              open={open.region}
              onToggle={() => flip("region")}
              tabIndex={0}
            />
            {open.region ? (
              <div className="v8d-dsr-region">
                <div className="v8d-dsr-stats">
                  {[
                    ["In", clock(work.inPoint, true)],
                    ["Out", clock(work.outPoint, true)],
                    ["Peak", `${formatDb(shown.peakDb)} dB`],
                    ["LUFS", formatDb(shown.lufs)],
                    ["Gain", `${formatDb(base.gainToTarget)} dB`],
                  ].map(([label, value]) => (
                    <span key={label} className="v8d-dsr-stat">
                      <Text size="xs" tone="muted">
                        {label}
                      </Text>
                      <Text size="md" numeric>
                        {value}
                      </Text>
                    </span>
                  ))}
                </div>

                <div className="v8d-dsr-verbs">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-pressed={work.gainApplied}
                    data-tip={`Gain to ${formatDb(base.gainToTarget)} dB`}
                    icon={<Icon name={work.gainApplied ? "check" : "bolt"} size={13} />}
                    onClick={work.toggleGain}
                  >
                    {work.gainApplied ? "Normalised" : "Normalise"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Icon name="plus" size={13} />}
                    onClick={work.addRegion}
                  >
                    Save region
                  </Button>
                  <span className="v8d-dsr-grow" aria-hidden />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-pressed={work.loop}
                    icon={<Glyph kind="loop" />}
                    onClick={work.toggleLoop}
                  >
                    Loop
                  </Button>
                  {best ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-pressed={work.overlay}
                      data-tip={`Compare with ${best.asset.filename}`}
                      icon={<Glyph kind="layers" />}
                      onClick={work.toggleOverlay}
                    >
                      Diff
                    </Button>
                  ) : null}
                  <IconButton
                    size="sm"
                    variant="ghost"
                    aria-label="Reset in and out"
                    data-tip="Reset in and out"
                    icon={<Icon name="rescan" size={13} />}
                    onClick={work.resetRegion}
                  />
                </div>

                {work.regions.length > 0 ? (
                  <ul className="v8d-dsr-regions">
                    {work.regions.map((region, index) => (
                      <li
                        key={region.id}
                        className="v8d-dsr-region-row"
                        data-active={
                          Math.abs(region.inPoint - work.inPoint) < 0.01 &&
                          Math.abs(region.outPoint - work.outPoint) < 0.01
                        }
                      >
                        <Button
                          size="sm"
                          variant="ghost"
                          data-tip={`Apply region ${index + 1}`}
                          onClick={() => work.applyRegion(region)}
                        >
                          <Text size="xs" mono numeric>
                            {`${index + 1} · ${clock(region.inPoint, true)}–${clock(region.outPoint, true)}`}
                          </Text>
                        </Button>
                        <IconButton
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove region ${index + 1}`}
                          data-tip={`Remove region ${index + 1}`}
                          icon={<Icon name="x" size={12} />}
                          onClick={() => work.removeRegion(region.id)}
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </section>

          <section>
            <ShelfHead
              label="Tags"
              count={tagCount}
              open={open.tags}
              onToggle={() => flip("tags")}
              tabIndex={0}
            />
            {open.tags ? (
              tagCount > 0 || added.length > 0 ? (
                <div className="v8d-dsr-tags">
                  {tags.map((tag) => (
                    <Badge
                      key={`${tag.name}-${tag.origin}`}
                      color={badgeColour(tagColours?.get(tag.name) ?? null)}
                      variant="soft"
                      dot
                    >
                      <Text size="xs" tone="muted">
                        {typeof tag.confidence === "number"
                          ? `${ORIGIN_LABEL[tag.origin]} ${tag.confidence.toFixed(2)}`
                          : ORIGIN_LABEL[tag.origin]}
                      </Text>
                      <Text size="xs" tone="faint" aria-hidden>
                        ·
                      </Text>
                      <Text size="xs" tone="primary">
                        {tag.name}
                      </Text>
                    </Badge>
                  ))}
                  {decided.map((proposal) => (
                    <Badge
                      key={proposal.id}
                      color={proposal.origin === "rule" ? "teal" : "violet"}
                      variant="soft"
                      dot
                    >
                      <Text size="xs" tone="muted">
                        {`${proposal.origin === "rule" ? "rules" : "clap"} ${proposal.confidence.toFixed(2)}`}
                      </Text>
                      <Text size="xs" tone="faint" aria-hidden>
                        ·
                      </Text>
                      <Text size="xs" tone="primary">
                        {proposal.name}
                      </Text>
                    </Badge>
                  ))}
                  {added.map((name) => (
                    <span key={name} className="v8d-dsr-suggest">
                      <Button
                        size="sm"
                        variant="soft"
                        icon={<Icon name="plus" size={12} />}
                        data-tip={`Accept ${name}`}
                        onClick={() => props.onAddTag(name)}
                      >
                        {name}
                      </Button>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        aria-label={`Reject ${name}`}
                        data-tip={`Reject ${name}`}
                        icon={<Icon name="x" size={12} />}
                        onClick={() => work.reject(name)}
                      />
                    </span>
                  ))}
                </div>
              ) : (
                <Text size="sm" tone="faint" className="v8d-dsr-empty">
                  No tags yet.
                </Text>
              )
            ) : null}
          </section>

          {similar.length > 0 ? (
            <section>
              <ShelfHead
                label="Similar"
                count={similar.length}
                open={open.similar}
                onToggle={() => flip("similar")}
                tabIndex={0}
              />
              {open.similar ? (
                <>
                  {best && !blindInCard ? (
                    <div className="v8d-dsr-body">
                      <Blind
                        asset={asset}
                        similar={best}
                        playback={playback}
                        pick={work.pick}
                        colourOf={colourOf}
                        onPick={work.pickSlot}
                        onReset={work.resetBlind}
                      />
                    </div>
                  ) : null}
                  <List className="v8d-dsr-sims">
                    {similar.map((item) => (
                      <ListItem
                        key={item.asset.id}
                        icon={<AssetGlyph asset={item.asset} colour={colourOf(item.asset)} />}
                        label={
                          <button
                            type="button"
                            className="v8d-dsr-sim__open"
                            data-tip={item.asset.filename}
                            onClick={() => props.onOpen(item.asset.id)}
                          >
                            {item.asset.filename}
                          </button>
                        }
                        description={item.note}
                        trailing={
                          <>
                            <DotMeter
                              value={item.score}
                              color="teal"
                              width={48}
                              aria-label={`Similarity ${item.score.toFixed(2)}`}
                            />
                            <Text size="xs" mono numeric tone="faint">
                              {item.score.toFixed(2)}
                            </Text>
                            <IconButton
                              size="sm"
                              variant="ghost"
                              aria-label={`Audition ${item.asset.filename}`}
                              data-tip="Audition"
                              icon={<Icon name="play" size={12} />}
                              onClick={() => props.onAuditionAsset(item.asset)}
                            />
                          </>
                        }
                      />
                    ))}
                  </List>
                </>
              ) : null}
            </section>
          ) : null}

          <section>
            <ShelfHead
              label="Used in"
              count={usage.length + (dropped ? 1 : 0)}
              open={open.used}
              onToggle={() => flip("used")}
              tabIndex={0}
            />
            {open.used ? (
              <>
                <List className="v8d-dsr-list">
                  {usage.map((item) => (
                    <ListItem
                      key={`${item.kind}:${item.label}`}
                      icon={<Icon name={item.kind === "pack" ? "box" : "folder"} size={13} />}
                      label={item.label}
                      trailing={
                        <Text size="xs" mono tone="faint">
                          {item.kind}
                        </Text>
                      }
                    />
                  ))}
                  {dropped ? (
                    <ListItem
                      icon={<Icon name="download" size={13} />}
                      label={dropped.into}
                      trailing={
                        <Text size="xs" mono tone="faint">
                          {dropped.did}
                        </Text>
                      }
                    />
                  ) : null}
                </List>
                <div className="v8d-dsr-filed">
                  {COLLECTIONS.map((collection) => {
                    const active = collections.includes(collection.name);
                    return (
                      <Button
                        key={collection.id}
                        size="sm"
                        variant={active ? "soft" : "ghost"}
                        aria-pressed={active}
                        icon={<Icon name="folder" size={13} />}
                        onClick={() => props.onFile(collection.name)}
                      >
                        {collection.name}
                      </Button>
                    );
                  })}
                </div>
              </>
            ) : null}
          </section>

          {events.length > 0 ? (
            <section>
              <ShelfHead
                label="History"
                count={events.length}
                open={open.history}
                onToggle={() => flip("history")}
                tabIndex={0}
              />
              {open.history ? (
                <List className="v8d-dsr-list">
                  {events.map((event, index) => (
                    <ListItem
                      key={`${event.actor}-${index}`}
                      icon={<Icon name={ACTOR_ICON[event.actor]} size={13} />}
                      label={event.text}
                      trailing={
                        <Text size="xs" mono tone="faint">
                          {ACTOR_LABEL[event.actor]}
                        </Text>
                      }
                    />
                  ))}
                </List>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>

      <Keys
        toggle={props.onAudition}
        seekBy={(seconds) => playback.seek((position + seconds) / work.duration)}
        setIn={() => work.setInPoint(position)}
        setOut={() => work.setOutPoint(position)}
        pick={(slot) => {
          if (best) work.pickSlot(slot);
        }}
      />
    </div>
  );
}
