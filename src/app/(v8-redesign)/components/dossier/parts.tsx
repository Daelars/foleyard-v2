"use client";

// Shared dossier pieces: the mono readouts, the bar waveform and the sleeve's
// editable wave band. The V8 prototype's numbers live in its fixtures; here
// every value is passed in by the caller so nothing is invented.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import type { TagOrigin } from "@yard-core";

import { DotChart } from "@/components/dotlight";

/** "0:07.4" — tenths only where the work needs them. */
export function clock(seconds: number, tenths = false): string {
  const total = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(total / 60);
  const secs = total - mins * 60;
  return tenths
    ? `${mins}:${secs.toFixed(1).padStart(4, "0")}`
    : `${mins}:${Math.round(secs).toFixed(0).padStart(2, "0")}`;
}

/** "-1.5" — one decimal, a real minus sign for negatives. */
export function formatDb(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(1)}`;
}

export const ORIGIN_LABEL: Record<TagOrigin, string> = {
  manual: "you",
  deterministic: "rules",
  semantic_ai: "clap",
};

/** Bucket peaks down to a fixed bar count; same rule as the shared Waveform. */
export function samplePeaks(peaks: number[], bars: number): number[] {
  if (bars >= peaks.length) return peaks;
  const out: number[] = [];
  const bucket = peaks.length / bars;
  for (let index = 0; index < bars; index += 1) {
    const start = Math.floor(index * bucket);
    const end = Math.max(start + 1, Math.floor((index + 1) * bucket));
    let max = 0;
    for (let cursor = start; cursor < end; cursor += 1) {
      max = Math.max(max, peaks[cursor] ?? 0);
    }
    out.push(max);
  }
  return out;
}

/**
 * The prototype's flexible bar waveform: bars stretch to the container. The
 * prototype draws a fixed count because its pane is always wide; the count
 * here is capped by the space available, so the same shape never collapses to
 * zero-width bars in a narrow pane.
 */
export function BarsWave({
  peaks,
  bars,
  gap = 3,
  className,
}: {
  peaks: number[];
  bars: number;
  gap?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const count =
    width > 0
      ? Math.max(6, Math.min(bars, Math.floor(width / (2 + gap))))
      : bars;
  const shown = useMemo(() => samplePeaks(peaks, count), [peaks, count]);

  return (
    <div
      className={`ds-wave${className ? ` ${className}` : ""}`}
      ref={ref}
      style={{ gap }}
      aria-hidden
    >
      {shown.map((peak, index) => (
        <i
          key={index}
          style={{ height: `${Math.max(4, Math.min(1, peak) * 100).toFixed(1)}%` }}
        />
      ))}
    </div>
  );
}

type WaveRange = { startSeconds: number; endSeconds: number };
type Edge = "in" | "out";

/** Mirrored diff: this file above the centre line, the neighbour below. */
function DiffWave({
  peaks,
  other,
  height,
}: {
  peaks: number[];
  other: number[];
  height: number;
}) {
  const bars = 88;
  const shown = samplePeaks(peaks, bars);
  const theirs = samplePeaks(other, bars);

  return (
    <div className="ds-diff" style={{ height }}>
      <div className="ds-diff-bars" aria-hidden>
        {shown.map((peak, index) => (
          <span key={index} className="ds-diff-col">
            <i style={{ height: `${Math.max(3, peak * 48).toFixed(1)}%` }} />
            <i
              className="ds-diff-other"
              style={{
                height: `${Math.max(3, (theirs[index] ?? 0) * 48).toFixed(1)}%`,
              }}
            />
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * The sleeve's wave band: the file's peaks with the in/out shades, the loop
 * marker and the two drag handles. With `diff` it swaps to the mirrored
 * comparison. Editable only while the workbench supplies a region callback.
 */
export function WaveBand({
  peaks,
  duration,
  inPoint,
  outPoint,
  loop,
  diff,
  editable,
  height,
  onRegion,
}: {
  peaks: number[];
  duration: number;
  inPoint: number;
  outPoint: number;
  loop: boolean;
  diff?: { peaks: number[]; other: number[] } | null;
  editable: boolean;
  height: number;
  onRegion?: (next: WaveRange) => void;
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
          startSeconds: Math.min(seconds, drag.other - 0.1),
          endSeconds: drag.other,
        });
      } else {
        onRegion({
          startSeconds: drag.other,
          endSeconds: Math.max(seconds, drag.other + 0.1),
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

  const nudge =
    (edge: Edge) => (event: ReactKeyboardEvent<HTMLSpanElement>) => {
      if (!onRegion) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const step =
        (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : 1);
      onRegion(
        edge === "in"
          ? { startSeconds: inPoint + step, endSeconds: outPoint }
          : { startSeconds: inPoint, endSeconds: outPoint + step },
      );
    };

  const total = duration > 0 ? duration : 1;
  const inPct = Math.min(100, Math.max(0, (inPoint / total) * 100));
  const outPct = Math.min(100, Math.max(inPct, (outPoint / total) * 100));

  return (
    <div className="ds-band" data-drag={drag ? "true" : "false"}>
      <div className="ds-band-track" ref={band} style={{ height }}>
        {diff ? (
          <DiffWave peaks={diff.peaks} other={diff.other} height={height} />
        ) : (
          <div className="ds-dots" aria-hidden>
            <DotChart
              data={samplePeaks(peaks, 96)}
              height={height}
              dot={2}
              gap={1.4}
              glow={0.7}
              color="teal"
            />
          </div>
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

export function toneStyle(bg: string, ink: string): CSSProperties {
  return {
    "--ds-tone-bg": bg,
    "--ds-tone-ink": ink,
  } as CSSProperties;
}
