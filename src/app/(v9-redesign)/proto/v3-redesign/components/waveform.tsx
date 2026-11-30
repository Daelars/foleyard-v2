"use client";

// PROTOTYPE ONLY — the waveform is Foleyard's signature graphic. Peaks come
// from fixtures; playback progress is simulated by the page.

import { useMemo } from "react";

import { formatClock } from "../fixtures";

function sample(peaks: number[], bars: number): number[] {
  if (bars >= peaks.length) return peaks;
  const out: number[] = [];
  const bucket = peaks.length / bars;
  for (let i = 0; i < bars; i += 1) {
    const start = Math.floor(i * bucket);
    const end = Math.max(start + 1, Math.floor((i + 1) * bucket));
    let max = 0;
    for (let j = start; j < end; j += 1) {
      max = Math.max(max, peaks[j] ?? 0);
    }
    out.push(max);
  }
  return out;
}

export function Waveform({
  peaks,
  progress = 0,
  bars = 96,
  onSeek,
  duration,
  height = 32,
  className,
  label = "Scrub the waveform",
  dim,
}: {
  peaks: number[];
  progress?: number;
  bars?: number;
  onSeek?: (fraction: number) => void;
  duration?: number;
  height?: number;
  className?: string;
  label?: string;
  dim?: boolean;
}) {
  const shown = useMemo(() => sample(peaks, bars), [peaks, bars]);
  const pct = Math.max(0, Math.min(1, progress));
  const interactive = Boolean(onSeek);

  return (
    <div
      className={`fy-wave${interactive ? " is-interactive" : ""}${
        dim ? " is-dim" : ""
      }${className ? ` ${className}` : ""}`}
      style={{ height }}
      aria-hidden={interactive ? undefined : true}
    >
      <div className="fy-wave-bars" aria-hidden>
        {shown.map((peak, index) => (
          <i
            key={index}
            data-on={pct > 0 && index / shown.length < pct}
            style={{ height: `${Math.max(4, peak * 100).toFixed(1)}%` }}
          />
        ))}
      </div>
      {interactive ? (
        <input
          type="range"
          className="fy-wave-input"
          min={0}
          max={1000}
          step={4}
          value={Math.round(pct * 1000)}
          aria-label={label}
          aria-valuetext={
            duration
              ? `${formatClock(pct * duration)} of ${formatClock(duration)}`
              : `${Math.round(pct * 100)} percent`
          }
          onChange={(event) => onSeek?.(Number(event.target.value) / 1000)}
        />
      ) : null}
    </div>
  );
}
