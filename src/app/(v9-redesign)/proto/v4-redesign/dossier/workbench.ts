"use client";

// PROTOTYPE ONLY — the working state of one file.
//
// The three variants are three skins over the same state on purpose: trim a
// sound in A, switch to B, and the region is still there. Otherwise you are
// comparing screenshots instead of designs.

import { useCallback, useState } from "react";

import type { Asset } from "../../v3-redesign/fixtures";

export type Region = {
  id: number;
  inPoint: number;
  outPoint: number;
};

type State = {
  assetId: string;
  inPoint: number;
  outPoint: number;
  loop: boolean;
  overlay: boolean;
  gainApplied: boolean;
  regions: Region[];
  rejected: string[];
  pick: 1 | 2 | null;
  regionSeq: number;
};

export function durationOf(asset: Asset): number {
  return Math.max(0.2, asset.durationSec);
}

function initial(asset: Asset): State {
  const duration = durationOf(asset);
  return {
    assetId: asset.id,
    inPoint: 0,
    outPoint: duration,
    loop: false,
    overlay: false,
    gainApplied: false,
    regions: [],
    rejected: [],
    pick: null,
    regionSeq: 0,
  };
}

const EMPTY_STATE: State = {
  assetId: "",
  inPoint: 0,
  outPoint: 0.2,
  loop: false,
  overlay: false,
  gainApplied: false,
  regions: [],
  rejected: [],
  pick: null,
  regionSeq: 0,
};

export function useWorkbench(asset: Asset | null) {
  const [state, setState] = useState<State>(() => (asset ? initial(asset) : EMPTY_STATE));
  const duration = asset ? durationOf(asset) : 0;

  // Adjust-on-prop-change instead of an effect, so the first frame after
  // selecting another file never shows the previous file's region. An empty
  // scope has no file to work on; the pane is closed and the deck is empty.
  if (asset && state.assetId !== asset.id) setState(initial(asset));

  const setRegion = useCallback(
    (next: { inPoint: number; outPoint: number }) => {
      setState((prev) => ({
        ...prev,
        inPoint: Math.max(0, Math.min(next.inPoint, prev.outPoint - 0.1)),
        outPoint: Math.max(
          prev.inPoint + 0.1,
          Math.min(next.outPoint, duration),
        ),
      }));
    },
    [duration],
  );

  const setInPoint = useCallback((value: number) => {
    setState((prev) => ({
      ...prev,
      inPoint: Math.max(0, Math.min(value, prev.outPoint - 0.1)),
    }));
  }, []);

  const setOutPoint = useCallback(
    (value: number) => {
      setState((prev) => ({
        ...prev,
        outPoint: Math.max(
          prev.inPoint + 0.1,
          Math.min(value, duration),
        ),
      }));
    },
    [duration],
  );

  const resetRegion = useCallback(() => {
    setState((prev) => ({ ...prev, inPoint: 0, outPoint: duration }));
  }, [duration]);

  const toggleLoop = useCallback(() => {
    setState((prev) => ({ ...prev, loop: !prev.loop }));
  }, []);

  const toggleOverlay = useCallback(() => {
    setState((prev) => ({ ...prev, overlay: !prev.overlay }));
  }, []);

  const toggleGain = useCallback(() => {
    setState((prev) => ({ ...prev, gainApplied: !prev.gainApplied }));
  }, []);

  const addRegion = useCallback(() => {
    setState((prev) => ({
      ...prev,
      regionSeq: prev.regionSeq + 1,
      regions: [
        ...prev.regions,
        {
          id: prev.regionSeq + 1,
          inPoint: prev.inPoint,
          outPoint: prev.outPoint,
        },
      ],
    }));
  }, []);

  const applyRegion = useCallback((region: Region) => {
    setState((prev) => ({
      ...prev,
      inPoint: region.inPoint,
      outPoint: region.outPoint,
    }));
  }, []);

  const removeRegion = useCallback((id: number) => {
    setState((prev) => ({
      ...prev,
      regions: prev.regions.filter((region) => region.id !== id),
    }));
  }, []);

  const reject = useCallback((name: string) => {
    setState((prev) => ({
      ...prev,
      rejected: prev.rejected.includes(name)
        ? prev.rejected.filter((entry) => entry !== name)
        : [...prev.rejected, name],
    }));
  }, []);

  const pickSlot = useCallback((slot: 1 | 2) => {
    setState((prev) => ({ ...prev, pick: slot }));
  }, []);

  const resetBlind = useCallback(() => {
    setState((prev) => ({ ...prev, pick: null }));
  }, []);

  return {
    ...state,
    duration,
    setRegion,
    setInPoint,
    setOutPoint,
    resetRegion,
    toggleLoop,
    toggleOverlay,
    toggleGain,
    addRegion,
    applyRegion,
    removeRegion,
    reject,
    pickSlot,
    resetBlind,
  };
}

export type Workbench = ReturnType<typeof useWorkbench>;
