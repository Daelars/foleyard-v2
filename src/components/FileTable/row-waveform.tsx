"use client";

import { useEffect, useState } from "react";

import { Waveform } from "@/components/ui/waveform";

import { computeAndCachePeaks } from "@/lib/client-waveform";

export function RowWaveform({
  fileId,
  sourceVersion,
  active,
  sizeBytes,
  barColor,
  height = 34,
  barRadius = 999,
}: {
  fileId: string;
  sourceVersion: string;
  active: boolean;
  sizeBytes?: number | null;
  /** Row artwork draws its bars in the tile's ink instead of white. */
  barColor?: string;
  height?: number;
  barRadius?: number;
}) {
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    computeAndCachePeaks(fileId, sourceVersion, controller.signal, { sizeBytes }).then((next) => {
      if (!controller.signal.aborted) setPeaks(next);
    }).catch(() => {});
    return () => controller.abort();
  }, [fileId, sourceVersion, sizeBytes]);

  return (
    <Waveform
      data={peaks}
      height={height}
      barWidth={3}
      barGap={1}
      barRadius={barRadius}
      barColor={barColor ?? (active ? "var(--accent-fill)" : "rgba(255,255,255,0.25)")}
      fadeEdges={false}
      className="w-full"
      aria-hidden="true"
    />
  );
}
