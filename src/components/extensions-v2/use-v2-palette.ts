"use client";

import { useCallback, useMemo } from "react";

import type { ExtensionV2Catalog } from "@yard-core";
import {
  DROP_RULES_V2_ID,
  DROP_RULES_V2_PREVIEW,
} from "@foleyard/drop-rules-v2";

import {
  resolveV2UiPoint,
  type V2UiState,
} from "@/lib/extensions-v2/contributions";

import {
  canOfferV2Command,
  routeForV2Command,
  runV2CommandOutcome,
  type V2CommandOpeners,
} from "./command-outcomes";

/**
 * Bridge between the v2 catalog and the existing command palette
 * (Application context, R6).
 *
 * Pure resolution over the already-loaded catalog: the caller passes
 * the `useV2Catalog` snapshot, so selection changes re-resolve locally
 * instead of refetching the catalog and states on every selection.
 * Entries keep v1 palette IDs untouched — v2 entries use the `v2tool:`
 * prefix and dispatch through `runV2Command`, so v1 entries and
 * shortcuts keep working. Unavailable entries are omitted here (the
 * palette filters by query); the dedicated `V2PaletteSection` shows
 * reasons.
 *
 * Offering is a promise about the outcome: an entry appears only when its
 * command has a route this renderer can carry through (a surface or dialog
 * opener is wired, or a selection supplies the command's input). Commands
 * whose result has nowhere to go are hidden instead of answered with a
 * generic success. Dispatch itself is `runV2CommandOutcome`.
 */
export type V2PaletteBridgeCommand = {
  extensionId: string;
  extensionName: string;
  commandId: string;
  title: string;
};

export function useV2PaletteBridge(
  selectedIds: string[],
  catalog: ExtensionV2Catalog | null,
  uiState: V2UiState,
  openers: V2CommandOpeners = {},
): {
  v2ToolCommands: V2PaletteBridgeCommand[];
  runV2Command: (extensionId: string, commandId: string, title?: string) => void;
} {
  const selectionKey = selectedIds.join("\0");
  const {
    openJanitor,
    openGather,
    openDropPreview,
    openSaveSearch,
    showShelf,
    showAutoTag,
    openExtensionSettings,
    requestClearShelf,
  } = openers;

  const items = useMemo(() => {
    const fileIds = selectionKey.split("\0").filter(Boolean);
    const paletteOpeners: V2CommandOpeners = {
      openJanitor,
      openGather,
      openDropPreview,
      openSaveSearch,
      showShelf,
      showAutoTag,
      openExtensionSettings,
      requestClearShelf,
    };
    const offered = (item: {
      extensionId: string;
      commandId: string;
    }): boolean => {
      const route = routeForV2Command(item.extensionId, item.commandId);
      return (
        route !== null &&
        canOfferV2Command(route, paletteOpeners, fileIds.length > 0)
      );
    };
    const resolved = resolveV2UiPoint(
      catalog,
      "palette",
      { fileIds },
      uiState,
    ).filter((item) => item.availability.available && offered(item));
    if (fileIds.length === 0) return resolved;
    // Drop Rules preview is declared for the palette but its scope is
    // `drop`: offer it against the current selection, which is what the
    // preview dialog plans names for. Apply and prepare-drag stay in the
    // drop menu because they need a staging/destination grant.
    const dropPreview = resolveV2UiPoint(
      catalog,
      "palette",
      { fileIds, dropFileCount: fileIds.length },
      uiState,
    ).filter(
      (item) =>
        item.availability.available &&
        item.extensionId === DROP_RULES_V2_ID &&
        item.commandId === DROP_RULES_V2_PREVIEW &&
        offered(item) &&
        !resolved.some((existing) => existing.key === item.key),
    );
    return [...resolved, ...dropPreview];
  }, [
    catalog,
    selectionKey,
    uiState,
    openJanitor,
    openGather,
    openDropPreview,
    openSaveSearch,
    showShelf,
    showAutoTag,
    openExtensionSettings,
    requestClearShelf,
  ]);

  const runV2Command = useCallback(
    (extensionId: string, commandId: string, title = commandId) => {
      void runV2CommandOutcome({
        extensionId,
        commandId,
        title,
        fileIds: selectionKey.split("\0").filter(Boolean),
        openers: {
          openJanitor,
          openGather,
          openDropPreview,
          openSaveSearch,
          showShelf,
          showAutoTag,
          openExtensionSettings,
          requestClearShelf,
        },
      });
    },
    [
      selectionKey,
      openJanitor,
      openGather,
      openDropPreview,
      openSaveSearch,
      showShelf,
      showAutoTag,
      openExtensionSettings,
      requestClearShelf,
    ],
  );

  return {
    v2ToolCommands: items.map((item) => ({
      extensionId: item.extensionId,
      extensionName: item.extensionName,
      commandId: item.commandId,
      title: item.title,
    })),
    runV2Command,
  };
}
