import fs from "node:fs";

/**
 * Moves one path to the OS Recycle Bin / Trash. Rejects when the OS refuses,
 * so a failing capability is never mistaken for a disposed file.
 */
export type TrashItem = (path: string) => Promise<void>;

/** Where a file's bytes went: recoverable from the OS, or gone for good. */
export type DisposalOutcome = "trashed" | "unlinked";

/**
 * The packaged desktop runtime installs Electron's `shell.trashItem` here
 * before it starts the bundled Next server, which runs in the same main
 * process. Web and test runtimes never install it, so the unlink fallback is
 * the default and the API reports the difference instead of guessing.
 */
const DESKTOP_TRASH_KEY = "__foleyardDesktopTrashItem" as const;

export function installDesktopTrashItem(trashItem: TrashItem | null): void {
  const store = globalThis as Record<string, unknown>;
  if (trashItem) {
    store[DESKTOP_TRASH_KEY] = trashItem;
  } else {
    delete store[DESKTOP_TRASH_KEY];
  }
}

export function getDesktopTrashItem(): TrashItem | null {
  const candidate = (globalThis as Record<string, unknown>)[DESKTOP_TRASH_KEY];
  return typeof candidate === "function" ? (candidate as TrashItem) : null;
}

export interface DisposeDependencies {
  /** A recycle-bin capability, or null/undefined when the runtime has none. */
  trashItem?: TrashItem | null;
  /** Removes a path outright. Injectable so tests can observe the fallback. */
  unlink?: (path: string) => Promise<void>;
}

function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

/**
 * Dispose of one file's bytes. The OS trash is used whenever the runtime
 * offers one; otherwise the file is unlinked and the caller reports that it
 * cannot be recovered. A trash call that fails is a failure — it is never
 * silently escalated to unlink, because giving up recoverability is the
 * destructive choice, not the safe one.
 *
 * A file that is already gone counts as disposed with either strategy: the row
 * is stale, nothing was destroyed here.
 */
export async function disposeFile(
  path: string,
  { trashItem, unlink }: DisposeDependencies = {},
): Promise<DisposalOutcome> {
  const remove = unlink ?? ((target: string) => fs.promises.unlink(target));

  if (trashItem) {
    try {
      await trashItem(path);
      return "trashed";
    } catch (error) {
      if (isMissingFile(error)) {
        return "unlinked";
      }
      throw error;
    }
  }

  try {
    await remove(path);
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
  }
  return "unlinked";
}
