"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import type { FileTableDirectory } from "@/components/FileTable/types";
import type { TagOrigin } from "@yard-core";
import { SOUND_SHELF_V2_ID, SOUND_SHELF_V2_LIST } from "@foleyard/sound-shelf-v2";
import { invokeV2Command } from "@/lib/extensions-v2/contributions";
import { useFavorites } from "./use-favorites";
import {
  applyBulkFavorite,
  applyBulkTag,
  describeFilesQuery,
  pageLimit,
  rollbackBulkFavorite,
  rollbackBulkTags,
  snapshotBulkFavorites,
  snapshotBulkTags,
  sortFileRecords,
  type BulkFavoritesBatch,
  type BulkTagBatch,
  type FileSortDir,
  type FileSortKey,
  type LibraryView,
} from "./file-query";
import type { FileRecord, TagRecord } from "./types";

export type { BulkFavoritesBatch, BulkTagBatch, FileSortDir, FileSortKey, LibraryView };

export interface LibraryFilesCallbacks {
  getTags: () => TagRecord[];
  getSelectedFile: () => FileRecord | null;
  syncSelectedFile: (updater: (prev: FileRecord | null) => FileRecord | null) => void;
  onFilesRemoved: (removedIds: Set<string>, mode: "bulk" | "single") => void;
  /** Shelf view loads through the sound-shelf-v2 list command plus files hydration. */
  onShelfItemsLoaded: (items: FileRecord[]) => void;
}

export interface LibraryFilesInput extends LibraryFilesCallbacks {
  libraryRoots: string[];
  view: LibraryView;
  /** Debounced search text. */
  search: string;
  collectionId: string | null;
  tagId: string | null;
  tagOrigin: TagOrigin | null;
  directory: FileTableDirectory | null;
  /** All files view: folder rows at the library root instead of the flat list. */
  browseFolders: boolean;
}

interface FilesPage {
  files?: FileRecord[];
  /** Scope population with every filter applied, independent of paging. */
  total?: number;
  favoritesTotal?: number;
  hasMore?: boolean;
  /** Opaque keyset cursor for the next page (#256). */
  nextCursor?: string | null;
}

/**
 * Copy for the list's inline error state. The header drops its count and the
 * table offers a Retry instead of the empty state, so a failed `/api/files`
 * is never read as an empty library.
 */
export const LIBRARY_LOAD_ERROR = "Couldn't load your library";

/** One toast slot per failure kind, so retries replace instead of stack. */
const LIBRARY_ERROR_TOAST_ID = "library-files-error";
const LIBRARY_MORE_ERROR_TOAST_ID = "library-files-more-error";
const LIBRARY_SHELF_ERROR_TOAST_ID = "library-shelf-error";
const LIBRARY_DIRECTORIES_ERROR_TOAST_ID = "library-directories-error";

/**
 * Library files data layer: server-sorted list, pagination, directories,
 * favorites count, and every file mutation with its optimistic update and
 * rollback in one place. The view keeps selection, palette, dialog, and
 * transport state and only wires side-effect callbacks.
 */
export function useLibraryFiles(input: LibraryFilesInput) {
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [directories, setDirectories] = useState<FileTableDirectory[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [hasMoreFiles, setHasMoreFiles] = useState(false);
  /**
   * The current scope's whole population, from `/api/files` `total`. The
   * library header shows this instead of the loaded page length; null until
   * the first list response arrives.
   */
  const [totalFiles, setTotalFiles] = useState<number | null>(null);
  /** Non-null when the last list load failed; the table shows it with Retry. */
  const [filesError, setFilesError] = useState<string | null>(null);
  const {
    favoritesCount,
    loadFavoritesCount,
    noteFavoritesTotal,
  } = useFavorites();
  const [sort, setSort] = useState<{ key: FileSortKey; dir: FileSortDir }>({
    key: "filename",
    dir: 1,
  });

  const filesRequestIdRef = useRef(0);
  const filesQueryRef = useRef<string | null>(null);
  /**
   * The last list query requested, successful or not. Mount loads files
   * before `/api/settings` supplies the roots, then the dependency change
   * asks for the same flat query again; this key makes the second ask a
   * no-op. Explicit refreshes pass `force`.
   */
  const filesLoadKeyRef = useRef<string | null>(null);
  const filesNextCursorRef = useRef<string | null>(null);
  const isLoadingMoreFilesRef = useRef(false);
  const directoriesRequestIdRef = useRef(0);

  // Callbacks are mirrored so loader identities stay stable across renders.
  const callbacksRef = useRef<LibraryFilesCallbacks>({
    getTags: input.getTags,
    getSelectedFile: input.getSelectedFile,
    syncSelectedFile: input.syncSelectedFile,
    onFilesRemoved: input.onFilesRemoved,
    onShelfItemsLoaded: input.onShelfItemsLoaded,
  });
  useEffect(() => {
    callbacksRef.current = {
      getTags: input.getTags,
      getSelectedFile: input.getSelectedFile,
      syncSelectedFile: input.syncSelectedFile,
      onFilesRemoved: input.onFilesRemoved,
      onShelfItemsLoaded: input.onShelfItemsLoaded,
    };
  });

  const orderedFiles = useMemo(
    // List views arrive server-ordered so infinite scroll appends
    // globally-correct pages; only the shelf view sorts client-side.
    () => (input.view === "shelf" ? sortFileRecords(files, sort.key, sort.dir) : files),
    [files, sort, input.view],
  );
  const filesRef = useRef(orderedFiles);
  useEffect(() => {
    filesRef.current = orderedFiles;
  }, [orderedFiles]);

  const flipSort = useCallback((key: FileSortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 1 ? -1 : 1 }
        : { key, dir: 1 },
    );
  }, []);

  const loadFiles = useCallback(async (force = false) => {
    if (input.view === "shelf") {
      const requestId = filesRequestIdRef.current + 1;
      filesRequestIdRef.current = requestId;
      filesQueryRef.current = null;
      filesLoadKeyRef.current = null;
      filesNextCursorRef.current = null;
      isLoadingMoreFilesRef.current = false;
      setHasMoreFiles(false);
      setFilesError(null);
      setIsLoadingFiles(true);
      try {
        // Sound Shelf v2 owns membership and read-time repair; this
        // data layer only hydrates the returned ids into records.
        const invoked = await invokeV2Command({
          extensionId: SOUND_SHELF_V2_ID,
          commandId: SOUND_SHELF_V2_LIST,
        });
        if (!invoked.ok) {
          throw new Error(invoked.message);
        }
        const body = invoked.body as {
          ok?: boolean;
          error?: { message?: string };
          outcome?: { value?: { ids?: string[] } };
        };
        if (!body?.ok) {
          throw new Error(body?.error?.message ?? "Failed to fetch shelf");
        }
        const ids = body.outcome?.value?.ids ?? [];
        const params = new URLSearchParams();
        if (ids.length > 0) {
          params.set("ids", ids.join(","));
        }
        const res = await fetch(`/api/files?${params.toString()}`);
        if (!res.ok) {
          throw new Error("Failed to fetch shelf");
        }
        const data = (await res.json()) as { files?: FileRecord[] };
        if (filesRequestIdRef.current === requestId) {
          const items = (data.files ?? []) as FileRecord[];
          setFiles(items);
          setTotalFiles(items.length);
          callbacksRef.current.onShelfItemsLoaded(items);
        }
      } catch {
        if (filesRequestIdRef.current === requestId) {
          toast.error("Failed to load shelf", { id: LIBRARY_SHELF_ERROR_TOAST_ID });
        }
      } finally {
        if (filesRequestIdRef.current === requestId) {
          setIsLoadingFiles(false);
        }
      }
      return;
    }

    const described = describeFilesQuery({
      view: input.view,
      search: input.search,
      collectionId: input.collectionId,
      tagId: input.tagId,
      tagOrigin: input.tagOrigin,
      directory: input.directory,
      libraryRoots: input.libraryRoots,
      browseFolders: input.browseFolders,
      sort,
    });
    if (described.kind !== "list") {
      filesRequestIdRef.current += 1;
      filesLoadKeyRef.current = null;
      filesQueryRef.current = null;
      filesNextCursorRef.current = null;
      isLoadingMoreFilesRef.current = false;
      setHasMoreFiles(false);
      setFiles([]);
      setTotalFiles(0);
      setFilesError(null);
      setIsLoadingFiles(false);
      return;
    }

    // The route mounts before `/api/settings` supplies the roots, then asks
    // again with the same roots-independent query. One key means one first
    // page: the duplicate ask is a no-op, and explicit refreshes pass
    // `force` (scan settle, retry, shelf change).
    if (!force && filesLoadKeyRef.current === described.query) {
      return;
    }

    const requestId = filesRequestIdRef.current + 1;
    filesRequestIdRef.current = requestId;
    filesQueryRef.current = null;
    filesLoadKeyRef.current = described.query;
    filesNextCursorRef.current = null;
    isLoadingMoreFilesRef.current = false;
    setHasMoreFiles(false);
    setFilesError(null);
    // The previous scope's population says nothing about this query; the
    // header falls back to the loaded rows until this page answers.
    setTotalFiles(null);
    setIsLoadingFiles(true);
    try {
      const response = await fetch(`/api/files?${described.fetchParams}`);
      if (!response.ok) {
        throw new Error("Failed to fetch files");
      }
      const data = (await response.json()) as FilesPage;
      const pageFiles = data.files ?? [];
      if (filesRequestIdRef.current !== requestId) {
        return;
      }
      filesQueryRef.current = described.query;
      filesNextCursorRef.current =
        typeof data.nextCursor === "string" ? data.nextCursor : null;
      setFiles(pageFiles);
      setTotalFiles(
        typeof data.total === "number" ? data.total : pageFiles.length,
      );
      setHasMoreFiles(data.hasMore === true && pageFiles.length > 0);
      noteFavoritesTotal(data.favoritesTotal);
      toast.dismiss(LIBRARY_ERROR_TOAST_ID);
    } catch {
      if (filesRequestIdRef.current === requestId) {
        // A retry must reach the server even when the query is unchanged.
        filesLoadKeyRef.current = null;
        setFilesError(LIBRARY_LOAD_ERROR);
        toast.error("Failed to load library", { id: LIBRARY_ERROR_TOAST_ID });
      }
    } finally {
      if (filesRequestIdRef.current === requestId) {
        setIsLoadingFiles(false);
      }
    }
  }, [
    input.view,
    input.search,
    input.collectionId,
    input.tagId,
    input.tagOrigin,
    input.directory,
    input.libraryRoots,
    input.browseFolders,
    sort,
    noteFavoritesTotal,
  ]);

  const loadMoreFiles = useCallback(async () => {
    // Pagination reuses the stored list query (filters plus sort) and its
    // opaque keyset cursor, so the next page continues the server's global
    // order without a deep OFFSET (#256).
    const query = filesQueryRef.current;
    const cursor = filesNextCursorRef.current;
    if (
      query === null ||
      cursor === null ||
      !hasMoreFiles ||
      isLoadingFiles ||
      isLoadingMoreFilesRef.current
    ) {
      return;
    }
    isLoadingMoreFilesRef.current = true;
    const requestId = filesRequestIdRef.current;
    const params = new URLSearchParams(query);
    params.set("limit", String(pageLimit()));
    params.set("cursor", cursor);
    try {
      const response = await fetch(`/api/files?${params.toString()}`);
      if (!response.ok) {
        throw new Error("Failed to fetch more files");
      }
      const data = (await response.json()) as FilesPage;
      const pageFiles = data.files ?? [];
      if (filesRequestIdRef.current !== requestId) {
        return;
      }
      filesNextCursorRef.current =
        typeof data.nextCursor === "string" ? data.nextCursor : null;
      setFiles((current) => [...current, ...pageFiles]);
      setHasMoreFiles(data.hasMore === true && pageFiles.length > 0);
    } catch {
      if (filesRequestIdRef.current === requestId) {
        toast.error("Failed to load more files", {
          id: LIBRARY_MORE_ERROR_TOAST_ID,
        });
      }
    } finally {
      isLoadingMoreFilesRef.current = false;
    }
  }, [hasMoreFiles, isLoadingFiles]);

  const loadDirectories = useCallback(async () => {
    const requestId = directoriesRequestIdRef.current + 1;
    directoriesRequestIdRef.current = requestId;

    if (
      input.search.trim() ||
      input.tagId ||
      input.view === "favorites" ||
      input.view === "collection" ||
      input.view === "extensions" ||
      input.view === "shelf" ||
      (input.view === "all" && !input.browseFolders)
    ) {
      setDirectories([]);
      return;
    }
    try {
      const params = new URLSearchParams();
      if (input.directory) {
        params.set("root", input.directory.libraryRoot);
        if (input.directory.directory) {
          params.set("parent", input.directory.directory);
        }
      }
      const res = await fetch(`/api/directories?${params.toString()}`);
      const data = await res.json();
      if (directoriesRequestIdRef.current === requestId) {
        setDirectories(data.directories ?? []);
      }
    } catch (error) {
      if (directoriesRequestIdRef.current === requestId) {
        console.error("Failed to load directories:", error);
        toast.error("Failed to load directories", {
          id: LIBRARY_DIRECTORIES_ERROR_TOAST_ID,
        });
      }
    }
  }, [input.search, input.view, input.directory, input.tagId, input.browseFolders]);

  /**
   * One batch, one request, one outcome. The batch carries an explicit target
   * state, runs server-side in a single transaction, and returns the new
   * favourites total, which the client consumes instead of refetching per
   * item. Rollback is per-batch and merge-only: only this batch's flags are
   * restored, so concurrent edits to the same files are not clobbered.
   */
  const sendFavoritesBatch = useCallback(
    async (batch: BulkFavoritesBatch, silent = false) => {
      const targets = new Set(batch.ids);
      if (targets.size === 0) {
        return true;
      }
      const snapshot = filesRef.current;
      const previous = snapshotBulkFavorites(snapshot, batch.ids);
      const selectedSnapshot = callbacksRef.current.getSelectedFile();
      setFiles((prev) => applyBulkFavorite(prev, batch.ids, batch.isFavorite));
      callbacksRef.current.syncSelectedFile((prev) =>
        prev && targets.has(prev.id) ? { ...prev, isFavorite: batch.isFavorite } : prev,
      );
      try {
        const response = await fetch("/api/files", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "setFavorites", ids: batch.ids, isFavorite: batch.isFavorite }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error ?? "Failed to update favorite status");
        }
        const data = (await response.json()) as { favoritesTotal?: number };
        noteFavoritesTotal(data.favoritesTotal);
        return true;
      } catch (error) {
        setFiles((prev) => rollbackBulkFavorite(prev, previous));
        if (selectedSnapshot && targets.has(selectedSnapshot.id)) {
          callbacksRef.current.syncSelectedFile((prev) =>
            prev && prev.id === selectedSnapshot.id
              ? { ...prev, isFavorite: selectedSnapshot.isFavorite }
              : prev,
          );
        }
        if (!silent) {
          toast.error(error instanceof Error ? error.message : "Failed to update favorite status");
        }
        return false;
      }
    },
    [noteFavoritesTotal],
  );

  const toggleFavorite = useCallback(
    async (id: string, silent = false) => {
      const current = filesRef.current.find((file) => file.id === id);
      const selected = callbacksRef.current.getSelectedFile();
      const isFavorite = !(current?.isFavorite ?? selected?.isFavorite ?? false);
      return sendFavoritesBatch({ ids: [id], isFavorite }, silent);
    },
    [sendFavoritesBatch],
  );

  /**
   * One batch, one request, one outcome. The batch carries an explicit
   * attach/detach target and runs server-side in a single transaction.
   * Rollback is per-batch and merge-only: only this batch's tag lists are
   * restored, so concurrent edits to the same files are not clobbered.
   */
  const sendTagBatch = useCallback(async (batch: BulkTagBatch, silent = false) => {
    const targets = new Set(batch.fileIds);
    if (targets.size === 0) {
      return true;
    }
    const callbacks = callbacksRef.current;
    const snapshot = filesRef.current;
    const previous = snapshotBulkTags(snapshot, batch.fileIds);
    const selectedSnapshot = callbacks.getSelectedFile();
    const tags = callbacks.getTags();
    setFiles((prev) => applyBulkTag(prev, batch.fileIds, batch.tagId, batch.attached, tags));
    if (selectedSnapshot && targets.has(selectedSnapshot.id)) {
      callbacks.syncSelectedFile((prev) => {
        if (!prev || prev.id !== selectedSnapshot.id) {
          return prev;
        }
        const hasTag = prev.tags.some((tag) => tag.id === batch.tagId);
        if (batch.attached && !hasTag) {
          const known = tags.find((tag) => tag.id === batch.tagId);
          return {
            ...prev,
            tags: [...prev.tags, { ...(known ?? { id: batch.tagId, name: "" }), origin: "manual" as const }],
          };
        }
        if (!batch.attached && hasTag) {
          return { ...prev, tags: prev.tags.filter((tag) => tag.id !== batch.tagId) };
        }
        return prev;
      });
    }
    try {
      const response = await fetch("/api/files", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "setFileTag",
          fileIds: batch.fileIds,
          tagId: batch.tagId,
          attached: batch.attached,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? "Failed to update tag");
      }
      const data = (await response.json()) as { favoritesTotal?: number };
      noteFavoritesTotal(data.favoritesTotal);
      return true;
    } catch (error) {
      setFiles((prev) => rollbackBulkTags(prev, previous));
      if (selectedSnapshot && targets.has(selectedSnapshot.id)) {
        callbacks.syncSelectedFile((prev) =>
          prev && prev.id === selectedSnapshot.id
            ? { ...prev, tags: selectedSnapshot.tags }
            : prev,
        );
      }
      if (!silent) {
        toast.error(error instanceof Error ? error.message : "Failed to update tag");
      }
      return false;
    }
  }, [noteFavoritesTotal]);

  const toggleFileTag = useCallback(
    async (fileId: string, tagId: string, silent = false) => {
      const file = filesRef.current.find((entry) => entry.id === fileId);
      if (!file) {
        return false;
      }
      const attached = !file.tags.some((tag) => tag.id === tagId);
      return sendTagBatch({ fileIds: [fileId], tagId, attached }, silent);
    },
    [sendTagBatch],
  );

  /** One batch, one request: favourite every id in the batch. */
  const bulkFavorite = useCallback(
    async (ids: string[], isFavorite = true) => {
      const ok = await sendFavoritesBatch({ ids, isFavorite }, true);
      if (!ok) {
        toast.error("Failed to update favorite status");
      }
      return ok;
    },
    [sendFavoritesBatch],
  );

  /** One batch, one request: attach the tag to every id in the batch. */
  const bulkTag = useCallback(
    async (ids: string[], tagId: string, attached = true) => {
      const ok = await sendTagBatch({ fileIds: ids, tagId, attached }, true);
      if (!ok) {
        toast.error("Failed to update tag");
      }
      return ok;
    },
    [sendTagBatch],
  );

  const removeMany = useCallback(
    async (ids: string[], permanent: boolean, mode: "bulk" | "single") => {
      const snapshot = filesRef.current;
      const targets = new Set(ids);
      setFiles((prev) => prev.filter((file) => !targets.has(file.id)));
      try {
        const res = await fetch("/api/files", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileIds: ids, permanent }),
        });
        if (!res.ok) {
          throw new Error();
        }
        const data = (await res.json()) as {
          removed?: string[];
          failed?: Array<{ id: string }>;
          trashed?: string[];
          unlinked?: string[];
        };
        const removedIds = new Set(data.removed ?? ids);
        // Server truth wins: restore anything the server did not remove.
        setFiles((prev) => [
          ...prev,
          ...snapshot.filter((file) => targets.has(file.id) && !removedIds.has(file.id)),
        ]);
        setTotalFiles((total) =>
          total === null ? total : Math.max(0, total - removedIds.size),
        );
        callbacksRef.current.onFilesRemoved(removedIds, mode);
        void loadFavoritesCount();
        return {
          removedIds,
          failed: data.failed ?? [],
          trashed: data.trashed ?? [],
          unlinked: data.unlinked ?? [],
        };
      } catch {
        setFiles(snapshot);
        toast.error("Failed to remove files");
        return null;
      }
    },
    [loadFavoritesCount],
  );

  const bulkRemove = useCallback(
    async (ids: string[], choice: "library" | "disk") => {
      if (ids.length === 0) {
        return;
      }
      const result = await removeMany(ids, choice === "disk", "bulk");
      if (!result) {
        return;
      }
      if (result.failed.length > 0) {
        toast.error(`Could not remove ${result.failed.length} file(s)`);
      } else if (choice === "disk") {
        const trashed = result.trashed.length;
        const unlinked = result.unlinked.length;
        if (trashed > 0 && unlinked > 0) {
          toast.success(
            `Moved ${trashed} file(s) to the Recycle Bin, deleted ${unlinked} permanently`,
          );
        } else if (trashed > 0) {
          toast.success(`Moved ${trashed} file(s) to the Recycle Bin`);
        } else if (unlinked > 0) {
          toast.success(`Deleted ${unlinked} file(s) from disk permanently`);
        } else {
          toast.success(`Deleted ${result.removedIds.size} file(s) from disk`);
        }
      } else {
        toast.success(`Removed ${result.removedIds.size} file(s) from library`);
      }
    },
    [removeMany],
  );

  const removeFile = useCallback(
    async (id: string, filename: string) => {
      const result = await removeMany([id], false, "single");
      if (!result) {
        return;
      }
      if (result.failed.some((item) => item.id === id)) {
        // removeMany already restored the file from the server truth.
        toast.error("Failed to remove file from library");
        return;
      }
      toast.success(`Removed ${filename} from library`);
    },
    [removeMany],
  );

  return {
    files,
    /** Scope population from the list API; falls back to the loaded rows. */
    totalFiles,
    /** Set when the last list load failed; the table shows Retry for it. */
    filesError,
    orderedFiles,
    sortKey: sort.key,
    sortDir: sort.dir,
    flipSort,
    directories,
    isLoadingFiles,
    hasMoreFiles,
    favoritesCount,
    loadFiles,
    loadMoreFiles,
    loadDirectories,
    loadFavoritesCount,
    toggleFavorite: useCallback(
      async (id: string) => {
        await toggleFavorite(id);
      },
      [toggleFavorite],
    ),
    toggleFileTag: useCallback(
      async (fileId: string, tagId: string) => {
        await toggleFileTag(fileId, tagId);
      },
      [toggleFileTag],
    ),
    bulkFavorite,
    bulkTag,
    bulkRemove,
    removeFile,
  };
}
