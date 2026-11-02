// One request channel between the command palette and the Make Pack dialog.
// The dialog is mounted by the page and owned by page state; palette entries
// for `make-pack-v2` used to run the command headless, which returns a review
// plan with nowhere to confirm it. They now hand the source to the dialog,
// exactly as the row and shelf entry points do.
export type MakePackSource = "selection" | "shelf" | "recent";

export interface MakePackRequest {
  source: MakePackSource;
  fileIds: string[];
}

type Listener = (request: MakePackRequest) => void;

const listeners = new Set<Listener>();

export function requestMakePack(request: MakePackRequest): void {
  for (const listener of listeners) listener(request);
}

export function subscribeMakePack(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
