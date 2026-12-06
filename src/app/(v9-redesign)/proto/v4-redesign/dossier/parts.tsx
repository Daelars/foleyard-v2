"use client";

// PROTOTYPE ONLY — primitives shared by the three dossier variants.
//
// The reference is the v3 dossier: a tone-coloured hero card, a real 54px
// play target, 14px copy, 16px panel headings, coloured tag origins. These are
// the same primitives the three variants restyle; A and C stack the reference
// panels, B turns them into a workbench.

import { useEffect, useRef, useState } from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  Folder,
  Pause,
  Play,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";

import { toneFor } from "../../v3-redesign/components/artwork";
import { Waveform } from "../../v3-redesign/components/waveform";
import type { PlaybackApi } from "../../v3-redesign/use-playback";
import {
  COLLECTIONS,
  type Asset,
  type AssetTag,
} from "../../v3-redesign/fixtures";
import {
  ACTOR_LABEL,
  ORIGIN_LABEL,
  blindOrder,
  clock,
  samplePeaks,
  splitEvent,
  usedIn,
  type Similar,
  type Usage,
} from "./data";
import type { Workbench } from "./workbench";

export type DossierProps = {
  asset: Asset;
  collections: string[];
  tags: AssetTag[];
  suggestions: string[];
  similar: Similar[];
  playback: PlaybackApi;
  work: Workbench;
  features: boolean;
  onAudition: () => void;
  onSeek: (fraction: number) => void;
  onAddTag: (name: string) => void;
  onFile: (collection: string) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
};

// --- Transport --------------------------------------------------------------

export function PlayButton({
  playing,
  onClick,
  size = 54,
  label,
}: {
  playing: boolean;
  onClick: () => void;
  size?: number;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="ds-play"
      style={{ width: size, height: size, flex: `0 0 ${size}px` }}
      aria-pressed={playing}
      aria-label={label ?? (playing ? "Pause" : "Play")}
      onClick={onClick}
    >
      {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
    </button>
  );
}

// --- Wave band --------------------------------------------------------------

type Edge = "in" | "out";

export function Band({
  asset,
  position,
  duration,
  inPoint,
  outPoint,
  loop,
  diff,
  editable,
  height,
  onSeek,
  onRegion,
}: {
  asset: Asset;
  position: number;
  duration: number;
  inPoint: number;
  outPoint: number;
  loop: boolean;
  diff?: Asset | null;
  editable: boolean;
  height: number;
  onSeek: (fraction: number) => void;
  onRegion?: (next: { inPoint: number; outPoint: number }) => void;
}) {
  const band = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ edge: Edge; other: number } | null>(null);

  useEffect(() => {
    if (!drag || !onRegion) return;
    const move = (event: PointerEvent) => {
      const rect = band.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return;
      const fraction = Math.min(
        1,
        Math.max(0, (event.clientX - rect.left) / rect.width),
      );
      const seconds = fraction * duration;
      if (drag.edge === "in") {
        onRegion({
          inPoint: Math.min(seconds, drag.other - 0.1),
          outPoint: drag.other,
        });
      } else {
        onRegion({
          inPoint: drag.other,
          outPoint: Math.max(seconds, drag.other + 0.1),
        });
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
    if (!onRegion) return;
    event.preventDefault();
    event.currentTarget.focus();
    setDrag({ edge, other: edge === "in" ? outPoint : inPoint });
  };

  const nudge = (edge: Edge) => (event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (!onRegion) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step =
      (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : 1);
    if (edge === "in") {
      onRegion({ inPoint: inPoint + step, outPoint });
    } else {
      onRegion({ inPoint, outPoint: outPoint + step });
    }
  };

  const inPct = Math.min(100, Math.max(0, (inPoint / duration) * 100));
  const outPct = Math.min(100, Math.max(inPct, (outPoint / duration) * 100));
  const progress = duration > 0 ? position / duration : 0;

  return (
    <div className="ds-band" data-drag={drag ? "true" : "false"}>
      <div className="ds-band-track" ref={band}>
        {diff ? (
          <DiffWave
            asset={asset}
            other={diff}
            progress={progress}
            duration={duration}
            height={height}
            onSeek={onSeek}
          />
        ) : (
          <Waveform
            peaks={asset.peaks}
            progress={progress}
            height={height}
            bars={96}
            duration={duration}
            onSeek={onSeek}
            label={`Scrub ${asset.filename}`}
          />
        )}

        {editable ? (
          <>
            <span
              className="ds-shade"
              style={{ left: 0, width: `${inPct}%` }}
              aria-hidden
            />
            <span
              className="ds-shade"
              style={{ left: `${outPct}%`, right: 0 }}
              aria-hidden
            />
            {loop ? (
              <span
                className="ds-loop"
                style={{ left: `${inPct}%`, width: `${outPct - inPct}%` }}
                aria-hidden
              />
            ) : null}
            <span
              className="ds-handle"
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
              className="ds-handle"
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
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Mirrored diff: this file above the centre line, the neighbour below. */
function DiffWave({
  asset,
  other,
  progress,
  duration,
  height,
  onSeek,
}: {
  asset: Asset;
  other: Asset;
  progress: number;
  duration: number;
  height: number;
  onSeek: (fraction: number) => void;
}) {
  const bars = 88;
  const shown = samplePeaks(asset.peaks, bars);
  const theirs = samplePeaks(other.peaks, bars);
  const pct = Math.max(0, Math.min(1, progress));

  return (
    <div className="ds-diff" style={{ height }}>
      <div className="ds-diff-bars" aria-hidden>
        {shown.map((peak, index) => (
          <span key={index} className="ds-diff-col">
            <i
              data-on={(index + 0.5) / shown.length <= pct}
              style={{ height: `${Math.max(3, peak * 48).toFixed(1)}%` }}
            />
            <i
              className="ds-diff-other"
              style={{
                height: `${Math.max(3, (theirs[index] ?? 0) * 48).toFixed(1)}%`,
              }}
            />
          </span>
        ))}
      </div>
      <input
        type="range"
        className="fy-wave-input"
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
    </div>
  );
}

export function CloseDossier({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      className="ds-close"
      onClick={onClose}
      aria-label="Close dossier"
      title="Close dossier (Esc)"
    >
      <X aria-hidden />
    </button>
  );
}

// --- Tag chips and rows -----------------------------------------------------

export function TagChip({ tag }: { tag: AssetTag }) {
  return (
    <span className="ds-chip" data-origin={tag.origin}>
      <span className="ds-chip-dot" aria-hidden />
      <span className="ds-chip-name">{tag.name}</span>
      <span className="ds-chip-origin">
        {ORIGIN_LABEL[tag.origin]}
        {typeof tag.confidence === "number"
          ? ` ${tag.confidence.toFixed(2)}`
          : ""}
      </span>
    </span>
  );
}

export function TagsSection({
  tags,
  suggestions,
  layout,
  features,
  rejected,
  onAddTag,
  onReject,
}: {
  tags: AssetTag[];
  suggestions: string[];
  layout: "chips" | "rows";
  features: boolean;
  rejected: string[];
  onAddTag: (name: string) => void;
  onReject: (name: string) => void;
}) {
  const open = suggestions.filter((name) => !rejected.includes(name));

  return (
    <section className="ds-sec ds-sec--tags">
      <h2>
        Tags <span className="mono">{tags.length}</span>
      </h2>

      {layout === "chips" ? (
        <div className="ds-chips">
          {tags.map((tag) => (
            <TagChip key={`${tag.name}-${tag.origin}`} tag={tag} />
          ))}

          {open.map((name) =>
            features ? (
              <span key={name} className="ds-chip ds-chip--suggest">
                <button
                  type="button"
                  className="ds-chip-main"
                  onClick={() => onAddTag(name)}
                  title={`Accept ${name}`}
                >
                  <Plus aria-hidden />
                  {name}
                </button>
                <button
                  type="button"
                  className="ds-chip-x"
                  onClick={() => onReject(name)}
                  aria-label={`Reject ${name}`}
                  title={`Reject ${name}`}
                >
                  <X aria-hidden />
                </button>
              </span>
            ) : (
              <button
                key={name}
                type="button"
                className="ds-chip ds-chip--add"
                onClick={() => onAddTag(name)}
              >
                <Plus aria-hidden />
                {name}
              </button>
            ),
          )}

          {tags.length === 0 && open.length === 0 ? (
            <span className="ds-empty">No tags yet</span>
          ) : null}
        </div>
      ) : (
        <>
          <ul className="ds-taglist">
            {tags.map((tag) => (
              <li key={`${tag.name}-${tag.origin}`}>
                <span className="ds-tagname">{tag.name}</span>
                <span className="ds-origin" data-origin={tag.origin}>
                  {ORIGIN_LABEL[tag.origin]}
                  {typeof tag.confidence === "number"
                    ? ` ${tag.confidence.toFixed(2)}`
                    : ""}
                </span>
              </li>
            ))}
            {tags.length === 0 ? <li className="ds-empty">No tags yet</li> : null}
          </ul>

          {open.length > 0 ? (
            <div className="ds-suggest">
              {open.map((name) => (
                <span key={name} className="ds-suggest-item">
                  <button
                    type="button"
                    className="ds-suggest-add"
                    onClick={() => onAddTag(name)}
                    title={`Accept ${name}`}
                  >
                    <Plus aria-hidden />
                    {name}
                  </button>
                  {features ? (
                    <button
                      type="button"
                      className="ds-suggest-x"
                      onClick={() => onReject(name)}
                      aria-label={`Reject ${name}`}
                      title={`Reject ${name}`}
                    >
                      <X aria-hidden />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

// --- Similar ----------------------------------------------------------------

export function SimilarSection({
  similar,
  onOpen,
  tone,
  children,
}: {
  similar: Similar[];
  onOpen: (id: string) => void;
  tone?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="ds-sec ds-sec--similar">
      <h2>
        Similar <span className="mono">{similar.length}</span>
      </h2>

      {children}

      <ul className="ds-sims">
        {similar.map((item) => (
          <li key={item.asset.id}>
            <button
              type="button"
              className="ds-sim"
              onClick={() => onOpen(item.asset.id)}
              title={item.asset.filename}
            >
              <span
                className="ds-sim-wave"
                style={tone ? { color: toneFor(item.asset).ink } : undefined}
                aria-hidden
              >
                <Waveform peaks={item.asset.peaks} bars={14} height={24} dim />
              </span>
              <span className="ds-sim-body">
                <span className="ds-sim-name">{item.asset.filename}</span>
                <span className="ds-sim-note">{item.note}</span>
              </span>
              <span className="ds-sim-score mono">
                {item.score.toFixed(2)}
              </span>
            </button>
          </li>
        ))}
        {similar.length === 0 ? (
          <li className="ds-empty">Nothing close yet</li>
        ) : null}
      </ul>
    </section>
  );
}

// --- History ----------------------------------------------------------------

export function HistorySection({ asset }: { asset: Asset }) {
  const events = asset.tagEvents.map(splitEvent);

  return (
    <section className="ds-sec ds-sec--history">
      <h2>
        History <span className="mono">{events.length}</span>
      </h2>
      <ol className="ds-ledger">
        {events.map((event, index) => (
          <li key={`${event.actor}-${index}`} data-actor={event.actor}>
            <span className="ds-ledger-dot" aria-hidden />
            <span className="ds-ledger-text">{event.text}</span>
            <span className="ds-ledger-actor mono">
              {ACTOR_LABEL[event.actor]}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// --- Placement --------------------------------------------------------------

export function UsedSection({
  asset,
  collections,
  features,
  onFile,
}: {
  asset: Asset;
  collections: string[];
  features: boolean;
  onFile: (collection: string) => void;
}) {
  const usage = usedIn(asset, collections);

  return (
    <section className="ds-sec ds-sec--used">
      <h2>{features ? "Used in" : "Filed to"}</h2>

      {features ? (
        <ul className="ds-use">
          {usage.map((item: Usage) => (
            <li key={`${item.kind}:${item.label}`}>
              <span className="ds-use-name">{item.label}</span>
              <span className="ds-use-kind mono">{item.kind}</span>
            </li>
          ))}
          {usage.length === 0 ? (
            <li className="ds-empty">Not filed anywhere yet</li>
          ) : null}
        </ul>
      ) : null}

      <div className="ds-filed">
        {COLLECTIONS.map((collection) => (
          <button
            key={collection.id}
            type="button"
            data-active={collections.includes(collection.name)}
            onClick={() => onFile(collection.name)}
          >
            <Folder aria-hidden />
            {collection.name}
          </button>
        ))}
      </div>
    </section>
  );
}

// --- Blind comparison -------------------------------------------------------

export function Blind({
  asset,
  similar,
  playback,
  pick,
  onPick,
  onReset,
}: {
  asset: Asset;
  similar: Similar;
  playback: PlaybackApi;
  pick: 1 | 2 | null;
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
    <div className="ds-blind" data-revealed={revealed}>
      <div className="ds-blind-slots">
        {slots.map((slot, index) => {
          const num = (index + 1) as 1 | 2;
          return (
            <div key={slot.id} className="ds-blind-slot">
              <button
                type="button"
                className="ds-blind-hear"
                onClick={() => hear(slot)}
                aria-label={`Hear ${num}`}
                title={`Hear ${num}`}
              >
                <Play aria-hidden />
              </button>
              <span className="ds-blind-num mono">{num}</span>
              <span className="ds-blind-figure">
                <span className="ds-blind-wave" aria-hidden>
                  <Waveform peaks={slot.peaks} bars={40} height={16} dim />
                </span>
                {revealed ? (
                  <span className="ds-blind-name" title={slot.filename}>
                    {slot.id === asset.id ? "this file" : slot.filename}
                  </span>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>

      {revealed ? (
        <div className="ds-blind-result">
          <span className="ds-blind-score mono">{similar.score.toFixed(2)}</span>
          <span className="ds-blind-word">similarity</span>
          <button
            type="button"
            className="ds-blind-again"
            onClick={onReset}
            aria-label="Compare again"
            title="Compare again"
          >
            <RotateCcw aria-hidden />
          </button>
        </div>
      ) : (
        <div className="ds-blind-ask">
          <span>Which is closer?</span>
          <span className="ds-blind-ask-buttons">
            <button type="button" onClick={() => onPick(1)} aria-label="Pick 1">
              1
            </button>
            <button type="button" onClick={() => onPick(2)} aria-label="Pick 2">
              2
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

// --- Regions ----------------------------------------------------------------

export function RegionBar({
  regions,
  inPoint,
  outPoint,
  onApply,
  onRemove,
}: {
  regions: Workbench["regions"];
  inPoint: number;
  outPoint: number;
  onApply: (region: Workbench["regions"][number]) => void;
  onRemove: (id: number) => void;
}) {
  if (regions.length === 0) return null;

  return (
    <div className="ds-regionbar">
      {regions.map((region, index) => (
        <span
          key={region.id}
          className="ds-region"
          data-active={
            Math.abs(region.inPoint - inPoint) < 0.01 &&
            Math.abs(region.outPoint - outPoint) < 0.01
          }
        >
          <button
            type="button"
            className="mono"
            onClick={() => onApply(region)}
            title={`Apply region ${index + 1}`}
          >
            {index + 1} · {clock(region.inPoint, true)}–
            {clock(region.outPoint, true)}
          </button>
          <button
            type="button"
            className="ds-region-x"
            onClick={() => onRemove(region.id)}
            aria-label={`Remove region ${index + 1}`}
            title={`Remove region ${index + 1}`}
          >
            <X aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}

// --- Keyboard ---------------------------------------------------------------

export type KeyHandlers = {
  toggle: () => void;
  seekBy: (seconds: number) => void;
  setIn: () => void;
  setOut: () => void;
  pick?: (slot: 1 | 2) => void;
};

/** A null component, so only the variants that claim a keyboard mount it. */
export function Keys(handlers: KeyHandlers) {
  useDossierKeys(handlers);
  return null;
}

function useDossierKeys(handlers: KeyHandlers) {
  const ref = useRef(handlers);

  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target) {
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      const key = event.key.toLowerCase();

      if (key === " " || key === "spacebar") {
        event.preventDefault();
        ref.current.toggle();
        return;
      }

      switch (key) {
        case "j":
          event.preventDefault();
          ref.current.seekBy(-2);
          break;
        case "l":
          event.preventDefault();
          ref.current.seekBy(2);
          break;
        case "k":
          event.preventDefault();
          ref.current.toggle();
          break;
        case "i":
          event.preventDefault();
          ref.current.setIn();
          break;
        case "o":
          event.preventDefault();
          ref.current.setOut();
          break;
        case "1":
          ref.current.pick?.(1);
          break;
        case "2":
          ref.current.pick?.(2);
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export function KeyHints() {
  return (
    <div className="ds-keys">
      <span>
        <kbd className="ds-key">space</kbd>play
      </span>
      <span>
        <kbd className="ds-key">j</kbd>
        <kbd className="ds-key">l</kbd>±2s
      </span>
      <span>
        <kbd className="ds-key">i</kbd>
        <kbd className="ds-key">o</kbd>in · out
      </span>
      <span>
        <kbd className="ds-key">1</kbd>
        <kbd className="ds-key">2</kbd>compare
      </span>
    </div>
  );
}

// --- Small pieces -----------------------------------------------------------

export function Toggle({
  on,
  onClick,
  label,
  title,
  icon,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  title?: string;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      className="ds-toggle"
      data-on={on}
      aria-pressed={on}
      title={title ?? label}
      onClick={onClick}
    >
      {icon}
      {label}
    </button>
  );
}

export function toneStyle(asset: Asset): CSSProperties {
  // The folder's tone is content, not chrome: it is the sleeve and nothing else.
  const tone = toneFor(asset);
  return {
    "--tone-bg": tone.bg,
    "--tone-ink": tone.ink,
  } as CSSProperties;
}

export function Readout({ label, value }: { label: string; value: string }) {
  return (
    <span className="ds-cell">
      <span>{label}</span>
      <b className="mono">{value}</b>
    </span>
  );
}
