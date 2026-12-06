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
  Pause,
  Play,
  Repeat,
  Search,
  SkipBack,
  SkipForward,
  Star,
  Tag,
  X,
} from "lucide-react";

import { useAudioPlayback } from "@/components/AudioPlayer/use-audio-playback";
import type {
  AudioPlayerProps,
  AudioPlayerRef,
} from "@/components/AudioPlayer/types";

import { DotChart } from "@/components/dotlight";

import "./player.css";

export type { AudioPlayerProps, AudioPlayerRef } from "@/components/AudioPlayer/types";

type Mode = "full" | "small";
type LayerId = "loop" | "collection" | "tags" | "more";

/**
 * `/api/files` carries the technical columns the deck's meta line reads, but
 * the shared player record type predates them, so the adapter widens it here
 * rather than in the component library.
 */
type PlayerFile = NonNullable<AudioPlayerProps["selectedFile"]> & {
  sampleRate?: number | null;
  channels?: number | null;
};

/** Bars the deck's waveform draws, the prototype's fixed count. */
const DECK_BARS = 150;
/** Bars the identity tile draws, full and small. */
const TILE_BARS = 12;
const PILL_TILE_BARS = 9;

/** Playback speeds. `playbackRate` is native HTMLAudioElement. */
const RATES = [
  { value: 0.5, label: "0.50×" },
  { value: 0.75, label: "0.75×" },
  { value: 1, label: "1.00×" },
  { value: 1.25, label: "1.25×" },
  { value: 1.5, label: "1.50×" },
] as const;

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
 * Artwork tones for the tile, keyed by the file id. The player's tile is the
 * same artwork the table's rows draw, so the two read as one library.
 */
const TILE_TONES: ReadonlyArray<readonly [string, string]> = [
  ["#1e3a38", "#12211f"],
  ["#3a2a22", "#251a14"],
  ["#282b42", "#191b2b"],
  ["#3a3220", "#251f13"],
  ["#2a3325", "#1b2117"],
  ["#332639", "#211a25"],
  ["#22303a", "#161f26"],
  ["#3a2428", "#25171a"],
];

type ToneStyle = CSSProperties & { "--v8p-tone-a": string; "--v8p-tone-b": string };

function tileTone(fileId: string): ToneStyle {
  let hash = 0;
  for (let index = 0; index < fileId.length; index += 1) {
    hash = (hash * 31 + fileId.charCodeAt(index)) >>> 0;
  }
  const [from, to] = TILE_TONES[hash % TILE_TONES.length];
  return { "--v8p-tone-a": from, "--v8p-tone-b": to };
}

/** Zero-padded mm:ss, the prototype's clock. */
function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** "48 kHz" from the file's real sample rate; null when the scan has none. */
function formatSampleRate(hz: number | null | undefined): string | null {
  if (typeof hz !== "number" || !Number.isFinite(hz) || hz <= 0) return null;
  return `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)} kHz`;
}

/** "Mono", "Stereo", or the raw count for anything wider. */
function formatChannels(channels: number | null | undefined): string | null {
  if (typeof channels !== "number" || !Number.isFinite(channels) || channels <= 0) {
    return null;
  }
  if (channels === 1) return "Mono";
  if (channels === 2) return "Stereo";
  return `${channels} ch`;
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
    const { selectedFile, ...rest } = props;
    const [mode, setMode] = useState<Mode>("full");
    const [rate, setRate] = useState(1);
    const [loop, setLoop] = useState(false);

    if (!selectedFile) {
      return (
        <V3AudioPlayerEmpty
          ref={ref}
          {...rest}
          mode={mode}
          onMode={setMode}
          rate={rate}
          onRate={setRate}
          loop={loop}
          onLoop={setLoop}
        />
      );
    }

    return (
      <V3AudioPlayerContent
        ref={ref}
        key={selectedFile.id}
        {...rest}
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

  const file = selectedFile as PlayerFile;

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

  // The deck's meta line: the real technical columns, and nothing invented for
  // a file whose metadata the scan has not read yet.
  const technicalMeta = [
    selectedFile.format ? selectedFile.format.toUpperCase() : null,
    formatSampleRate(file.sampleRate),
    formatChannels(file.channels),
  ]
    .filter(Boolean)
    .join(" · ");

  const smallMeta = [
    selectedFile.format ? selectedFile.format.toUpperCase() : null,
    `${formatClock(playback.currentTime)} / ${formatClock(duration)}`,
  ]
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
    <RoundPlay playing={playback.isPlaying} onClick={playback.togglePlayback} />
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
          <PeaksTile
            fileId={selectedFile.id}
            peaks={playback.waveformData}
            bars={PILL_TILE_BARS}
            pill
          />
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
        <PeaksTile
          fileId={selectedFile.id}
          peaks={playback.waveformData}
          bars={TILE_BARS}
        />
        <span className="v8p-ident">
          <span className="v8p-name" title={selectedFile.filename}>
            {playback.title || selectedFile.filename}
          </span>
          <span className="v8p-sub mono">{technicalMeta || "—"}</span>
        </span>
        <DeckWave
          peaks={playback.waveformData}
          progress={progress}
          duration={duration}
          onSeek={playback.handleSeek}
          label={`Seek through ${selectedFile.filename}`}
        />
        <span className="v8p-clock mono">
          {formatClock(playback.currentTime)}
          <i>/</i>
          {formatClock(duration)}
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
            <Star
              aria-hidden
              className={selectedFile.isFavorite ? "v8p-star-on" : undefined}
            />
          </button>
          <ProgressRing progress={progress} />
          {play}
        </div>
      </div>
    </div>
  );
});

// --- Controls ---------------------------------------------------------------

/**
 * The prototype's deck with nothing loaded (`transport.tsx`'s `PillTransport`
 * with `asset: null`): "No sound selected" over a dash meta line, an empty
 * wave, the zero clock, the collection/tag chips disabled and the round play
 * still in place. Settings that stand on their own (loop, speed, autoplay)
 * stay real; every verb that needs a sound is disabled instead of faking one.
 */
const V3AudioPlayerEmpty = forwardRef<
  AudioPlayerRef,
  Omit<AudioPlayerProps, "selectedFile"> & {
    mode: Mode;
    onMode: (next: Mode) => void;
    rate: number;
    onRate: (value: number) => void;
    loop: boolean;
    onLoop: (value: boolean) => void;
  }
>(function V3AudioPlayerEmpty(
  { autoplay, onToggleAutoplay, mode, onMode, rate, onRate, loop, onLoop },
  ref,
) {
  useImperativeHandle(ref, () => ({ togglePlayback: () => {} }));

  const cardRef = useRef<HTMLDivElement>(null);
  const layer = usePlayerLayer(cardRef);
  const [expanded, setExpanded] = useState<"speed" | null>(null);
  const rateLabel = RATES.find((entry) => entry.value === rate)?.label ?? "1.00×";

  const loopAnchor = (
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
  );

  const moreAnchor = (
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
        <Layer
          label="More controls"
          width={252}
          align={mode === "small" ? "end" : "start"}
        >
          <div className="v8p-menu">
            <button
              type="button"
              className="v8p-row"
              data-sub="true"
              aria-expanded={expanded === "speed"}
              onClick={() =>
                setExpanded((current) => (current === "speed" ? null : "speed"))
              }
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

            <div className="v8p-divider" role="separator" />
            <Row
              name="Autoplay"
              meta="next sound when one ends"
              selected={autoplay}
              onSelect={() => onToggleAutoplay(!autoplay)}
            />
          </div>
        </Layer>
      ) : null}
    </span>
  );

  const play = <RoundPlay playing={false} disabled onClick={() => {}} />;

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
          <span className="v8p-ident">
            <span className="v8p-name">No sound selected</span>
            <span className="v8p-sub mono">—</span>
          </span>
          {moreAnchor}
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
        <span className="v8p-ident">
          <span className="v8p-name">No sound selected</span>
          <span className="v8p-sub mono">—</span>
        </span>
        <div className="v8p-wave">
          <div aria-hidden className="v8p-wave-bars" />
          <input
            type="range"
            className="v8p-wave-input"
            min={0}
            max={1000}
            step={4}
            value={0}
            aria-label="Scrub the deck"
            disabled
            onChange={() => {}}
          />
        </div>
        <span className="v8p-clock mono">
          {formatClock(0)}
          <i>/</i>
          {formatClock(0)}
        </span>
      </div>

      <div className="v8p-bar">
        <div className="v8p-chips">
          {loopAnchor}

          <span className="v8p-chip-divider" aria-hidden />

          <Chip icon={FolderPlus} label="Add to" disabled onClick={() => {}} />
          <Chip icon={Tag} label="Tag" disabled onClick={() => {}} />

          {moreAnchor}
        </div>

        <div className="v8p-end">
          <ModeToggle mode={mode} onMode={onMode} />
          <button
            type="button"
            className="v8p-icon"
            aria-label="Favourite"
            title="Favourite"
            disabled
          >
            <Star aria-hidden />
          </button>
          <ProgressRing progress={0} />
          {play}
        </div>
      </div>
    </div>
  );
});

/** The round accent play: the one verb that never hides. */
function RoundPlay({
  playing,
  disabled,
  onClick,
}: {
  playing: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="v8p-round"
      aria-label={playing ? "Pause audio" : "Play audio"}
      title={playing ? "Pause" : "Play"}
      disabled={disabled}
      onClick={onClick}
    >
      {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
    </button>
  );
}

/** The ring beside play: how far through the sound the deck is. */
function ProgressRing({ progress }: { progress: number }) {
  const circumference = 2 * Math.PI * 6.6;
  return (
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
          strokeDasharray={`${circumference * progress} ${circumference}`}
          transform="rotate(-90 9 9)"
        />
      </svg>
    </span>
  );
}

/** The file's artwork: a deterministic tone with its real waveform over it. */
function PeaksTile({
  fileId,
  peaks,
  bars,
  pill = false,
}: {
  fileId: string;
  peaks: readonly number[];
  bars: number;
  pill?: boolean;
}) {
  const shown = useMemo(() => samplePeaks(peaks, bars), [bars, peaks]);
  return (
    <span
      className="v8p-tile"
      data-size={pill ? "pill" : undefined}
      style={tileTone(fileId)}
      aria-hidden
    >
      <span className="v8p-tile-bars">
        {shown.map((peak, index) => (
          <i key={index} style={{ height: `${Math.max(4, peak * 100).toFixed(1)}%` }} />
        ))}
      </span>
    </span>
  );
}

/**
 * The deck's waveform: the real peaks, played bars in the accent, with the
 * prototype's invisible range input over them so the whole strip seeks.
 */
function DeckWave({
  peaks,
  progress,
  duration,
  onSeek,
  label,
}: {
  peaks: readonly number[];
  progress: number;
  duration: number;
  onSeek: (seconds: number) => void;
  label: string;
}) {
  const shown = useMemo(() => samplePeaks(peaks, DECK_BARS), [peaks]);
  const pct = Math.max(0, Math.min(1, progress));

  return (
    <div className="v8p-wave">
      <div aria-hidden className="v8p-wave-bars">
        <DotChart
          data={shown}
          height={58}
          dot={2}
          gap={1.4}
          glow={0.9}
          color="teal"
        />
        <span className="v8p-wave-head" style={{ left: `${pct * 100}%` }} />
      </div>
      <input
        type="range"
        className="v8p-wave-input"
        min={0}
        max={1000}
        step={4}
        value={Math.round(pct * 1000)}
        aria-label={label}
        aria-valuetext={`${formatClock(pct * duration)} of ${formatClock(duration)}`}
        onChange={(event) => {
          if (duration > 0) onSeek((Number(event.target.value) / 1000) * duration);
        }}
      />
    </div>
  );
}

function Chip({
  icon: Icon,
  label,
  open,
  pressed,
  compact = false,
  disabled = false,
  title,
  onClick,
}: {
  icon: typeof Repeat;
  label: string;
  open?: boolean;
  pressed?: boolean;
  compact?: boolean;
  disabled?: boolean;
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
      disabled={disabled}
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
