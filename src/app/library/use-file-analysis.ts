"use client";

import { useCallback, useEffect, useId, useState } from "react";

import type { FileAnalysis } from "@yard-core";

import { fetchFileAnalysis, postFileAnalysis } from "@/lib/dossier/client";
import {
  FILE_ANALYSIS_CHANGED_EVENT,
  dispatchFileAnalysisChanged,
  type FileAnalysisChangedDetail,
} from "@/lib/dossier/analysis-events";

/** Poll cadence while a background measurement is running. */
export const ANALYSIS_POLL_INTERVAL_MS = 800;

export type FileAnalysisViewStatus =
  | "idle"
  | "loading"
  | "pending"
  | "ready"
  | "failed";

export type FileAnalysisView = {
  status: FileAnalysisViewStatus;
  analysis: FileAnalysis | null;
  error: string | null;
};

const IDLE: FileAnalysisView = {
  status: "idle",
  analysis: null,
  error: null,
};

const LOADING: FileAnalysisView = {
  status: "loading",
  analysis: null,
  error: null,
};

type Internal = {
  fileId: string | null;
  view: FileAnalysisView;
};

type Request = {
  token: number;
  force: boolean;
};

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Peak / true peak / integrated LUFS readout for one Audio file.
 *
 * The route answers `ready`, `pending`, or `failed`. A pending answer is
 * polled until it settles; `analyze()` asks the server to remeasure even
 * when a cached row exists (the `file:analyze` command uses the same
 * route). Selecting another file cancels the loop for the old one.
 */
export function useFileAnalysis(
  fileId: string | null | undefined,
  options: { pollIntervalMs?: number } = {},
) {
  const pollIntervalMs = options.pollIntervalMs ?? ANALYSIS_POLL_INTERVAL_MS;
  const sourceId = useId();
  const [internal, setInternal] = useState<Internal>({
    fileId: null,
    view: IDLE,
  });
  const [request, setRequest] = useState<Request>({ token: 0, force: false });

  useEffect(() => {
    if (!fileId) return;
    let cancelled = false;

    const run = async () => {
      try {
        let next = request.force
          ? await postFileAnalysis(fileId, { force: true })
          : await fetchFileAnalysis(fileId);
        if (request.force) {
          dispatchFileAnalysisChanged(fileId, sourceId);
        }
        for (;;) {
          if (cancelled) return;
          if (next.status === "ready") {
            setInternal({
              fileId,
              view: { status: "ready", analysis: next.analysis, error: null },
            });
            return;
          }
          if (next.status === "failed") {
            setInternal({
              fileId,
              view: { status: "failed", analysis: null, error: next.error },
            });
            return;
          }
          setInternal({
            fileId,
            view: { status: "pending", analysis: null, error: null },
          });
          await delay(pollIntervalMs);
          if (cancelled) return;
          next = await fetchFileAnalysis(fileId);
        }
      } catch (error) {
        if (cancelled) return;
        setInternal({
          fileId,
          view: {
            status: "failed",
            analysis: null,
            error: error instanceof Error ? error.message : "Analysis failed",
          },
        });
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [fileId, pollIntervalMs, request, sourceId]);

  const current = internal.fileId === (fileId ?? null);
  const view = current ? internal.view : fileId ? LOADING : IDLE;

  const refresh = useCallback(
    () => setRequest((previous) => ({ token: previous.token + 1, force: false })),
    [],
  );
  const analyze = useCallback(
    () => setRequest((previous) => ({ token: previous.token + 1, force: true })),
    [],
  );

  useEffect(() => {
    if (!fileId) return;
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<FileAnalysisChangedDetail>).detail;
      if (detail?.fileId === fileId && detail.sourceId !== sourceId) {
        refresh();
      }
    };
    window.addEventListener(FILE_ANALYSIS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(FILE_ANALYSIS_CHANGED_EVENT, onChanged);
    };
  }, [fileId, refresh, sourceId]);

  return { ...view, refresh, analyze };
}
