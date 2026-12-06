import fs from "node:fs";
import path from "node:path";

import { getLibraryRoots } from "@/lib/db";
import type {
  V2DirectoryEntry,
  V2DirectoryListingOptions,
  V2FolderScanPorts,
  V2PathIo,
} from "@yard-core";

/**
 * Application folder-scan ports for v2 operations (Application
 * context, E1 #176).
 *
 * Node-backed directory listing and empty-directory removal behind
 * the authorized folder services in core `maintenance.ts`: core
 * authorizes every path (Library roots or readable source grants for
 * listing, Library roots only for deletion) through the filesystem
 * guards, then calls these ports for the bytes. Removal uses a
 * non-recursive delete so a folder that gained contents between the
 * emptiness check and the removal fails instead of deleting data.
 * No v1 extension modules imported.
 *
 * Sizes are opt-in (`withSizes`): a listing's names and kinds come from
 * the `readdir` itself, so a walk that only needs those (Folder
 * Janitor) pays one directory read instead of one stat per file. When
 * sizes are asked for (Library Gatherer's preview), the stats run with
 * a bounded fan-out so a 10k-file folder never holds 10k pending
 * stat promises (that unbounded `Promise.all` cost ~50 MB RSS).
 */

/** Files stat'ed concurrently per folder while filling sizes. */
const STAT_CONCURRENCY = 32;

const nodePathIo: V2PathIo = {
  realpath: (candidate) => fs.promises.realpath(candidate),
  lstat: async (candidate) => {
    try {
      const entry = await fs.promises.lstat(candidate);
      return { exists: true, isLink: entry.isSymbolicLink() };
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return { exists: false, isLink: false };
      }
      throw error;
    }
  },
};

export type V2FolderScanDeps = {
  libraryRoots?: () => readonly string[] | Promise<readonly string[]>;
  pathIo?: () => V2PathIo;
  listDirectory?: (
    canonicalPath: string,
    options?: V2DirectoryListingOptions,
  ) => Promise<V2DirectoryEntry[]>;
  removeEmptyDirectory?: (canonicalPath: string) => Promise<void>;
};

async function fillSizes(files: V2DirectoryEntry[]): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      if (index >= files.length) return;
      next += 1;
      const entry = files[index]!;
      try {
        const stats = await fs.promises.stat(entry.path);
        // A name that stopped being a regular file between the read
        // and the stat is reported as a directory, as it was when every
        // file was stat'ed.
        entry.kind = stats.isFile() ? "file" : "directory";
        entry.size = stats.isFile() ? stats.size : null;
      } catch {
        // Vanished between the read and the stat: keep the entry with
        // an unknown size rather than inventing a number.
        entry.size = null;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(STAT_CONCURRENCY, files.length) }, () => worker()),
  );
}

async function listDirectoryEntries(
  canonicalPath: string,
  options: V2DirectoryListingOptions = {},
): Promise<V2DirectoryEntry[]> {
  const names = await fs.promises.readdir(canonicalPath, { withFileTypes: true });
  const entries = names.map((entry): V2DirectoryEntry => {
    const entryPath = path.join(canonicalPath, entry.name);
    // Dirent kinds come from the directory read itself. Anything that
    // is not a regular file (directory, link, device) is handed to the
    // core walk as a "directory", which authorizes it before opening;
    // a link that escapes the root is denied there, not here.
    return entry.isFile()
      ? { name: entry.name, path: entryPath, kind: "file", size: null }
      : { name: entry.name, path: entryPath, kind: "directory", size: null };
  });
  if (options.withSizes !== true) return entries;
  await fillSizes(entries.filter((entry) => entry.kind === "file"));
  return entries;
}

/** Node-backed folder ports; pass deps only in tests. */
export function createV2FolderScanPorts(deps: V2FolderScanDeps = {}): V2FolderScanPorts {
  return {
    libraryRoots: deps.libraryRoots ?? (() => getLibraryRoots()),
    pathIo: deps.pathIo ?? (() => nodePathIo),
    listDirectory: deps.listDirectory ?? listDirectoryEntries,
    removeEmptyDirectory: deps.removeEmptyDirectory ??
      (async (canonicalPath) => {
        // Non-recursive: a folder that gained contents since the
        // emptiness check fails here instead of deleting data.
        await fs.promises.rm(canonicalPath, { recursive: false });
      }),
  };
}
