"use client";

// The table's clip, drawn by the kit: a DotChart over the server's peaks.
// The waveform is the one piece of content in a row, so it is the one piece
// that gets the kit's dot matrix and glow; everything else stays a control.
import { useEffect, useState } from "react";

import { DotChart, type ColorValue } from "@/components/dotlight";
import { computeServerPeaks } from "@/lib/client-waveform";

/** The kit draws one column per value; 512 peaks in a 196px clip is a wall.
 *  Keep the loudest value per bucket so the shape survives. */
function toBars(peaks: readonly number[], count: number): number[] {
  if (peaks.length <= count) return [...peaks];
  const out = new Array<number>(count).fill(0);
  for (let index = 0; index < peaks.length; index += 1) {
    const bucket = Math.min(count - 1, Math.floor((index * count) / peaks.length));
    if (peaks[index] > out[bucket]) out[bucket] = peaks[index];
  }
  return out;
}

export function RowDotChart({
  fileId,
  sourceVersion,
  color,
  height,
  glow = 0.6,
  bars = 48,
}: {
  fileId: string;
  sourceVersion: string;
  color?: ColorValue;
  height?: number;
  glow?: number;
  bars?: number;
}) {
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    computeServerPeaks(fileId, sourceVersion, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setPeaks(toBars(next, bars));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [fileId, sourceVersion, bars]);

  return (
    <DotChart
      data={peaks}
      color={color}
      height={height}
      dot={2}
      gap={1.4}
      glow={glow}
      focus={null}
    />
  );
}
