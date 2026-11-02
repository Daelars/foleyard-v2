import { batchMarkRemoved, getFilesByIds, getLibraryRoots } from "@/lib/db";
import { resolveReadablePath } from "@/lib/filesystem-boundary";
import {
  disposeFile,
  getDesktopTrashItem,
  type DisposalOutcome,
  type TrashItem,
} from "@/lib/files/disposal";

export interface DeleteFilesOptions {
  /**
   * Overrides the runtime recycle-bin capability. Omit to use the desktop
   * one when present; pass `null` to force the unlink fallback.
   */
  trashItem?: TrashItem | null;
  /** Removes a path outright. Injectable for tests of the fallback. */
  unlink?: (path: string) => Promise<void>;
}

export interface DeleteFilesResult {
  /** Ids that are no longer in the library, whether trashed or unlinked. */
  removed: string[];
  failed: Array<{ id: string; error: string }>;
  /** Ids whose bytes went to the OS Recycle Bin / Trash. */
  trashed: string[];
  /** Ids whose bytes were unlinked because no trash was available. */
  unlinked: string[];
}

export async function deleteFiles(
  fileIds: string[],
  permanent: boolean,
  options: DeleteFilesOptions = {},
): Promise<DeleteFilesResult> {
  const removed: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  const trashed: string[] = [];
  const unlinked: string[] = [];
  const now = new Date().toISOString();

  const trashItem =
    options.trashItem === undefined ? getDesktopTrashItem() : options.trashItem;

  const byId = new Map(getFilesByIds(fileIds).map((record) => [record.id, record]));
  const removedPaths: string[] = [];

  const ids = fileIds;
  const concurrency = 8;
  type DeleteOutcome =
    | { id: string; error: string }
    | { id: string; path: string; disposal?: DisposalOutcome };
  for (let start = 0; start < ids.length; start += concurrency) {
    const batch = ids.slice(start, start + concurrency);
    const results: DeleteOutcome[] = await Promise.all(
      batch.map(async (id): Promise<DeleteOutcome> => {
        const record = byId.get(id);
        if (!record) {
          return { id, error: 'Not found' };
        }

        let disposal: DisposalOutcome | undefined;
        if (permanent === true) {
          const readable = await resolveReadablePath(record.path, getLibraryRoots());
          if (!readable) return { id, error: 'File is missing or outside the configured Library roots' };
          try {
            disposal = await disposeFile(readable, {
              trashItem,
              unlink: options.unlink,
            });
          } catch (error) {
            return {
              id,
              error: error instanceof Error ? error.message : 'Delete failed',
            };
          }
        }

        return { id, path: record.path, disposal };
      }),
    );

    for (const result of results) {
      if ("error" in result) {
        failed.push({ id: result.id, error: result.error });
      } else {
        removed.push(result.id);
        removedPaths.push(result.path);
        if (result.disposal === "trashed") {
          trashed.push(result.id);
        } else if (result.disposal === "unlinked") {
          unlinked.push(result.id);
        }
      }
    }
  }

  if (removedPaths.length > 0) {
    batchMarkRemoved(removedPaths, now, now);
  }

  return { removed, failed, trashed, unlinked };
}
