"use client";

import { useCallback, useMemo } from "react";
import { toast } from "sonner";

import type { ExtensionV2Catalog } from "@yard-core";
import {
  MAKE_PACK_V2_ID,
  MAKE_PACK_V2_SOURCE_RECENT,
  MAKE_PACK_V2_SOURCE_SELECTION,
  MAKE_PACK_V2_SOURCE_SHELF,
  type MakePackV2Source,
} from "@foleyard/make-pack-v2";
import {
  FOLDER_JANITOR_V2_DELETE_FOLDERS,
  FOLDER_JANITOR_V2_ID,
  FOLDER_JANITOR_V2_SCAN_FOLDER,
  FOLDER_JANITOR_V2_SCAN_LIBRARY,
} from "@foleyard/folder-janitor-v2";
import { LIBRARY_GATHERER_V2_ID } from "@foleyard/library-gatherer-v2";
import {
  DROP_RULES_V2_ID,
  DROP_RULES_V2_PREVIEW,
} from "@foleyard/drop-rules-v2";

import {
  invokeV2Command,
  resolveV2UiPoint,
  type V2UiState,
} from "@/lib/extensions-v2/contributions";
import { requestMakePack } from "@/lib/make-pack-request";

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
 */
export type V2PaletteBridgeCommand = {
  extensionId: string;
  extensionName: string;
  commandId: string;
  title: string;
};

export type V2PaletteDialogOpeners = {
  /** Open the janitor report dialog (library target). */
  onOpenJanitor?: () => void;
  /** Open the gather dialog (grant orchestration lives there). */
  onOpenGather?: () => void;
  /** Open the Drop Rules preview over the current selection. */
  onOpenDropRulesPreview?: (fileIds: string[]) => void;
};

const MAKE_PACK_SOURCES: Record<string, MakePackV2Source> = {
  [MAKE_PACK_V2_SOURCE_SELECTION]: "selection",
  [MAKE_PACK_V2_SOURCE_SHELF]: "shelf",
  [MAKE_PACK_V2_SOURCE_RECENT]: "recent",
};

export function useV2PaletteBridge(
  selectedIds: string[],
  catalog: ExtensionV2Catalog | null,
  uiState: V2UiState,
  openers: V2PaletteDialogOpeners = {},
): {
  v2ToolCommands: V2PaletteBridgeCommand[];
  runV2Command: (extensionId: string, commandId: string) => void;
} {
  const selectionKey = selectedIds.join("\0");

  const items = useMemo(() => {
    const fileIds = selectionKey.split("\0").filter(Boolean);
    const resolved = resolveV2UiPoint(catalog, "palette", { fileIds }, uiState).filter(
      (item) => item.availability.available,
    );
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
        !resolved.some((existing) => existing.key === item.key),
    );
    return [...resolved, ...dropPreview];
  }, [catalog, selectionKey, uiState]);
  const { onOpenJanitor, onOpenGather, onOpenDropRulesPreview } = openers;
  const runV2Command = useCallback(
    (extensionId: string, commandId: string) => {
      // Dialog-owned tools (same routing as row/menu invocation):
      // janitor scans/deletes and gather need their dialogs; only
      // index removals run headless from here.
      if (
        extensionId === FOLDER_JANITOR_V2_ID &&
        (commandId === FOLDER_JANITOR_V2_SCAN_LIBRARY ||
          commandId === FOLDER_JANITOR_V2_SCAN_FOLDER ||
          commandId === FOLDER_JANITOR_V2_DELETE_FOLDERS) &&
        onOpenJanitor
      ) {
        onOpenJanitor();
        return;
      }
      if (extensionId === LIBRARY_GATHERER_V2_ID && onOpenGather) {
        onOpenGather();
        return;
      }
      // Make Pack is dialog-owned: its commands return a review plan, so
      // running them headless leaves nowhere to confirm. Hand the source to
      // the dialog the row and shelf entry points use.
      if (extensionId === MAKE_PACK_V2_ID) {
        requestMakePack({
          source: MAKE_PACK_SOURCES[commandId] ?? "recent",
          fileIds: selectionKey.split("\0").filter(Boolean),
        });
        return;
      }
      if (
        extensionId === DROP_RULES_V2_ID &&
        commandId === DROP_RULES_V2_PREVIEW &&
        onOpenDropRulesPreview
      ) {
        onOpenDropRulesPreview(selectionKey.split("\0").filter(Boolean));
        return;
      }
      const fileIds = selectionKey.split("\0").filter(Boolean);
      void invokeV2Command({ extensionId, commandId, fileIds }).then((result) => {
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        const body = result.body as {
          ok?: boolean;
          error?: { message?: string };
          outcome?: { kind?: string; jobId?: string; planId?: string };
        };
        if (!body?.ok) {
          toast.error(body?.error?.message ?? "Extension command failed.");
          return;
        }
        if (body.outcome?.kind === "job") {
          toast.success(`Job started${body.outcome.jobId ? ` (${body.outcome.jobId})` : ""}.`);
        } else if (body.outcome?.kind === "review") {
          toast.success("Review ready — confirm in the extension panel.");
        } else {
          toast.success("Extension command completed.");
        }
      });
    },
    [selectionKey, onOpenJanitor, onOpenGather, onOpenDropRulesPreview],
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
