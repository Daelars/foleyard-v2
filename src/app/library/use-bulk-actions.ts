"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type BulkRemoveChoice = "library" | "disk";

export interface BulkActionsInput {
  getSelectedIds: () => string[];
  bulkFavorite: (ids: string[]) => Promise<unknown>;
  bulkTag: (ids: string[], tagId: string) => Promise<unknown>;
  bulkRemove: (ids: string[], choice: BulkRemoveChoice) => Promise<unknown>;
  addToShelf: (ids: string[]) => Promise<unknown>;
  enqueue: (ids: string[]) => void;
  removeFile: (id: string, filename: string) => Promise<unknown>;
  reloadShelfCount: () => void;
}

/**
 * Bulk actions over the multi-select: favourite, queue, shelf, tag, and
 * remove run as single-request batches with explicit target state. Remove
 * asks inline in the bulk pill and executes against the Settings → General
 * default target (V8 settled the two-choice picker away). Every handler
 * takes its ids explicitly at call time; selection clearing after a bulk
 * remove happens in the files data layer, never here.
 */
export function useBulkActions(input: BulkActionsInput) {
  const [confirmBulkRemove, setConfirmBulkRemove] = useState(false);

  const inputRef = useRef(input);
  useEffect(() => {
    inputRef.current = input;
  });

  const handleBulkSaveAll = useCallback(async () => {
    await inputRef.current.bulkFavorite(inputRef.current.getSelectedIds());
  }, []);

  const handleBulkAddToQueue = useCallback(() => {
    inputRef.current.enqueue(inputRef.current.getSelectedIds());
  }, []);

  const handleBulkAddToShelf = useCallback(async () => {
    await inputRef.current.addToShelf(inputRef.current.getSelectedIds());
  }, []);

  const handleBulkTag = useCallback(async (tagId: string) => {
    await inputRef.current.bulkTag(inputRef.current.getSelectedIds(), tagId);
  }, []);

  const handleRemoveFile = useCallback(
    async (file: { id: string; filename: string }) => {
      await inputRef.current.removeFile(file.id, file.filename);
      inputRef.current.reloadShelfCount();
    },
    [],
  );

  const requestBulkRemove = useCallback(() => setConfirmBulkRemove(true), []);
  const cancelBulkRemove = useCallback(() => setConfirmBulkRemove(false), []);

  const executeBulkRemove = useCallback(async (choice: BulkRemoveChoice) => {
    const ids = inputRef.current.getSelectedIds();
    setConfirmBulkRemove(false);
    if (ids.length === 0) {
      return;
    }
    await inputRef.current.bulkRemove(ids, choice);
  }, []);

  return {
    confirmBulkRemove,
    requestBulkRemove,
    cancelBulkRemove,
    handleBulkSaveAll,
    handleBulkAddToQueue,
    handleBulkAddToShelf,
    handleBulkTag,
    executeBulkRemove,
    handleRemoveFile,
  };
}
