/**
 * Renderer-local notification that a file's measurement was requested or
 * changed.
 *
 * The `file:analyze` command and `useFileAnalysis.analyze()` emit it after
 * they start a fresh measurement, so any mounted readout for the same file
 * rereads the analysis route (and joins its pending poll) without a global
 * store. It is not cross-process and carries no measurement payload.
 */
export const FILE_ANALYSIS_CHANGED_EVENT = "file-analysis:changed";

export type FileAnalysisChangedDetail = {
  fileId: string;
  /** Emitting hook instance; other hooks ignore only their own event. */
  sourceId?: string;
};

export function dispatchFileAnalysisChanged(fileId: string, sourceId?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<FileAnalysisChangedDetail>(FILE_ANALYSIS_CHANGED_EVENT, {
      detail: { fileId, sourceId },
    }),
  );
}
