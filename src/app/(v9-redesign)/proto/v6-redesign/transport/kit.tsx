"use client";

// PROTOTYPE ONLY — `/p/foleyard/v6-redesign/transport`.
//
// The control grammar all three designs share, lifted from T3 Code's composer
// footer: a chip is a borderless 28px pill that fills only on hover or while
// its layer is open; a layer may carry a 40px icon rail, an underlined search,
// and rows with a name, a secondary line, a shortcut badge and a star; the
// round accent button is the one verb that never hides. The vocabulary is a
// sound library's — rate, loop, gain, output, filing, tags, sending to a DAW —
// but the grammar is the reference's, so the three designs differ in layout
// and in what small mode means, not in how a control behaves.

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ArrowUpRight,
  AudioLines,
  Bookmark,
  Cable,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Folder,
  FolderPlus,
  Headphones,
  Monitor,
  Search,
  Speaker,
  Star,
  Tag,
} from "lucide-react";

import { Waveform } from "../../v3-redesign/components/waveform";
import {
  ASSETS,
  COLLECTIONS,
  formatClock,
  type Asset,
  type TagOrigin,
} from "../../v3-redesign/fixtures";
import { isFavorite, isOnShelf, type InboxApi } from "../../v3-redesign/use-inbox";
import type { PlaybackApi } from "../../v3-redesign/use-playback";
import type { Workbench } from "../../v4-redesign/dossier/workbench";

export type TransportMode = "small" | "full";

export type StageProps = {
  asset: Asset | null;
  playback: PlaybackApi;
  audition: Audition;
  work: Workbench;
  api: InboxApi;
  mode: TransportMode;
  onMode: (next: TransportMode) => void;
  onToggle: () => void;
  onSeek: (fraction: number) => void;
  onOpen: (assetId: string) => void;
};

// --- Audition settings ------------------------------------------------------

export const RATES = [
  { value: 0.5, name: "0.50×", sub: "half speed" },
  { value: 0.75, name: "0.75×", sub: "varispeed" },
  { value: 1, name: "1.00×", sub: "native" },
  { value: 1.25, name: "1.25×", sub: "varispeed" },
  { value: 1.5, name: "1.50×", sub: "faster" },
] as const;

export const GAINS = [
  { value: 0, name: "0 dB", sub: "unity" },
  { value: -3, name: "−3 dB", sub: "half power" },
  { value: -6, name: "−6 dB", sub: "quieter" },
  { value: -12, name: "−12 dB", sub: "background level" },
] as const;

export const LOOPS = [
  { value: "off", name: "Off", sub: "play once" },
  { value: "file", name: "Loop file", sub: "restart at the end" },
  { value: "region", name: "Loop region", sub: "keep the selection" },
] as const;

export type LoopMode = (typeof LOOPS)[number]["value"];

export const DEVICES: Device[] = [
  { id: "studio", name: "Studio Out", sub: "Apollo Twin · 48 kHz", icon: Speaker },
  { id: "headphones", name: "Headphones", sub: "HD 650 · 48 kHz", icon: Headphones },
  { id: "system", name: "System", sub: "Default device", icon: Monitor },
];

export type Device = {
  id: string;
  name: string;
  sub: string;
  icon?: LucideIcon;
};

/** The real outputs replace the fixture list once the browser enumerates them. */
export function replaceDevices(next: Device[]): void {
  DEVICES.splice(0, DEVICES.length, ...next);
}

export const TARGETS = [
  { id: "reaper", name: "Reaper", sub: "drag · time selection", icon: AudioLines },
  { id: "protools", name: "Pro Tools", sub: "drag · clip list", icon: Cable },
  { id: "premiere", name: "Premiere", sub: "watch folder", icon: Monitor },
  { id: "finder", name: "Finder", sub: "drag a file out", icon: Folder },
] as const;

export const EXPORTS = ["WAV", "FLAC", "MP3"] as const;
export type ExportFormat = (typeof EXPORTS)[number];

export type Audition = {
  rate: number;
  setRate: (value: number) => void;
  loop: LoopMode;
  setLoop: (value: LoopMode) => void;
  gainDb: number;
  setGain: (value: number) => void;
  normalised: boolean;
  setNormalised: (value: boolean) => void;
  device: string;
  setDevice: (id: string) => void;
  target: string;
  setTarget: (id: string) => void;
  exportAs: ExportFormat;
  setExportAs: (value: ExportFormat) => void;
  sentAt: number | null;
  send: () => void;
};

/** Session state for the audition itself, shared by all three designs. */
export function useAudition(): Audition {
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState<LoopMode>("off");
  const [gainDb, setGain] = useState(0);
  const [normalised, setNormalised] = useState(false);
  const [device, setDevice] = useState<string>(DEVICES[0].id);
  const [target, setTarget] = useState<string>(TARGETS[0].id);
  const [exportAs, setExportAs] = useState<ExportFormat>("WAV");
  const [sentAt, setSentAt] = useState<number | null>(null);

  useEffect(() => {
    if (sentAt === null) return;
    const timer = window.setTimeout(() => setSentAt(null), 1100);
    return () => window.clearTimeout(timer);
  }, [sentAt]);

  return {
    rate,
    setRate: (value) => setRate(value),
    loop,
    setLoop,
    gainDb,
    setGain: (value) => {
      setGain(value);
      setNormalised(false);
    },
    normalised,
    setNormalised: (value) => {
      setNormalised(value);
      if (value) setGain(0);
    },
    device,
    setDevice,
    target,
    setTarget,
    exportAs,
    setExportAs,
    sentAt,
    send: () => setSentAt(Date.now()),
  };
}

export const deviceName = (id: string) =>
  DEVICES.find((entry) => entry.id === id)?.name ?? DEVICES[0].name;

export const targetName = (id: string) =>
  TARGETS.find((entry) => entry.id === id)?.name ?? TARGETS[0].name;

export const gainLabel = (audition: Audition) => {
  if (audition.normalised) return "−23 LUFS";
  if (audition.gainDb === 0) return "0 dB";
  return `${audition.gainDb < 0 ? "−" : "+"}${Math.abs(audition.gainDb)} dB`;
};

/** Every tag the fixture corpus knows, for the tag layer's search. */
export function useAllTags(): string[] {
  return useMemo(() => {
    const set = new Set<string>();
    for (const asset of ASSETS) {
      for (const tag of asset.tags) set.add(tag.name);
      for (const suggestion of asset.suggestions) set.add(suggestion);
    }
    return [...set].sort();
  }, []);
}

/**
 * Which provenance a tag came from, across the corpus. The tag layer's rail
 * filters on this the way T3's rail switches provider.
 */
export function useTagOrigins(): Record<string, TagOrigin[]> {
  return useMemo(() => {
    const map: Record<string, TagOrigin[]> = {};
    for (const asset of ASSETS) {
      for (const tag of asset.tags) {
        const origins = map[tag.name] ?? [];
        if (!origins.includes(tag.origin)) map[tag.name] = [...origins, tag.origin];
      }
    }
    return map;
  }, []);
}

export const collectionNames = COLLECTIONS.map((entry) => entry.name);

// --- Layers -----------------------------------------------------------------

/**
 * One open layer at a time, anywhere in the stage. Pointerdown outside any
 * `[data-v6t-layer]` closes it; Escape closes it. Chips stay in the document
 * so the trigger keeps its `aria-expanded`.
 */
export function useLayers() {
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest("[data-v6t-layer]")) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The layer's Escape is not the page's: stop it here so closing a menu
      // does not also drop the file or the selection behind it.
      event.stopPropagation();
      setOpen(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return {
    open,
    toggle: (id: string) => setOpen((current) => (current === id ? null : id)),
    close: () => setOpen(null),
  };
}

/** The anchor every chip and its layer share. */
export function Anchor({
  children,
  low,
  className,
}: {
  children: ReactNode;
  low?: boolean;
  className?: string;
}) {
  return (
    <span
      className={className ? `v6t-anchor ${className}` : "v6t-anchor"}
      data-low={low ? "true" : undefined}
    >
      {children}
    </span>
  );
}

export function Layer({
  label,
  align = "start",
  width = 268,
  rail,
  children,
}: {
  label: string;
  align?: "start" | "end";
  width?: number;
  rail?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="v6t-layer"
      data-align={align}
      data-rail={rail ? "true" : undefined}
      style={{ "--v6t-layer-w": `${width}px` } as CSSProperties}
      role="dialog"
      aria-label={label}
      data-v6t-layer
    >
      {rail ? <div className="v6t-rail">{rail}</div> : null}
      <div className="v6t-layer-body">{children}</div>
    </div>
  );
}

export function Rail({
  items,
  value,
  onChange,
  label,
}: {
  items: ReadonlyArray<{ id: string; label: string; icon: LucideIcon }>;
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <div className="v6t-rail-items" role="tablist" aria-label={label}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={value === item.id}
            aria-label={item.label}
            title={item.label}
            className="v6t-rail-item"
            onClick={() => onChange(item.id)}
          >
            <Icon aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="v6t-search">
      <Search aria-hidden />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function Row({
  name,
  sub,
  subIcon: SubIcon,
  selected,
  kbd,
  starred,
  onStar,
  onSelect,
  disabled,
}: {
  name: string;
  sub?: string;
  subIcon?: LucideIcon;
  selected?: boolean;
  kbd?: string;
  starred?: boolean;
  onStar?: () => void;
  onSelect: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="v6t-row-wrap">
      <button
        type="button"
        className="v6t-row"
        aria-pressed={selected}
        disabled={disabled}
        onClick={onSelect}
      >
        <span className="v6t-row-main">
          <span className="v6t-row-name">{name}</span>
          {sub ? (
            <span className="v6t-row-sub">
              {SubIcon ? <SubIcon aria-hidden /> : null}
              {sub}
            </span>
          ) : null}
        </span>
        <span className="v6t-row-end">
          {selected ? <Check aria-hidden className="v6t-row-check" /> : null}
          {kbd ? <kbd className="v6t-kbd">{kbd}</kbd> : null}
        </span>
      </button>
      {onStar ? (
        <button
          type="button"
          className="v6t-row-star"
          data-on={starred ? "true" : "false"}
          aria-pressed={starred}
          aria-label={starred ? `Unpin ${name}` : `Pin ${name}`}
          title={starred ? `Unpin ${name}` : `Pin ${name}`}
          onClick={onStar}
        >
          <Star aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

export function ActionRow({
  name,
  sub,
  icon: Icon,
  kbd,
  onSelect,
}: {
  name: string;
  sub?: string;
  icon?: LucideIcon;
  kbd?: string;
  onSelect: () => void;
}) {
  return (
    <button type="button" className="v6t-row" onClick={onSelect}>
      <span className="v6t-row-main">
        <span className="v6t-row-name">
          {Icon ? <Icon aria-hidden className="v6t-row-icon" /> : null}
          {name}
        </span>
        {sub ? <span className="v6t-row-sub">{sub}</span> : null}
      </span>
      {kbd ? <kbd className="v6t-kbd">{kbd}</kbd> : null}
    </button>
  );
}

export function SubmenuRow({
  name,
  meta,
  expanded,
  onClick,
}: {
  name: string;
  meta: string;
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="v6t-row v6t-row--sub"
      aria-expanded={expanded}
      onClick={onClick}
    >
      <span className="v6t-row-main">
        <span className="v6t-row-name">{name}</span>
        <span className="v6t-row-sub">{meta}</span>
      </span>
      <ChevronRight
        aria-hidden
        className="v6t-row-chevron"
        data-open={expanded ? "true" : "false"}
      />
    </button>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="v6t-section">{children}</div>;
}

export function Divider() {
  return <div className="v6t-divider" role="separator" />;
}

// --- Controls ---------------------------------------------------------------

export function Chip({
  icon: Icon,
  label,
  open,
  pressed,
  onClick,
  chevron = true,
  compact = false,
  disabled,
  title,
}: {
  icon: LucideIcon;
  label: string;
  open?: boolean;
  pressed?: boolean;
  onClick: () => void;
  chevron?: boolean;
  compact?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className="v6t-chip"
      data-open={open ? "true" : "false"}
      data-compact={compact ? "true" : "false"}
      aria-pressed={pressed}
      aria-expanded={open}
      aria-haspopup={open === undefined ? undefined : "dialog"}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <Icon aria-hidden />
      <span className="v6t-chip-label">{label}</span>
      {chevron && label ? (
        <ChevronDown aria-hidden className="v6t-chip-chevron" />
      ) : null}
    </button>
  );
}

export function ChipDivider() {
  return <span className="v6t-chip-divider" aria-hidden />;
}

export function IconAction({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="v6t-icon"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function RoundPrimary({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="v6t-round"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * The two quiet keep-verbs beside the ring: favourite and shelf. The old
 * library action bar ended with these, and a transport without them still needs
 * a second bar underneath.
 */
export function KeepActions({
  asset,
  api,
}: {
  asset: Asset | null;
  api: InboxApi;
}) {
  const mods = api.mods[asset?.id ?? ""];
  const favorite = asset ? isFavorite(asset, mods) : false;
  const shelved = asset ? isOnShelf(asset, mods) : false;
  return (
    <>
      <IconAction
        label={favorite ? "Unfavourite" : "Favourite"}
        pressed={favorite}
        onClick={() => asset && api.patchAsset(asset.id, { favorite: !favorite })}
      >
        <Star aria-hidden className={favorite ? "v6t-star-on" : undefined} />
      </IconAction>
      <IconAction
        label={shelved ? "Remove from shelf" : "Shelve"}
        pressed={shelved}
        onClick={() => asset && api.patchAsset(asset.id, { onShelf: !shelved })}
      >
        <Bookmark aria-hidden className={shelved ? "v6t-star-on" : undefined} />
      </IconAction>
    </>
  );
}

export function Ring({ progress, label }: { progress: number; label: string }) {
  const clamped = Math.max(0, Math.min(1, progress));
  const radius = 6.6;
  const circumference = 2 * Math.PI * radius;
  return (
    <span className="v6t-ring" role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r={radius} className="v6t-ring-track" />
        <circle
          cx="9"
          cy="9"
          r={radius}
          className="v6t-ring-arc"
          strokeDasharray={`${circumference * clamped} ${circumference}`}
          transform="rotate(-90 9 9)"
        />
      </svg>
    </span>
  );
}

/** The quiet, always-present way between small and full. */
export function ModeToggle({
  mode,
  onMode,
}: {
  mode: TransportMode;
  onMode: (next: TransportMode) => void;
}) {
  const full = mode === "full";
  return (
    <button
      type="button"
      className="v6t-icon"
      aria-label={full ? "Collapse to small" : "Expand to full"}
      title={full ? "Collapse" : "Expand"}
      onClick={() => onMode(full ? "small" : "full")}
    >
      {full ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
    </button>
  );
}

export function Clock({
  position,
  duration,
  quiet,
}: {
  position: number;
  duration: number;
  quiet?: boolean;
}) {
  return (
    <span className="v6t-clock mono" data-quiet={quiet ? "true" : "false"}>
      {formatClock(position)}
      <i>/</i>
      {formatClock(duration)}
    </span>
  );
}

export function PlayButton({
  playing,
  disabled,
  onClick,
  large,
}: {
  playing: boolean;
  disabled: boolean;
  onClick: () => void;
  large?: boolean;
}) {
  return (
    <button
      type="button"
      className="v6t-play"
      data-large={large ? "true" : "false"}
      aria-label={playing ? "Pause" : "Audition"}
      aria-pressed={playing}
      disabled={disabled}
      onClick={onClick}
    >
      {playing ? <PauseGlyph /> : <PlayGlyph />}
    </button>
  );
}

function PlayGlyph() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden>
      <path d="M3.2 2.1 9.6 6l-6.4 3.9Z" fill="currentColor" />
    </svg>
  );
}

function PauseGlyph() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden>
      <rect x="3" y="2.1" width="2.2" height="7.8" rx="0.6" fill="currentColor" />
      <rect x="6.8" y="2.1" width="2.2" height="7.8" rx="0.6" fill="currentColor" />
    </svg>
  );
}

/** The same marks at the round primary's size. */
export function PlayMark() {
  return (
    <svg viewBox="0 0 14 14" aria-hidden>
      <path d="M4.4 2.5 11 7l-6.6 4.5Z" fill="currentColor" />
    </svg>
  );
}

export function PauseMark() {
  return (
    <svg viewBox="0 0 14 14" aria-hidden>
      <rect x="3.7" y="2.7" width="2.3" height="8.6" rx="0.7" fill="currentColor" />
      <rect x="8" y="2.7" width="2.3" height="8.6" rx="0.7" fill="currentColor" />
    </svg>
  );
}

// --- The compact menu -------------------------------------------------------

/**
 * T3's answer to a narrow bar: the settings collapse into one `…` and become
 * radio rows with their own headings, instead of shrinking type. The content
 * verbs (file it, tag it, send it) never go in here — they stay chips.
 */
export function CompactMenu({ audition }: { audition: Audition }) {
  return (
    <div className="v6t-menu">
      <SectionLabel>Speed</SectionLabel>
      {RATES.map((entry, index) => (
        <Row
          key={entry.value}
          name={entry.name}
          sub={entry.sub}
          kbd={`Ctrl+${index + 1}`}
          selected={audition.rate === entry.value}
          onSelect={() => audition.setRate(entry.value)}
        />
      ))}
      <Divider />
      <SectionLabel>Loop</SectionLabel>
      {LOOPS.map((entry) => (
        <Row
          key={entry.value}
          name={entry.name}
          sub={entry.sub}
          selected={audition.loop === entry.value}
          onSelect={() => audition.setLoop(entry.value)}
        />
      ))}
      <Divider />
      <SectionLabel>Gain</SectionLabel>
      {GAINS.map((entry) => (
        <Row
          key={entry.value}
          name={entry.name}
          sub={entry.sub}
          selected={!audition.normalised && audition.gainDb === entry.value}
          onSelect={() => audition.setGain(entry.value)}
        />
      ))}
      <Row
        name="Normalise"
        sub="to −23 LUFS"
        selected={audition.normalised}
        onSelect={() => audition.setNormalised(!audition.normalised)}
      />
      <Divider />
      <SectionLabel>Output</SectionLabel>
      {DEVICES.map((entry) => (
        <Row
          key={entry.id}
          name={entry.name}
          sub={entry.sub}
          subIcon={entry.icon}
          selected={audition.device === entry.id}
          onSelect={() => audition.setDevice(entry.id)}
        />
      ))}
    </div>
  );
}

/** Send targets, with the selected one marked and pinnable. */
export function TargetLayer({
  audition,
  sendOnPick = false,
  onDone,
}: {
  audition: Audition;
  sendOnPick?: boolean;
  onDone: () => void;
}) {
  const [pinned, setPinned] = useState<string>(TARGETS[0].id);
  return (
    <div className="v6t-menu">
      <SectionLabel>Send to</SectionLabel>
      {TARGETS.map((entry) => (
        <Row
          key={entry.id}
          name={entry.name}
          sub={entry.sub}
          subIcon={entry.icon}
          selected={audition.target === entry.id}
          starred={pinned === entry.id}
          onStar={() => setPinned(entry.id)}
          onSelect={() => {
            audition.setTarget(entry.id);
            if (sendOnPick) {
              audition.send();
              onDone();
            }
          }}
        />
      ))}
      <Divider />
      <SectionLabel>Deliver</SectionLabel>
      <ActionRow
        name="Send now"
        icon={ArrowUpRight}
        kbd="⏎"
        sub={`${targetName(audition.target)} · ${audition.exportAs}`}
        onSelect={() => {
          audition.send();
          onDone();
        }}
      />
      <div className="v6t-export">
        {EXPORTS.map((format) => (
          <button
            key={format}
            type="button"
            className="v6t-export-item mono"
            aria-pressed={audition.exportAs === format}
            onClick={() => audition.setExportAs(format)}
          >
            {format}
          </button>
        ))}
      </div>
    </div>
  );
}

// --- Layer contents shared by the designs -----------------------------------

export function SpeedLayer({
  audition,
  onDone,
}: {
  audition: Audition;
  onDone: () => void;
}) {
  return (
    <div className="v6t-menu">
      <SectionLabel>Speed</SectionLabel>
      {RATES.map((entry, index) => (
        <Row
          key={entry.value}
          name={entry.name}
          sub={entry.sub}
          kbd={`Ctrl+${index + 1}`}
          selected={audition.rate === entry.value}
          onSelect={() => {
            audition.setRate(entry.value);
            onDone();
          }}
        />
      ))}
    </div>
  );
}

export function LoopLayer({
  audition,
  allowRegion,
  onDone,
}: {
  audition: Audition;
  allowRegion: boolean;
  onDone: () => void;
}) {
  return (
    <div className="v6t-menu">
      <SectionLabel>Loop</SectionLabel>
      <Row
        name="Off"
        sub="play once"
        selected={audition.loop === "off"}
        onSelect={() => {
          audition.setLoop("off");
          onDone();
        }}
      />
      <Row
        name="Loop file"
        sub="restart at the end"
        kbd="L"
        selected={audition.loop === "file"}
        onSelect={() => {
          audition.setLoop("file");
          onDone();
        }}
      />
      {allowRegion ? (
        <Row
          name="Loop selection"
          sub="keep the trimmed range"
          kbd="⇧L"
          selected={audition.loop === "region"}
          onSelect={() => {
            audition.setLoop("region");
            onDone();
          }}
        />
      ) : null}
    </div>
  );
}

export function GainLayer({
  audition,
  onDone,
}: {
  audition: Audition;
  onDone: () => void;
}) {
  return (
    <div className="v6t-menu">
      <SectionLabel>Gain</SectionLabel>
      {GAINS.map((entry) => (
        <Row
          key={entry.value}
          name={entry.name}
          sub={entry.sub}
          selected={!audition.normalised && audition.gainDb === entry.value}
          onSelect={() => {
            audition.setGain(entry.value);
            onDone();
          }}
        />
      ))}
      <Divider />
      <Row
        name="Normalise"
        sub="−23 LUFS · peak −1.2 dB"
        selected={audition.normalised}
        onSelect={() => {
          audition.setNormalised(true);
          onDone();
        }}
      />
    </div>
  );
}

export function OutputLayer({
  audition,
  onDone,
}: {
  audition: Audition;
  onDone: () => void;
}) {
  return (
    <div className="v6t-menu">
      <SectionLabel>Output</SectionLabel>
      {DEVICES.map((entry) => (
        <Row
          key={entry.id}
          name={entry.name}
          sub={entry.sub}
          subIcon={entry.icon}
          selected={audition.device === entry.id}
          onSelect={() => {
            audition.setDevice(entry.id);
            onDone();
          }}
        />
      ))}
    </div>
  );
}

export function CollectionsLayer({
  assetId,
  api,
  current,
  onDone,
}: {
  assetId: string;
  api: InboxApi;
  current: string | null;
  onDone: () => void;
}) {
  const [pinned, setPinned] = useState<string | null>(null);
  return (
    <div className="v6t-menu">
      <SectionLabel>Collections</SectionLabel>
      {COLLECTIONS.map((collection, index) => (
        <Row
          key={collection.id}
          name={collection.name}
          sub={`${countInCollection(collection.name, api)} ${
            countInCollection(collection.name, api) === 1 ? "file" : "files"
          }`}
          kbd={`Ctrl+${index + 1}`}
          selected={current === collection.name}
          starred={pinned === collection.name}
          onStar={() => setPinned(collection.name)}
          onSelect={() => {
            api.patchAsset(assetId, { collection: collection.name });
            onDone();
          }}
        />
      ))}
      {current ? (
        <>
          <Divider />
          <ActionRow
            name="Remove from collection"
            icon={FolderPlus}
            onSelect={() => {
              api.patchAsset(assetId, { collection: undefined });
              onDone();
            }}
          />
        </>
      ) : null}
    </div>
  );
}

export function TagsLayer({
  assetId,
  api,
  attached,
  suggestions,
  onDone,
}: {
  assetId: string;
  api: InboxApi;
  attached: string[];
  suggestions: string[];
  onDone: () => void;
}) {
  const tags = useAllTags();
  const origins = useTagOrigins();
  const [search, setSearch] = useState("");
  const [origin, setOrigin] = useState<TagOrigin | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const shown = tags
    .filter((tag) =>
      search.trim() ? tag.includes(search.trim().toLowerCase()) : true,
    )
    .filter((tag) => (origin === null ? true : (origins[tag] ?? []).includes(origin)));

  return (
    <div className="v6t-tag-layer">
      <div className="v6t-tag-rail">
        <button
          type="button"
          className="v6t-rail-item"
          aria-label="All tags"
          aria-selected={origin === null}
          role="tab"
          title="All tags"
          onClick={() => setOrigin(null)}
        >
          <Tag aria-hidden />
        </button>
        {ORIGINS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="v6t-rail-item"
            data-origin={entry.id}
            aria-label={entry.label}
            aria-selected={origin === entry.id}
            role="tab"
            title={entry.label}
            onClick={() => setOrigin(origin === entry.id ? null : entry.id)}
          >
            <span className="v6t-rail-dot" aria-hidden />
          </button>
        ))}
      </div>
      <div className="v6t-tag-body">
        <SearchField value={search} onChange={setSearch} placeholder="Search tags…" />
        <div className="v6t-layer-list">
          {shown.length === 0 ? (
            <p className="v6t-empty">No tag matches.</p>
          ) : (
            shown.slice(0, 7).map((tag, index) => (
              <Row
                key={tag}
                name={`#${tag}`}
                sub={`${countWithTag(tag, api)} ${countWithTag(tag, api) === 1 ? "file" : "files"} · ${originLabel(origins[tag])}`}
                kbd={`Ctrl+${index + 1}`}
                selected={attached.includes(tag)}
                starred={pinned === tag}
                onStar={() => setPinned(tag)}
                onSelect={() => {
                  api.patchAsset(assetId, {
                    addedTags: [{ name: tag, origin: "manual" }],
                  });
                  onDone();
                }}
              />
            ))
          )}
        </div>
        {suggestions.length > 0 ? (
          <>
            <Divider />
            <SubmenuRow
              name="Suggested"
              meta={`${suggestions.length} from the filename`}
              expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
            />
            {expanded
              ? suggestions.map((suggestion) => (
                  <Row
                    key={suggestion}
                    name={`#${suggestion}`}
                    sub="no tag yet"
                    onSelect={() => {
                      api.patchAsset(assetId, {
                        addedTags: [{ name: suggestion, origin: "manual" }],
                      });
                      onDone();
                    }}
                  />
                ))
              : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

const ORIGINS = [
  { id: "manual", label: "Your tags" },
  { id: "deterministic", label: "Rule tags" },
  { id: "semantic_ai", label: "Model tags" },
] as const;

function originLabel(origins: TagOrigin[] | undefined): string {
  if (!origins || origins.length === 0) return "suggested";
  if (origins.includes("manual")) return "yours";
  if (origins.includes("semantic_ai")) return "model";
  return "rules";
}

function countInCollection(name: string, api: InboxApi): number {
  return api.assets.filter(
    (candidate) =>
      candidate.collections.includes(name) ||
      api.mods[candidate.id]?.collection === name,
  ).length;
}

function countWithTag(name: string, api: InboxApi): number {
  return api.assets.filter(
    (candidate) =>
      candidate.tags.some((tag) => tag.name === name) ||
      api.mods[candidate.id]?.addedTags?.some((tag) => tag.name === name),
  ).length;
}


// --- Region waveform --------------------------------------------------------

/**
 * The waveform with a draggable in/out region and optional saved markers.
 * Seek still works everywhere else: the range input sits over the bars and the
 * two handles sit above it.
 */
export function RegionWave({
  asset,
  progress,
  duration,
  inPoint,
  outPoint,
  onSeek,
  onRegion,
  markers,
  height = 88,
  bars = 160,
  label,
}: {
  asset: Asset | null;
  progress: number;
  duration: number;
  inPoint?: number;
  outPoint?: number;
  onSeek: (fraction: number) => void;
  onRegion?: (next: { inPoint: number; outPoint: number }) => void;
  markers?: ReadonlyArray<{ id: number; inPoint: number; outPoint: number }>;
  height?: number;
  bars?: number;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const editable =
    Boolean(onRegion) && duration > 0 && inPoint !== undefined && outPoint !== undefined;
  const inPct = duration > 0 ? (inPoint ?? 0) / duration : 0;
  const outPct = duration > 0 ? (outPoint ?? duration) / duration : 1;

  const startEdge = (edge: "in" | "out") => (event: React.PointerEvent) => {
    if (!onRegion) return;
    const element = box.current;
    if (!element) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = element.getBoundingClientRect();
    const move = (moveEvent: PointerEvent) => {
      const fraction = Math.max(
        0,
        Math.min(1, (moveEvent.clientX - rect.left) / rect.width),
      );
      const seconds = fraction * duration;
      onRegion(
        edge === "in"
          ? { inPoint: seconds, outPoint: outPoint ?? duration }
          : { inPoint: inPoint ?? 0, outPoint: seconds },
      );
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  const nudge = (edge: "in" | "out") => (event: React.KeyboardEvent) => {
    if (!onRegion) return;
    const step = event.shiftKey ? 0.5 : 0.05;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" ? -step : step;
    onRegion(
      edge === "in"
        ? { inPoint: (inPoint ?? 0) + delta, outPoint: outPoint ?? duration }
        : { inPoint: inPoint ?? 0, outPoint: (outPoint ?? duration) + delta },
    );
  };

  return (
    <div className="v6t-rwave" ref={box} style={{ height }}>
      <Waveform
        peaks={asset?.peaks ?? []}
        progress={progress}
        bars={bars}
        height={height}
        duration={asset?.durationSec}
        onSeek={onSeek}
        label={label}
      />
      {editable ? (
        <>
          <span
            className="v6t-rwave-out"
            style={{ left: 0, width: `${inPct * 100}%` }}
            aria-hidden
          />
          <span
            className="v6t-rwave-out"
            style={{ left: `${outPct * 100}%`, right: 0 }}
            aria-hidden
          />
          <button
            type="button"
            className="v6t-handle"
            style={{ left: `${inPct * 100}%` }}
            role="slider"
            aria-label="Region in"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={Number((inPoint ?? 0).toFixed(2))}
            aria-valuetext={formatClock(inPoint ?? 0)}
            onPointerDown={startEdge("in")}
            onKeyDown={nudge("in")}
          />
          <button
            type="button"
            className="v6t-handle"
            data-edge="out"
            style={{ left: `${outPct * 100}%` }}
            role="slider"
            aria-label="Region out"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={Number((outPoint ?? duration).toFixed(2))}
            aria-valuetext={formatClock(outPoint ?? duration)}
            onPointerDown={startEdge("out")}
            onKeyDown={nudge("out")}
          />
        </>
      ) : null}
      {markers && markers.length > 0 && duration > 0
        ? markers.map((marker) => (
            <span
              key={marker.id}
              className="v6t-marker"
              style={{
                left: `${(marker.inPoint / duration) * 100}%`,
                width: `${((marker.outPoint - marker.inPoint) / duration) * 100}%`,
              }}
              aria-hidden
            />
          ))
        : null}
    </div>
  );
}
