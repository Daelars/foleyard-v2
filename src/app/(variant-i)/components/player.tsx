"use client";

// app-v3 adapter for AudioPlayer in the V8 design: the transport is one
// foldable object whose round accent play never moves. Small is a 56px pill;
// full opens the same card into a deck with a seekable waveform. The bar keeps
// the verbs reached for between sounds (loop, collection, tag); volume,
// autoplay, speed and the queue fold into one `…`.
//
// Same props/ref contract and the shipped playback engine as before, so the
// queue, autoplay, favourites, collections and tags stay real.
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Ellipsis,
  FolderPlus,
  Heart,
  Pause,
  Play,
  Repeat,
  Search,
  SkipBack,
  SkipForward,
  Tag,
  X,
} from "lucide-react";

import { Scrubber } from "@/components/variant-i";
import { useAudioPlayback } from "@/components/AudioPlayer/use-audio-playback";
import type {
  AudioPlayerProps,
  AudioPlayerRef,
} from "@/components/AudioPlayer/types";
import { formatTime } from "@/lib/format";

import "./player.css";

export type { AudioPlayerProps, AudioPlayerRef } from "@/components/AudioPlayer/types";

type Mode = "full" | "small";
type LayerId = "loop" | "collection" | "tags" | "more";

/** Playback speeds. `playbackRate` is native HTMLAudioElement. */
const RATES = [
  { value: 0.5, label: "0.50×" },
  { value: 0.75, label: "0.75×" },
  { value: 1, label: "1.00×" },
  { value: 1.25, label: "1.25×" },
  { value: 1.5, label: "1.50×" },
] as const;

/** Transport scrubber bar pitch in px: 2px bar + 2px gap. */
const BAR_PITCH = 4;

/** The same downsampling as the scrubber, for the identity tile's peaks. */
function samplePeaks(data: readonly number[], barCount: number): number[] {
  if (data.length === 0) return [];
  const max = Math.max(1, ...data);
  const normalized = data.map((peak) => Math.min(1, peak / max));
  if (normalized.length <= barCount) return normalized;
  const bucket = normalized.length / barCount;
  return Array.from({ length: barCount }, (_, index) => {
    const start = Math.floor(index * bucket);
    const end = Math.floor((index + 1) * bucket);
    let peak = 0;
    for (let i = start; i < end; i += 1) {
      const value = normalized[i] ?? 0;
      if (value > peak) peak = value;
    }
    return peak;
  });
}

/**
 * Width-adaptive bar buckets for the scrubber: downsamples the full
 * 512-sample peaks to the available track width (barCount = width / 4px),
 * the same strategy the file-row waveform uses, so the transport shows the
 * same waveform shape as the row at any window size.
 */
function useAdaptivePeaks(data: readonly number[], trackRef: React.RefObject<HTMLDivElement | null>) {
  const [trackWidth, setTrackWidth] = useState(0);

  useLayoutEffect(() => {
    const node = trackRef.current;
    if (!node) return;
    const measure = () => setTrackWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [trackRef]);

  return useMemo(() => {
    if (data.length === 0) return [];
    const barCount = Math.max(16, Math.min(256, Math.floor((trackWidth || 1) / BAR_PITCH)));
    return samplePeaks(data, barCount);
  }, [data, trackWidth]);
}

/** One open layer at a time. A pointer outside the card and Escape close it. */
function usePlayerLayer(cardRef: React.RefObject<HTMLDivElement | null>) {
  const [open, setOpen] = useState<LayerId | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!cardRef.current?.contains(target)) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [cardRef, open]);

  return {
    open,
    toggle: (id: LayerId) =>
      setOpen((current) => (current === id ? null : id)),
    close: () => setOpen(null),
  };
}

export const V3AudioPlayer = forwardRef<AudioPlayerRef, AudioPlayerProps>(
  function V3AudioPlayer(props, ref) {
    const { selectedFile } = props;
    const [mode, setMode] = useState<Mode>("full");
    const [rate, setRate] = useState(1);
    const [loop, setLoop] = useState(false);

    if (!selectedFile) {
      return null;
    }

    return (
      <V3AudioPlayerContent
        ref={ref}
        key={selectedFile.id}
        {...props}
        selectedFile={selectedFile}
        mode={mode}
        onMode={setMode}
        rate={rate}
        onRate={setRate}
        loop={loop}
        onLoop={setLoop}
      />
    );
  },
);

const V3AudioPlayerContent = forwardRef<
  AudioPlayerRef,
  Omit<AudioPlayerProps, "selectedFile"> & {
    selectedFile: NonNullable<AudioPlayerProps["selectedFile"]>;
    mode: Mode;
    onMode: (next: Mode) => void;
    rate: number;
    onRate: (value: number) => void;
    loop: boolean;
    onLoop: (value: boolean) => void;
  }
>(function V3AudioPlayerContent(
  {
    selectedFile,
    onClose,
    onPlaybackChange,
    onEnded,
    onNext,
    onPrev,
    autoplay,
    onToggleAutoplay,
    nextTitle,
    onToggleFavorite,
    collections,
    onAddToCollection,
    onCreateCollection,
    tags = [],
    onToggleTag,
    mode,
    onMode,
    rate,
    onRate,
    loop,
    onLoop,
  },
  ref,
) {
  const playback = useAudioPlayback(selectedFile, onPlaybackChange, onEnded, {
    playbackRate: rate,
    loop,
  });

  useImperativeHandle(ref, () => ({
    togglePlayback: playback.togglePlayback,
  }));

  const cardRef = useRef<HTMLDivElement>(null);
  const layer = usePlayerLayer(cardRef);
  const [expanded, setExpanded] = useState<"speed" | null>(null);
  const [tagQuery, setTagQuery] = useState("");
  // `addToCollection` refetches collection counts, not files, so the chip keeps
  // the collection just filed into until the library reloads the file.
  const [filed, setFiled] = useState<{ id: string; name: string } | null>(null);

  const scrubberTrackRef = useRef<HTMLDivElement>(null);
  const peaks = useAdaptivePeaks(playback.waveformData, scrubberTrackRef);

  const duration = playback.effectiveDuration;
  const progress = Math.max(0, Math.min(1, playback.currentTime / Math.max(duration, 1)));
  const volumePercent = Math.round((playback.isMuted ? 0 : playback.volume) * 100);
  const rateLabel = RATES.find((entry) => entry.value === rate)?.label ?? "1.00×";

  const attachedIds = useMemo(
    () => new Set(selectedFile.tags.map((tag) => tag.id)),
    [selectedFile.tags],
  );
  const attachedName = selectedFile.tags[0]?.name ?? null;
  const filedCollection = filed ?? selectedFile.collections?.[0] ?? null;
  const shownTags = useMemo(() => {
    const query = tagQuery.trim().toLowerCase();
    return query ? tags.filter((tag) => tag.name.toLowerCase().includes(query)) : tags;
  }, [tagQuery, tags]);

  const smallMeta = [selectedFile.format, `${formatTime(playback.currentTime)} / ${formatTime(duration)}`]
    .filter(Boolean)
    .join(" · ");

  const more = (withLoop: boolean) => (
    <div className="v8p-menu">
      <label className="v8p-volume">
        <span>Volume</span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={volumePercent}
          aria-label="Volume"
          onChange={(event) => playback.handleVolumeChange(Number(event.target.value) / 100)}
        />
        <span className="v8p-volume-value mono">{volumePercent}%</span>
      </label>

      <button
        type="button"
        className="v8p-row"
        data-sub="true"
        aria-expanded={expanded === "speed"}
        onClick={() => setExpanded((current) => (current === "speed" ? null : "speed"))}
      >
        <span className="v8p-row-main">
          <span className="v8p-row-name">Speed</span>
          <span className="v8p-row-meta">{rateLabel}</span>
        </span>
        <ChevronRight
          aria-hidden
          className="v8p-row-chevron"
          data-open={expanded === "speed" ? "true" : undefined}
        />
      </button>
      {expanded === "speed"
        ? RATES.map((entry) => (
            <Row
              key={entry.value}
              name={entry.label}
              selected={rate === entry.value}
              onSelect={() => onRate(entry.value)}
            />
          ))
        : null}

      {withLoop ? (
        <>
          <div className="v8p-divider" role="separator" />
          <Row
            name="Loop file"
            meta="restart at the end"
            selected={loop}
            onSelect={() => onLoop(!loop)}
          />
        </>
      ) : null}

      <div className="v8p-divider" role="separator" />
      <Row
        name="Autoplay"
        meta="next sound when one ends"
        selected={autoplay}
        onSelect={() => onToggleAutoplay(!autoplay)}
      />

      <div className="v8p-divider" role="separator" />
      <ActionRow
        name="Previous sound"
        icon={<SkipBack aria-hidden />}
        onSelect={() => {
          layer.close();
          onPrev();
        }}
      />
      <ActionRow
        name="Next sound"
        icon={<SkipForward aria-hidden />}
        meta={nextTitle ? `next: ${nextTitle}` : undefined}
        onSelect={() => {
          layer.close();
          onNext();
        }}
      />

      <div className="v8p-divider" role="separator" />
      <ActionRow
        name="Close player"
        icon={<X aria-hidden />}
        onSelect={() => {
          layer.close();
          onClose();
        }}
      />
    </div>
  );

  const play = (
    <button
      type="button"
      className="v8p-round"
      aria-label={playback.isPlaying ? "Pause audio" : "Play audio"}
      title={playback.isPlaying ? "Pause" : "Play"}
      onClick={playback.togglePlayback}
    >
      {playback.isPlaying ? <Pause aria-hidden /> : <Play aria-hidden />}
    </button>
  );

  const moreAnchor = (withLoop: boolean, align: "start" | "end") => (
    <span className="v8p-anchor">
      <Chip
        icon={Ellipsis}
        label=""
        compact
        title="More controls"
        open={layer.open === "more"}
        onClick={() => layer.toggle("more")}
      />
      {layer.open === "more" ? (
        <Layer label="More controls" width={252} align={align}>
          {more(withLoop)}
        </Layer>
      ) : null}
    </span>
  );

  if (mode === "small") {
    return (
      <div
        ref={cardRef}
        className="v8p"
        data-mode="small"
        data-fy-player
        onDoubleClick={() => onMode("full")}
      >
        <div className="v8p-pill">
          <PeaksTile peaks={playback.waveformData} bars={9} pill />
          <span className="v8p-ident">
            <span className="v8p-name" title={selectedFile.filename}>
              {playback.title || selectedFile.filename}
            </span>
            <span className="v8p-sub mono">{smallMeta}</span>
          </span>
          {moreAnchor(true, "end")}
          <ModeToggle mode={mode} onMode={onMode} />
          {play}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      className="v8p"
      data-mode="full"
      data-fy-player
      onDoubleClick={() => onMode("small")}
    >
      <div className="v8p-deck">
        <PeaksTile peaks={playback.waveformData} bars={12} />
        <span className="v8p-ident">
          <span className="v8p-name" title={selectedFile.filename}>
            {playback.title || selectedFile.filename}
          </span>
          <span className="v8p-sub mono">{selectedFile.format ?? "—"}</span>
        </span>
        <div ref={scrubberTrackRef} className="v8p-wave">
          <Scrubber
            peaks={peaks}
            progress={progress}
            duration={Math.max(duration, 1)}
            onSeek={playback.handleSeek}
            label={`Seek through ${selectedFile.filename}`}
            height={58}
          />
        </div>
        <span className="v8p-clock mono">
          {formatTime(playback.currentTime)}
          <i>/</i>
          {formatTime(duration)}
        </span>
      </div>

      <div className="v8p-bar">
        <div className="v8p-chips">
          <span className="v8p-anchor">
            <Chip
              icon={Repeat}
              label={loop ? "Looping" : "Loop"}
              pressed={loop}
              open={layer.open === "loop"}
              onClick={() => layer.toggle("loop")}
            />
            {layer.open === "loop" ? (
              <Layer label="Loop" width={232}>
                <div className="v8p-menu">
                  <div className="v8p-section">Loop</div>
                  <Row
                    name="Off"
                    meta="play once"
                    selected={!loop}
                    onSelect={() => {
                      onLoop(false);
                      layer.close();
                    }}
                  />
                  <Row
                    name="Loop file"
                    meta="restart at the end"
                    selected={loop}
                    onSelect={() => {
                      onLoop(true);
                      layer.close();
                    }}
                  />
                </div>
              </Layer>
            ) : null}
          </span>

          <span className="v8p-chip-divider" aria-hidden />

          <span className="v8p-anchor">
            <Chip
              icon={FolderPlus}
              label={filedCollection?.name ?? "Add to"}
              open={layer.open === "collection"}
              onClick={() => layer.toggle("collection")}
            />
            {layer.open === "collection" ? (
              <Layer label="Add to collection" width={252}>
                <div className="v8p-menu">
                  <div className="v8p-section">Collections</div>
                  {collections.length === 0 ? (
                    <p className="v8p-empty">No collections yet.</p>
                  ) : (
                    collections.map((collection) => (
                      <Row
                        key={collection.id}
                        name={collection.name}
                        selected={filedCollection?.id === collection.id}
                        meta={
                          collection.isSmart
                            ? "Smart"
                            : typeof collection.fileCount === "number"
                              ? `${collection.fileCount} ${collection.fileCount === 1 ? "file" : "files"}`
                              : undefined
                        }
                        onSelect={() => {
                          setFiled({ id: collection.id, name: collection.name });
                          layer.close();
                          void onAddToCollection(collection.id);
                        }}
                      />
                    ))
                  )}
                  {onCreateCollection ? (
                    <>
                      <div className="v8p-divider" role="separator" />
                      <ActionRow
                        name="New collection…"
                        icon={<FolderPlus aria-hidden />}
                        onSelect={() => {
                          layer.close();
                          onCreateCollection();
                        }}
                      />
                    </>
                  ) : null}
                </div>
              </Layer>
            ) : null}
          </span>

          <span className="v8p-anchor">
            <Chip
              icon={Tag}
              label={attachedName ? `#${attachedName}` : "Tag"}
              open={layer.open === "tags"}
              onClick={() => layer.toggle("tags")}
            />
            {layer.open === "tags" ? (
              <Layer label="Tags" width={304}>
                <label className="v8p-search">
                  <Search aria-hidden />
                  <input
                    type="search"
                    value={tagQuery}
                    placeholder="Search tags…"
                    aria-label="Search tags"
                    onChange={(event) => setTagQuery(event.target.value)}
                  />
                </label>
                <div className="v8p-layer-list">
                  {shownTags.length === 0 ? (
                    <p className="v8p-empty">No tag matches.</p>
                  ) : (
                    shownTags.map((tag) => (
                      <Row
                        key={tag.id}
                        name={`#${tag.name}`}
                        selected={attachedIds.has(tag.id)}
                        onSelect={() => void onToggleTag?.(selectedFile.id, tag.id)}
                      />
                    ))
                  )}
                </div>
              </Layer>
            ) : null}
          </span>

          {moreAnchor(false, "start")}
        </div>

        <div className="v8p-end">
          <ModeToggle mode={mode} onMode={onMode} />
          <button
            type="button"
            className="v8p-icon"
            aria-label={selectedFile.isFavorite ? "Unfavourite" : "Favourite"}
            aria-pressed={selectedFile.isFavorite}
            title={selectedFile.isFavorite ? "Unfavourite" : "Favourite"}
            onClick={() => void onToggleFavorite(selectedFile.id)}
          >
            <Heart
              aria-hidden
              className={selectedFile.isFavorite ? "v8p-heart-on" : undefined}
            />
          </button>
          <span
            className="v8p-ring"
            role="img"
            aria-label={`${Math.round(progress * 100)}% through the sound`}
            title={`${Math.round(progress * 100)}%`}
          >
            <svg viewBox="0 0 18 18" aria-hidden>
              <circle cx="9" cy="9" r="6.6" className="v8p-ring-track" />
              <circle
                cx="9"
                cy="9"
                r="6.6"
                className="v8p-ring-arc"
                strokeDasharray={`${2 * Math.PI * 6.6 * progress} ${2 * Math.PI * 6.6}`}
                transform="rotate(-90 9 9)"
              />
            </svg>
          </span>
          {play}
        </div>
      </div>
    </div>
  );
});

// --- Controls ---------------------------------------------------------------

function PeaksTile({
  peaks,
  bars,
  pill = false,
}: {
  peaks: readonly number[];
  bars: number;
  pill?: boolean;
}) {
  const shown = useMemo(() => samplePeaks(peaks, bars), [bars, peaks]);
  return (
    <span className="v8p-tile" data-size={pill ? "pill" : undefined} aria-hidden>
      <span className="v8p-tile-bars">
        {shown.map((peak, index) => (
          <i key={index} style={{ height: `${Math.max(8, peak * 100)}%` }} />
        ))}
      </span>
    </span>
  );
}

function Chip({
  icon: Icon,
  label,
  open,
  pressed,
  compact = false,
  title,
  onClick,
}: {
  icon: typeof Repeat;
  label: string;
  open?: boolean;
  pressed?: boolean;
  compact?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="v8p-chip"
      data-open={open ? "true" : "false"}
      data-compact={compact ? "true" : undefined}
      aria-pressed={pressed}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-label={label ? undefined : title}
      title={title}
      onClick={onClick}
    >
      <Icon aria-hidden />
      <span className="v8p-chip-label">{label}</span>
      {label ? <ChevronDown aria-hidden className="v8p-chip-chevron" /> : null}
    </button>
  );
}

function Layer({
  label,
  width,
  align = "start",
  children,
}: {
  label: string;
  width: number;
  align?: "start" | "end";
  children: ReactNode;
}) {
  return (
    <div
      className="v8p-layer"
      data-align={align}
      style={{ "--v8p-layer-w": `${width}px` } as CSSProperties}
      role="dialog"
      aria-label={label}
    >
      <div className="v8p-layer-body">{children}</div>
    </div>
  );
}

function Row({
  name,
  meta,
  selected = false,
  onSelect,
}: {
  name: string;
  meta?: string;
  selected?: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" className="v8p-row" aria-pressed={selected} onClick={onSelect}>
      <span className="v8p-row-main">
        <span className="v8p-row-name">{name}</span>
        {meta ? <span className="v8p-row-meta">{meta}</span> : null}
      </span>
      {selected ? <Check aria-hidden className="v8p-check" /> : null}
    </button>
  );
}

function ActionRow({
  name,
  icon,
  meta,
  onSelect,
}: {
  name: string;
  icon: ReactNode;
  meta?: string;
  onSelect: () => void;
}) {
  return (
    <button type="button" className="v8p-row" onClick={onSelect}>
      <span className="v8p-row-main">
        <span className="v8p-row-name">
          {icon}
          {name}
        </span>
        {meta ? <span className="v8p-row-meta">{meta}</span> : null}
      </span>
    </button>
  );
}

function ModeToggle({ mode, onMode }: { mode: Mode; onMode: (next: Mode) => void }) {
  const full = mode === "full";
  return (
    <button
      type="button"
      className="v8p-icon"
      aria-label={full ? "Collapse player" : "Expand player"}
      title={full ? "Collapse" : "Expand"}
      onClick={() => onMode(full ? "small" : "full")}
    >
      {full ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
    </button>
  );
}
