"use client";

import { useEffect, useState } from "react";
import { computeAndCachePeaks } from "@/lib/client-waveform";
import type { AudioPlayerFileRecord } from "./types";

export function useWaveformPeaks(selectedFile: AudioPlayerFileRecord) {
  const [waveform, setWaveform] = useState<{
    fileId: string;
    data: number[];
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();

    const sourceVersion = `${selectedFile.mtimeMs ?? "unknown"}:${selectedFile.fileSize ?? "unknown"}`;
    computeAndCachePeaks(selectedFile.id, sourceVersion, controller.signal, {
      // Very long files read the server's peaks instead of streaming a
      // prefix through the renderer; short previews still decode natively.
      sizeBytes: selectedFile.fileSize,
    })
      .then((peaks) => {
        if (!controller.signal.aborted) {
          setWaveform({ fileId: selectedFile.id, data: peaks });
        }
      })
      .catch(() => {});

    return () => {
      controller.abort();
    };
  }, [selectedFile.id, selectedFile.fileSize, selectedFile.mtimeMs]);

  return waveform?.fileId === selectedFile.id ? waveform.data : [];
}
