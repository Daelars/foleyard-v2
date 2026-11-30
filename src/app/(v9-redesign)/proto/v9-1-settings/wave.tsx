"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`: a file's peaks, drawn to fill.
//
// dotlight's `DotChart` lays its bars out at a fixed pitch and then centres
// whatever is left over, so a 96-peak waveform asked for 253 columns of room
// uses 192 of them and leaves a third of the width split between two gutters.
// The deck had ~105px of dead space on each side of the clip, the dossier ~40.
//
// Handing the chart exactly as many bars as its canvas holds leaves nothing to
// centre: the dots then start and end on the box's own edges. Measured at
// 1440×900, the deck's clip goes from 75% of its width used to 100%, and the
// dossier's clip matches it.

import { useEffect, useRef, useState } from "react";
import { DotChart } from "@/components/dotlight";
import type { ColorValue } from "@/components/dotlight";

/** The chart's canvas bleeds this far past its box on each side, for the glow. */
const BLEED = 16;

/** One value per bar: the loudest peak in the slice, so transients survive. */
function fit(peaks: readonly number[], bars: number): number[] {
  if (peaks.length === 0) return Array.from({ length: bars }, () => 0.04);
  return Array.from({ length: bars }, (_, index) => {
    const from = Math.floor((index / bars) * peaks.length);
    const to = Math.max(from + 1, Math.ceil(((index + 1) / bars) * peaks.length));
    let peak = 0;
    for (let step = from; step < to; step += 1) peak = Math.max(peak, peaks[step] ?? 0);
    return peak;
  });
}

export function WaveClip({
  peaks,
  color,
  height,
  dot = 2,
  gap = 1.5,
  glow = 0.6,
  label = "Waveform",
  tip,
}: {
  peaks: readonly number[];
  color: ColorValue;
  height: number;
  dot?: number;
  gap?: number;
  glow?: number;
  label?: string;
  /** A reading for the hovered fraction of the file, e.g. its time. */
  tip?: (fraction: number) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [bars, setBars] = useState(0);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = (width: number) => {
      const columns = Math.floor((width + BLEED * 2) / (dot + gap));
      setBars(Math.max(8, columns));
    };
    measure(node.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [dot, gap]);

  return (
    <div ref={box} className="v8d-wave">
      {bars > 0 && peaks.length > 0 ? (
        <DotChart
          data={fit(peaks, bars)}
          max={1}
          color={color}
          height={height}
          dot={dot}
          gap={gap}
          glow={glow}
          aria-label={label}
          tooltip={tip ? (index) => tip(index / Math.max(1, bars - 1)) : undefined}
        />
      ) : null}
    </div>
  );
}
