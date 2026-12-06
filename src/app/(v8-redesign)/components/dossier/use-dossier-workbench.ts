"use client";

// Working state for the Dossier workbench: measured levels, the saved-region
// list, the in/out selection and the blind-comparison candidate.
//
// Everything here is renderer state over the existing Dossier backend
// (`/api/analysis`, `/api/regions` and the `useFileAnalysis` /
// `useFileRegions` hooks). Opening a dossier reads the analysis route; a
// missing measurement answers `pending` and starts the background decode, so
// the pane never invents a number and never blocks on a decode. Nothing is
// persisted except saved regions; gain and loop are audition-local, matching
// the contract in `docs/dossier.md`.

import { useCallback, useEffect, useState } from "react";

import type { FileAnalysis, FileRegion } from "@yard-core";

import { useFileAnalysis, type FileAnalysisViewStatus } from "@/app/library/use-file-analysis";
import { useFileRegions } from "@/app/library/use-file-regions";
import type { FileRecord } from "@/app/library/types";
import { loudnessMatchGainDb, type BlindMatch } from "@/lib/dossier/blind-compare";
import { regionContainsTime } from "@/lib/dossier/regions";
import { computeAndCachePeaks } from "@/lib/client-waveform";

import {
  findSimilarSounds,
  SIMILAR_IDLE,
  type SimilarMatch,
  type SimilarSoundsState,
} from "./similar";

/** The current in/out range. `null` means "the whole file". */
export type DossierSelection = {
  startSeconds: number | null;
  endSeconds: number | null;
};

export type DossierWorkbench = {
  fileId: string | null;
  /** Decoded duration when measured, otherwise the indexed duration. */
  duration: number;
  selection: { startSeconds: number; endSeconds: number };
  /** Set the range from the sleeve's in/out handles. */
  setSelection: (next: { startSeconds: number; endSeconds: number }) => void;
  activeRegionId: string | null;

  analysis: FileAnalysis | null;
  analysisStatus: FileAnalysisViewStatus;
  analysisError: string | null;
  /** Force a fresh measurement (POST /api/analysis). */
  requestAnalysis: () => void;

  regions: FileRegion[];
  regionsLoading: boolean;
  regionsError: string | null;
  refreshRegions: () => void;
  selectRegion: (region: FileRegion) => void;
  resetSelection: () => void;
  saveRegion: () => Promise<FileRegion | null>;
  savingRegion: boolean;
  regionError: string | null;
  removeRegion: (id: string) => Promise<void>;
  removingRegionId: string | null;

  /** Audition gain to the shared target; `matched: false` when unmeasured. */
  gain: BlindMatch;
  gainApplied: boolean;
  toggleGain: () => void;

  loop: boolean;
  toggleLoop: () => void;

  diff: boolean;
  toggleDiff: () => void;
  currentPeaks: number[];
  candidatePeaks: number[];

  similar: SimilarSoundsState;
  candidate: SimilarMatch | null;
};

type SelectionState = {
  fileId: string | null;
  startSeconds: number | null;
  endSeconds: number | null;
};

const WHOLE_FILE: DossierSelection = {
  startSeconds: null,
  endSeconds: null,
};

type LocalState = {
  fileId: string | null;
  gainApplied: boolean;
  loop: boolean;
  diff: boolean;
  regionError: string | null;
  removingRegionId: string | null;
};

const LOCAL_RESET: Omit<LocalState, "fileId"> = {
  gainApplied: false,
  loop: false,
  diff: false,
  regionError: null,
  removingRegionId: null,
};

const INITIAL_LOCAL: LocalState = { fileId: null, ...LOCAL_RESET };

type SimilarInternal = {
  fileId: string | null;
  state: SimilarSoundsState;
};

/** Lazily read peaks for a file whose row is not loaded (the A/B match). */
export function useFilePeaks(fileId: string | null): number[] {
  const [state, setState] = useState<{ fileId: string | null; peaks: number[] }>({
    fileId: null,
    peaks: [],
  });

  useEffect(() => {
    if (!fileId) return;
    const controller = new AbortController();
    // The Dossier does not have the match's size/mtime, so it uses its own
    // cache version; the server waveform route still produces the real peaks.
    void computeAndCachePeaks(fileId, `dossier:${fileId}`, controller.signal, {
      sizeBytes: null,
    })
      .then((peaks) => {
        if (!controller.signal.aborted) setState({ fileId, peaks });
      })
      .catch(() => {
        // A missing waveform is not a workbench error; the strip stays empty.
      });
    return () => {
      controller.abort();
    };
  }, [fileId]);

  return state.fileId === fileId ? state.peaks : [];
}

/**
 * One file's workbench. The hook is called for the selected file (or `null`)
 * so the pane's slots share one analysis and one region list, and the blind
 * candidate is discovered once through the existing find-similar command.
 */
export function useDossierWorkbench(
  file: FileRecord | null,
  options: { similarEnabled?: boolean } = {},
): DossierWorkbench {
  const similarEnabled = options.similarEnabled === true;
  const fileId = file?.id ?? null;

  const analysis = useFileAnalysis(fileId);
  const regionStore = useFileRegions(fileId);
  const [selectionState, setSelectionState] = useState<SelectionState>({
    fileId: null,
    startSeconds: null,
    endSeconds: null,
  });
  const [local, setLocal] = useState<LocalState>(INITIAL_LOCAL);
  const [savingRegion, setSavingRegion] = useState(false);
  const [similarInternal, setSimilarInternal] = useState<SimilarInternal>({
    fileId: null,
    state: SIMILAR_IDLE,
  });

  // Adjust-on-file-change instead of effects: the first frame after another
  // row is selected must not show the previous file's range or toggles.
  if (selectionState.fileId !== fileId) {
    setSelectionState({ fileId, ...WHOLE_FILE });
  }
  if (local.fileId !== fileId) {
    setLocal({ fileId, ...LOCAL_RESET });
  }

  useEffect(() => {
    if (!similarEnabled || !fileId) return;
    let cancelled = false;
    void findSimilarSounds(fileId)
      .then((next) => {
        if (!cancelled) setSimilarInternal({ fileId, state: next });
      })
      .catch(() => {
        if (!cancelled) {
          setSimilarInternal({
            fileId,
            state: { status: "unavailable", reason: "Similarity unavailable." },
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fileId, similarEnabled]);

  const duration =
    analysis.analysis?.durationSeconds ?? file?.duration ?? 0;
  const startSeconds = selectionState.startSeconds ?? 0;
  const endSeconds = selectionState.endSeconds ?? duration;

  // A pending similarity pass is derived, not set in an effect, so the first
  // frame after a new file already reads "loading" instead of the old match.
  const similar: SimilarSoundsState =
    !similarEnabled || !fileId
      ? SIMILAR_IDLE
      : similarInternal.fileId === fileId
        ? similarInternal.state
        : { status: "loading" };
  const candidate = similar.status === "ready" ? similar.matches[0] ?? null : null;
  const currentPeaks = useFilePeaks(fileId);
  const candidatePeaks = useFilePeaks(candidate?.fileId ?? null);

  const activeRegion = regionStore.regions.find(
    (region) =>
      regionContainsTime(region, startSeconds) &&
      regionContainsTime(region, endSeconds),
  );

  const gain = loudnessMatchGainDb(analysis.analysis);

  const resetSelection = useCallback(() => {
    setSelectionState({ fileId, ...WHOLE_FILE });
  }, [fileId]);

  const setSelection = useCallback(
    (next: { startSeconds: number; endSeconds: number }) => {
      if (!(duration > 0)) return;
      const start = Math.max(
        0,
        Math.min(next.startSeconds, next.endSeconds - 0.1, duration - 0.1),
      );
      const end = Math.max(
        start + 0.1,
        Math.min(next.endSeconds, duration),
      );
      setSelectionState({ fileId, startSeconds: start, endSeconds: end });
    },
    [duration, fileId],
  );

  const selectRegion = useCallback(
    (region: FileRegion) => {
      setSelectionState({
        fileId: region.fileId,
        startSeconds: region.startSeconds,
        endSeconds: region.endSeconds,
      });
      setLocal((previous) => ({ ...previous, regionError: null }));
    },
    [],
  );

  const saveRegion = useCallback(async () => {
    if (!fileId) return null;
    if (!(endSeconds > startSeconds)) {
      setLocal((previous) => ({
        ...previous,
        regionError: "Choose a range longer than zero first.",
      }));
      return null;
    }
    setSavingRegion(true);
    setLocal((previous) => ({ ...previous, regionError: null }));
    try {
      return await regionStore.createRegion({
        startSeconds,
        endSeconds,
      });
    } catch (error) {
      setLocal((previous) => ({
        ...previous,
        regionError:
          error instanceof Error ? error.message : "Could not save the region.",
      }));
      return null;
    } finally {
      setSavingRegion(false);
    }
  }, [endSeconds, fileId, regionStore, startSeconds]);

  const removeRegion = useCallback(
    async (id: string) => {
      setLocal((previous) => ({
        ...previous,
        removingRegionId: id,
        regionError: null,
      }));
      try {
        await regionStore.deleteRegion(id);
      } catch (error) {
        setLocal((previous) => ({
          ...previous,
          regionError:
            error instanceof Error
              ? error.message
              : "Could not remove the region.",
        }));
      } finally {
        setLocal((previous) => ({ ...previous, removingRegionId: null }));
      }
    },
    [regionStore],
  );

  return {
    fileId,
    duration,
    selection: { startSeconds, endSeconds },
    setSelection,
    activeRegionId: activeRegion?.id ?? null,

    analysis: analysis.analysis,
    analysisStatus: analysis.status,
    analysisError: analysis.error,
    requestAnalysis: analysis.analyze,

    regions: regionStore.regions,
    regionsLoading: regionStore.loading,
    regionsError: regionStore.error,
    refreshRegions: regionStore.refresh,
    selectRegion,
    resetSelection,
    saveRegion,
    savingRegion,
    regionError: local.regionError,
    removeRegion,
    removingRegionId: local.removingRegionId,

    gain,
    gainApplied: local.gainApplied,
    toggleGain: () =>
      setLocal((previous) => ({
        ...previous,
        gainApplied: !previous.gainApplied,
      })),

    loop: local.loop,
    toggleLoop: () =>
      setLocal((previous) => ({ ...previous, loop: !previous.loop })),

    diff: local.diff,
    toggleDiff: () =>
      setLocal((previous) => ({ ...previous, diff: !previous.diff })),
    currentPeaks,
    candidatePeaks,

    similar,
    candidate,
  };
}
