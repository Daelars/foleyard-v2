/**
 * Renderer-local notification that a file's saved regions changed.
 *
 * Only `useFileRegions` emits it, after its mutation request succeeds.
 * It keeps two mounted hooks for the same file (for example a future
 * detail pane and a waveform strip) in sync without a global store. It
 * is not a cross-process event and carries no persistence.
 */
export const FILE_REGIONS_CHANGED_EVENT = "file-regions:changed";

export type FileRegionsChangedDetail = {
  fileId: string;
  /** Emitting hook instance; other hooks ignore only their own event. */
  sourceId?: string;
};

export function dispatchFileRegionsChanged(fileId: string, sourceId?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<FileRegionsChangedDetail>(FILE_REGIONS_CHANGED_EVENT, {
      detail: { fileId, sourceId },
    }),
  );
}
