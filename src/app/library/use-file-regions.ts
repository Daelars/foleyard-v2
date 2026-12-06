"use client";

import { useCallback, useEffect, useId, useState } from "react";

import type { FileRegion, FileRegionInput, FileRegionPatch } from "@yard-core";

import {
  createFileRegionRequest,
  deleteFileRegionRequest,
  fetchFileRegions,
  updateFileRegionRequest,
} from "@/lib/dossier/client";
import { sortFileRegions } from "@/lib/dossier/regions";
import {
  FILE_REGIONS_CHANGED_EVENT,
  dispatchFileRegionsChanged,
  type FileRegionsChangedDetail,
} from "@/lib/region-events";

export type FileRegionsView = {
  regions: FileRegion[];
  loading: boolean;
  error: string | null;
};

type Internal = {
  fileId: string | null;
  regions: FileRegion[];
  loaded: boolean;
  error: string | null;
};

const INITIAL: Internal = {
  fileId: null,
  regions: [],
  loaded: false,
  error: null,
};

/**
 * Saved regions for one Audio file.
 *
 * Server calls stay in `@/lib/dossier/client`; this hook owns the local
 * list, refetches when `file-regions:changed` fires for the same file, and
 * emits that event after a successful mutation so other mounted hooks stay
 * in sync. Mutations reject on failure so the caller can decide whether to
 * toast.
 */
export function useFileRegions(fileId: string | null | undefined) {
  const sourceId = useId();
  const [internal, setInternal] = useState<Internal>(INITIAL);
  const [refreshToken, setRefreshToken] = useState(0);

  const refresh = useCallback(() => {
    setRefreshToken((token) => token + 1);
  }, []);

  useEffect(() => {
    if (!fileId) return;
    let cancelled = false;
    const run = async () => {
      try {
        const regions = await fetchFileRegions(fileId);
        if (cancelled) return;
        setInternal({
          fileId,
          regions: sortFileRegions(regions),
          loaded: true,
          error: null,
        });
      } catch (error) {
        if (cancelled) return;
        setInternal({
          fileId,
          regions: [],
          loaded: true,
          error: error instanceof Error ? error.message : "Could not load regions",
        });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [fileId, refreshToken]);

  useEffect(() => {
    if (!fileId) return;
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<FileRegionsChangedDetail>).detail;
      if (detail?.fileId === fileId && detail.sourceId !== sourceId) {
        refresh();
      }
    };
    window.addEventListener(FILE_REGIONS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(FILE_REGIONS_CHANGED_EVENT, onChanged);
    };
  }, [fileId, refresh, sourceId]);

  const createRegion = useCallback(
    async (input: FileRegionInput) => {
      if (!fileId) throw new Error("Select a file first");
      const region = await createFileRegionRequest(fileId, input);
      setInternal((previous) => ({
        fileId,
        regions: sortFileRegions([...previous.regions, region]),
        loaded: true,
        error: null,
      }));
      dispatchFileRegionsChanged(fileId, sourceId);
      return region;
    },
    [fileId, sourceId],
  );

  const updateRegion = useCallback(
    async (id: string, patch: FileRegionPatch) => {
      const region = await updateFileRegionRequest(id, patch);
      setInternal((previous) => ({
        ...previous,
        regions: sortFileRegions(
          previous.regions.map((entry) => (entry.id === id ? region : entry)),
        ),
      }));
      if (fileId) dispatchFileRegionsChanged(fileId, sourceId);
      return region;
    },
    [fileId, sourceId],
  );

  const deleteRegion = useCallback(
    async (id: string) => {
      await deleteFileRegionRequest(id);
      setInternal((previous) => ({
        ...previous,
        regions: previous.regions.filter((entry) => entry.id !== id),
      }));
      if (fileId) dispatchFileRegionsChanged(fileId, sourceId);
    },
    [fileId, sourceId],
  );

  const current = internal.fileId === (fileId ?? null);
  return {
    regions: current ? internal.regions : [],
    loading: Boolean(fileId) && (!current || !internal.loaded),
    error: current ? internal.error : null,
    refresh,
    createRegion,
    updateRegion,
    deleteRegion,
  };
}
