"use client";

import { useEffect, useState } from "react";

import { Waveform } from "@/components/ui/waveform";

import { computeServerPeaks } from "@/lib/client-waveform";

/**
 * Row artwork peaks. Reads the server's generated peaks (`/api/waveform`)
 * instead of streaming the audio file through the renderer, so a list of
 * thousand-long files transfers a few kilobytes per row and never decodes
 * audio in the browser. The dossier and the deck keep browser decoding.
 */
export function RowWaveform({
  fileId,
  sourceVersion,
  active,
  barColor,
  height = 34,
  barRadius = 999,
  barWidth = 3,
  barGap = 1,
}: {
  fileId: string;
  sourceVersion: string;
  active: boolean;
  /** Row artwork draws its bars in the tile's ink instead of white. */
  barColor?: string;
  height?: number;
  barRadius?: number;
  barWidth?: number;
  barGap?: number;
}) {
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    computeServerPeaks(fileId, sourceVersion, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setPeaks(next);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [fileId, sourceVersion]);

  return (
    <Waveform
      data={peaks}
      height={height}
      barWidth={barWidth}
      barGap={barGap}
      barRadius={barRadius}
      barColor={barColor ?? (active ? "var(--accent-fill)" : "rgba(255,255,255,0.25)")}
      fadeEdges={false}
      className="w-full"
      aria-hidden="true"
    />
  );
}
