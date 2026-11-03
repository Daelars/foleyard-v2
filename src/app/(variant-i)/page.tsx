// Foleyard's root workspace surface.
//
// The app rebuilt with the variant I component library: the same hooks,
// data, navigation, views, dialogs and workflows as the retired previous
// workspace, with route-local presentation adapters rendering the I
// treatment.
"use client";

import type { FileRecord } from "../library/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PackagePlus, PanelLeft, X } from "lucide-react";
import { toast } from "sonner";

import { V3AudioPlayer, type AudioPlayerRef } from "./components/player";
import { V3CommandPalette } from "./components/palette";
import { BulkIcon, V3SelectionBulkBar } from "./components/bulk-bar";
import { V3LibraryDropZone } from "./components/extensions/drop-zone";
import { V3SelectionActions } from "./components/extensions/selection-actions";
import { V3ExtensionsSection } from "./components/extensions/settings-section";
import { V3ToolsCards } from "./components/extensions/tools-cards";
import { V3ExtensionSidebarPanels } from "./components/extensions/sidebar-panels";
import { getAvailableCapabilityIds } from "@/lib/capabilities";
import { useDesktopApp } from "@/lib/desktop";
import dynamic from "next/dynamic";
import { useV2PaletteBridge } from "@/components/extensions-v2/use-v2-palette";
import {
  runV2CommandOutcome,
  type V2CommandOpeners,
} from "@/components/extensions-v2/command-outcomes";
import { V3MakePackV2Dialog } from "./components/ext-flows/make-pack-v2";
import {
  MAKE_PACK_V2_ID,
  type MakePackV2Source,
} from "@/components/extensions/make-pack-v2/use-make-pack-v2";
import {
  AUTO_TAG_V2_FIND_SIMILAR,
  AUTO_TAG_V2_ID,
} from "@foleyard/auto-tag-v2";
import {
  FOLDER_JANITOR_V2_ID,
} from "@foleyard/folder-janitor-v2";
import { LIBRARY_GATHERER_V2_ID } from "@foleyard/library-gatherer-v2";
import { SMART_COLLECTIONS_V2_ID } from "@foleyard/smart-collections-v2";
import { SOUND_SHELF_V2_ID } from "@foleyard/sound-shelf-v2";
import {
  invokeV2Command,
  resolveV2UiPoint,
  useV2Catalog,
  type V2UiState,
} from "@/lib/extensions-v2/contributions";
import type { V2ResolvedContribution } from "@yard-core";
import { V3DesktopTitleBar } from "./components/title-bar";
import { VariantIToaster } from "./components/toasts";
import { V3ExtensionGrid } from "./components/extensions/extension-grid";
import { V3FolderJanitorDialog } from "./components/ext-flows/folder-janitor";
import { V3LibraryGathererDialog } from "./components/ext-flows/library-gatherer";
import { V3DropRulesV2PreviewDialog } from "./components/ext-flows/drop-rules-v2";
import { V3FirstRun } from "./components/onboarding";
import { V3FileTable, type LibraryDensity, type LibraryHeaderConfig } from "./components/file-table/file-table";
import { V3DossierPane } from "./components/dossier/dossier-pane";
import {
  V3DossierBlind,
  V3DossierLevels,
  V3DossierRegions,
} from "./components/dossier/analysis-workbench";
import { useDossierWorkbench } from "./components/dossier/use-dossier-workbench";
import { V3OrganizeView } from "./components/organize";
import { V3SettingsDialog } from "./components/settings/settings-dialog";
import { V3IconRail } from "./components/rail";
import { V3WorkspaceSidebar } from "./components/sidebar/sidebar";
import { resolveSidebarExtensions } from "./components/sidebar/model";
import { isV8SidebarEnabled } from "@/lib/v8-flags";
import {
  Button,
  Dialog,
  DialogTitle,
  VariantIProvider,
} from "@/components/variant-i";
import { SOUND_SHELF_CHANGED_EVENT } from "@/lib/shelf-events";
import { postFileAnalysis } from "@/lib/dossier/client";
import { dispatchFileAnalysisChanged } from "@/lib/dossier/analysis-events";
import { useLibraryFiles } from "../library/use-library-files";
import { useLibraryOrganization } from "../library/use-library-organization";
import { useLibraryView } from "../library/use-library-view";
import { useSelection } from "../library/use-selection";
import { useBulkActions } from "../library/use-bulk-actions";
import { useSettingsScan } from "../library/use-settings-scan";
import { useTypeface } from "../library/use-typeface";
import { useExtensionUi } from "../library/use-extension-ui";
import { useTransport } from "../library/use-transport";
import { usePalette } from "../library/use-palette";
import { useShelfV2 as useShelf } from "../library/use-shelf-v2";
import {
  V3RenameCollectionDialog,
  V3SaveSearchDialog,
  V3SimilarSoundsDialog,
} from "./components/dialogs";
import { SCAN_SETTLE_SLICES, type RefetchSlice } from "../library/refetch-map";

// Auto Tag and its charting dependency only load once the user opens the
// board, keeping Recharts out of the Library route's initial JavaScript
// (#235).
const V3AutoTagBoard = dynamic(
  () =>
    import("./components/auto-tag/auto-tag").then((mod) => mod.V3AutoTagBoard),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-xl border border-(--vi-edge) bg-white/[0.02] px-5 py-6">
        <p className="font-mono text-[11px] text-zinc-500">
          Loading Auto Tag…
        </p>
      </div>
    ),
  },
);

export default function AppV3() {
  return <AppV3Content />;
}

function AppV3Content() {
  const audioPlayerRef = useRef<AudioPlayerRef>(null);

  const selectionApiRef = useRef<{
    get: () => FileRecord | null;
    sync: (updater: (prev: FileRecord | null) => FileRecord | null) => void;
    clear: () => void;
    removeIds: (removedIds: Set<string>) => void;
    focus: (file: FileRecord) => void;
  }>({
    get: () => null,
    sync: () => {},
    clear: () => {},
    removeIds: () => {},
    focus: () => {},
  });
  const navigateRef = useRef(() => {});
  const scanSettledRef = useRef(() => {});
  const selectedCollectionMirrorRef = useRef<string | null>(null);

  const transport = useTransport();
  const { playIds, enqueue } = transport;

  const v2Catalog = useV2Catalog();  const soundShelfEnabled = useMemo(
    () =>
      v2Catalog.extensions.some(
        (entry) => entry.id === SOUND_SHELF_V2_ID && entry.enabled,
      ),
    [v2Catalog.extensions],
  );

  const view = useLibraryView({
    onNavigate: () => navigateRef.current(),
    shelfAvailable: soundShelfEnabled,
  });
  const {
    currentView,
    selectedCollection,
    selectedTagId,
    tagOrigin,
    selectedDirectory,
    searchQuery,
    setSearchQuery,
    debouncedSearchQuery,
    showLibrary,
    showFavorites,
    showShelf,
    showOrganize,
    showAutoTag,
    autoTagPage,
    setAutoTagPage,
    organizeTab,
    setOrganizeTab,
    handleFilterTagOrigin,
    navigateDirectory,
  } = view;
  useEffect(() => {
    selectedCollectionMirrorRef.current = selectedCollection;
  }, [selectedCollection]);

  const settingsScan = useSettingsScan({
    onScanSettled: () => scanSettledRef.current(),
  });
  const shelf = useShelf();
  const { loadShelfCount: loadSoundShelfCount, setShelfItems } = shelf;

  // The V8 library header's 44/60 row-density switch; comfortable is the
  // prototype's default and the app's previous row height.
  const [density, setDensity] = useState<LibraryDensity>("comfortable");

  // UI typeface, swapped from Settings -> Appearance and persisted per device.
  const { typeface, setTypeface } = useTypeface();

  const org = useLibraryOrganization({
    isCollectionSelected: (id) => selectedCollectionMirrorRef.current === id,
    onSelectedCollectionGone: () => {
      view.clearCollectionSelection();
    },
    onSelectedCollectionRestored: (id) => {
      view.restoreCollectionSelection(id);
    },
  });

  const filesApi = useLibraryFiles({
    libraryRoots: settingsScan.settings.libraryRoots,
    view: currentView,
    search: debouncedSearchQuery,
    collectionId: selectedCollection,
    tagId: selectedTagId,
    tagOrigin,
    directory: selectedDirectory,
    browseFolders: view.browseFolders,
    getTags: () => org.tags,
    getSelectedFile: () => selectionApiRef.current.get(),
    syncSelectedFile: (updater) => selectionApiRef.current.sync(updater),
    onFilesRemoved: (removedIds, mode) => {
      transport.remove(removedIds);
      if (mode === "bulk") {
        selectionApiRef.current.clear();
      } else {
        selectionApiRef.current.removeIds(removedIds);
      }
      const selected = selectionApiRef.current.get();
      if (selected && removedIds.has(selected.id)) {
        selectionApiRef.current.sync(() => null);
        transport.setIsPlayerPlaying(false);
      }
    },
    onShelfItemsLoaded: setShelfItems,
  });
  const {
    files,
    totalFiles,
    filesError,
    orderedFiles,
    sortKey,
    sortDir,
    flipSort,
    directories,
    isLoadingFiles,
    hasMoreFiles,
    favoritesCount,
    loadFiles,
    loadMoreFiles,
    loadDirectories,
    toggleFavorite: handleToggleFavorite,
    toggleFileTag: handleToggleFileTag,
  } = filesApi;

  const selection = useSelection({
    orderedFiles,
    playIds,
    togglePlayback: () => audioPlayerRef.current?.togglePlayback(),
  });
  const {
    selectedFile,
    selectedIds,
    selectedIdsRef,
    handleClearSelection,
    handleSelectFile,
    handleMoveSelection,
  } = selection;
  useEffect(() => {
    selectionApiRef.current = {
      get: selection.getSelectedFile,
      sync: selection.syncSelectedFile,
      clear: selection.handleClearSelection,
      removeIds: (removedIds) => selection.removeFromSelection(removedIds),
      focus: selection.focusFile,
    };
    navigateRef.current = selection.handleClearSelection;
  }, [selection]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const handleLoadMoreFiles = useCallback(
    () => void loadMoreFiles(),
    [loadMoreFiles],
  );
  // Retry is an explicit refresh: it must reach the server even though the
  // query has not changed since the failure.
  const handleRetryFiles = useCallback(() => void loadFiles(true), [loadFiles]);

  const { loadSettingsScan } = settingsScan;
  const { loadOrganization } = org;
  const loadInitialData = useCallback(async () => {
    await Promise.all([loadSettingsScan(), loadOrganization()]);
    // The v2 shelf list degrades to an empty count when the extension is
    // disabled or its permission is not granted, so one call is safe.
    void loadSoundShelfCount();
  }, [loadSettingsScan, loadOrganization, loadSoundShelfCount]);

  const reloadAfterScan = useCallback(() => {
    const loaders: Partial<Record<RefetchSlice, () => Promise<unknown>>> = {
      files: () => loadFiles(true),
      collections: org.loadCollections,
    };
    return Promise.all(
      (SCAN_SETTLE_SLICES as RefetchSlice[]).map((slice) => {
        const load = loaders[slice];
        if (!load) {
          throw new Error(`No loader for refetch slice "${slice}"`);
        }
        return load();
      }),
    );
  }, [loadFiles, org.loadCollections]);
  useEffect(() => {
    scanSettledRef.current = reloadAfterScan;
  }, [reloadAfterScan]);

  const handleOpenCollection = useCallback(
    (collectionId: string) => {
      view.showCollection(collectionId, org.collections, org.loadSmartCount);
    },
    [view, org.collections, org.loadSmartCount],
  );

  const requestSmartCount = org.loadSmartCount;
  const handleRequestSmartCount = useCallback(
    (id: string) => {
      void requestSmartCount(id);
    },
    [requestSmartCount],
  );

  // Similar-list rows open the other file's dossier without starting playback;
  // a match outside the current page is hydrated through the ids endpoint.
  const handleOpenDossierFile = useCallback(
    async (fileId: string) => {
      const visible = orderedFiles.find((file) => file.id === fileId);
      if (visible) {
        selection.focusFile(visible);
        return;
      }
      try {
        const response = await fetch(
          `/api/files?ids=${encodeURIComponent(fileId)}`,
        );
        if (!response.ok) return;
        const data = (await response.json()) as { files?: FileRecord[] };
        const file = data.files?.[0];
        if (file) selection.focusFile(file);
      } catch {
        // The pane keeps the current file; a stale match is not an error state.
      }
    },
    [orderedFiles, selection],
  );

  const handleShowExtensions = useCallback(() => {
    view.showExtensions();
    selection.setSelectedFile(null);
  }, [view, selection]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadInitialData();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loadInitialData]);

  const currentViewRef = useRef(currentView);
  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  useEffect(() => {
    const handleSoundShelfChanged = () => {
      void loadSoundShelfCount();
      if (currentViewRef.current === "shelf") {
        void loadFiles(true);
      }
    };

    window.addEventListener(SOUND_SHELF_CHANGED_EVENT, handleSoundShelfChanged);
    return () => {
      window.removeEventListener(
        SOUND_SHELF_CHANGED_EVENT,
        handleSoundShelfChanged,
      );
    };
  }, [loadSoundShelfCount, loadFiles]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.all([loadFiles(), loadDirectories()]);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loadFiles, loadDirectories]);

  const bulk = useBulkActions({
    getSelectedIds: () => selectedIdsRef.current,
    bulkFavorite: (ids) => filesApi.bulkFavorite(ids),
    bulkTag: (ids, tagId) => filesApi.bulkTag(ids, tagId),
    bulkRemove: (ids, choice) => filesApi.bulkRemove(ids, choice),
    addToShelf: (ids) => shelf.addToShelf(ids),
    enqueue,
    removeFile: (id, filename) => filesApi.removeFile(id, filename),
    reloadShelfCount: () => {
      void loadSoundShelfCount();
    },
  });
  const {
    confirmBulkRemove,
    requestBulkRemove,
    cancelBulkRemove,
    handleBulkSaveAll,
    handleBulkAddToQueue,
    handleBulkAddToShelf,
    handleBulkTag,
    executeBulkRemove,
    handleRemoveFile: handleRemoveFileFromLibrary,
  } = bulk;

  const extUi = useExtensionUi({
    openSettings: settingsScan.openSettings,
    getSelectedFile: () => selectionApiRef.current.get(),
    addToCollection: (collectionId, fileId) =>
      org.addToCollection(collectionId, fileId),
    addToShelf: (ids) => shelf.addToShelf(ids),
    saveSearch: (name) => org.saveSearch(name, debouncedSearchQuery),
    renameCollection: (id, name) => org.renameCollection(id, name),
  });

  const [packV2, setPackV2] = useState<{
    source: MakePackV2Source;
    fileIds: string[];
  } | null>(null);
  const [dropPreviewV2, setDropPreviewV2] = useState<string[] | null>(null);
  const openDropPreviewV2 = useCallback((fileIds: string[]) => {
    setDropPreviewV2(fileIds);
  }, []);
  const dropPreviewFilenames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const id of dropPreviewV2 ?? []) {
      const file = orderedFiles.find((candidate) => candidate.id === id);
      if (file) names[id] = file.filename;
    }
    return names;
  }, [dropPreviewV2, orderedFiles]);
  const [similarV2, setSimilarV2] = useState<null | {
    source: string;
    state: "unavailable" | "empty" | "ready";
    matches: Array<{ fileId: string; filename: string; score: number }>;
  }>(null);
  // Where each v2 command's outcome goes. Palette entries and the row, menu
  // and sidebar contributions share one dispatcher, so a command always opens
  // its dialog, shows its list or status, or runs and reports what it wrote —
  // never a generic "completed" toast over a discarded result. The openers are
  // pulled out first so the palette bridge keeps a stable identity.
  const { openJanitorLibrary, openGatherDialog, setShowSaveSearch } = extUi;
  const { openSettingsTab } = settingsScan;
  const { requestClearShelf } = shelf;
  const v2CommandOpeners: V2CommandOpeners = useMemo(
    () => ({
      openJanitor: openJanitorLibrary,
      openGather: openGatherDialog,
      openDropPreview: openDropPreviewV2,
      openSaveSearch: () => setShowSaveSearch(true),
      showShelf,
      showAutoTag: () => {
        setAutoTagPage("coverage");
        showAutoTag();
      },
      openExtensionSettings: () => openSettingsTab("extensions"),
      requestClearShelf,
    }),
    [
      openJanitorLibrary,
      openGatherDialog,
      setShowSaveSearch,
      openDropPreviewV2,
      showShelf,
      showAutoTag,
      setAutoTagPage,
      openSettingsTab,
      requestClearShelf,
    ],
  );
  // The renderer derives the same available-capability set the server passes
  // to execution preflight; desktop.native follows the desktop bridge (#244).
  const desktopAvailable = useDesktopApp();
  const availableCapabilities = useMemo(
    () =>
      getAvailableCapabilityIds({ hasServerServices: true, desktopAvailable }),
    [desktopAvailable],
  );
  const v2UiState: V2UiState = useMemo(
    () => ({
      enabled: new Set(
        v2Catalog.extensions
          .filter((entry) => entry.enabled)
          .map((entry) => entry.id),
      ),
      capabilities: availableCapabilities,
    }),
    [v2Catalog.extensions, availableCapabilities],
  );

  const v2Palette = useV2PaletteBridge(
    selectedIds,
    v2Catalog.catalog,
    v2UiState,
    v2CommandOpeners,
  );
  const makePackV2Enabled = useMemo(
    () =>
      v2Catalog.extensions.some(
        (entry) => entry.id === MAKE_PACK_V2_ID && entry.enabled,
      ),
    [v2Catalog.extensions],
  );
  const autoTagEnabled = useMemo(
    () =>
      v2Catalog.extensions.some(
        (entry) => entry.id === AUTO_TAG_V2_ID && entry.enabled,
      ),
    [v2Catalog.extensions],
  );
  // One workbench state for the Dossier slots: levels, saved regions and the
  // blind candidate share a single analysis read and region list.
  const dossierWorkbench = useDossierWorkbench(selectedFile, {
    similarEnabled: autoTagEnabled,
  });
  const openPackV2 = useCallback(
    (source: MakePackV2Source, fileIds: string[]) => {
      setPackV2({ source, fileIds });
    },
    [],
  );
  // Tools-grid run dispatch: every card opens its dialog or view per the
  // package README. Drop Rules v2 has no run action (drop zone +
  // settings surface instead).
  const runV2Extension = useCallback(
    (extensionId: string) => {
      if (extensionId === MAKE_PACK_V2_ID) {
        openPackV2("recent", []);
        return;
      }
      if (extensionId === SOUND_SHELF_V2_ID) {
        showShelf();
        return;
      }
      if (extensionId === SMART_COLLECTIONS_V2_ID) {
        extUi.setShowSaveSearch(true);
        return;
      }
      if (extensionId === FOLDER_JANITOR_V2_ID) {
        extUi.openJanitorLibrary();
        return;
      }
      if (extensionId === LIBRARY_GATHERER_V2_ID) {
        extUi.openGatherDialog();
        return;
      }
      if (extensionId === AUTO_TAG_V2_ID) {
        showAutoTag();
      }
    },
    [
      openPackV2,
      showShelf,
      showAutoTag,
      extUi.setShowSaveSearch,
      extUi.openJanitorLibrary,
      extUi.openGatherDialog,
    ],
  );
  const invokeV2RowCommand = useCallback(
    (item: V2ResolvedContribution, fileIds: string[]) => {
      // Find similar reads the returned matches into the comparison dialog,
      // which is page state the route table cannot build on its own.
      if (
        item.extensionId === AUTO_TAG_V2_ID &&
        item.commandId === AUTO_TAG_V2_FIND_SIMILAR
      ) {
        void invokeV2Command({
          extensionId: item.extensionId,
          commandId: item.commandId,
          fileIds,
        }).then((result) => {
          if (!result.ok) {
            toast.error(result.message);
            return;
          }
          const body = result.body as {
            ok?: boolean;
            error?: { message?: string };
            outcome?: { kind?: string; value?: Record<string, unknown> };
          };
          if (body?.ok !== true) {
            toast.error(body?.error?.message ?? `“${item.title}” failed.`);
            return;
          }
          const value =
            body.outcome?.kind === "immediate"
              ? body.outcome.value
              : undefined;
          const matches = Array.isArray(value?.matches)
            ? value.matches.flatMap((entry) => {
                if (typeof entry !== "string") return [];
                try {
                  return [
                    JSON.parse(entry) as {
                      fileId: string;
                      filename: string;
                      score: number;
                    },
                  ];
                } catch {
                  return [];
                }
              })
            : [];
          setSimilarV2({
            source:
              typeof value?.targetFilename === "string"
                ? value.targetFilename
                : "Selected sound",
            state:
              value?.unavailable === true
                ? "unavailable"
                : matches.length
                  ? "ready"
                  : "empty",
            matches,
          });
        });
        return;
      }
      // Everything else opens its dialog, shows its surface, or runs and
      // reports the value it returned (scan reports and review plans stay in
      // the janitor and gather dialogs, which can confirm them).
      void runV2CommandOutcome({
        extensionId: item.extensionId,
        commandId: item.commandId,
        title: item.title,
        fileIds,
        openers: v2CommandOpeners,
      });
    },
    [v2CommandOpeners],
  );
  // Stable row-command handler for the memoized table (#259): selection
  // membership is a Set lookup, and the identity only changes when the
  // selection itself does.
  const handleV2RowCommand = useCallback(
    (item: V2ResolvedContribution, file: { id: string }) => {
      const fileIds =
        selectedIdSet.has(file.id) && selectedIdSet.size > 0
          ? selectedIds
          : [file.id];
      invokeV2RowCommand(item, fileIds);
    },
    [invokeV2RowCommand, selectedIdSet, selectedIds],
  );
  const resolveV2FileItems = useCallback(
    (fileId: string) =>
      resolveV2UiPoint(
        v2Catalog.catalog,
        "context-menu",
        { fileIds: [fileId] },
        v2UiState,
      ),
    [v2Catalog.catalog, v2UiState],
  );
  const bulkV2Items = useMemo(
    () =>
      selectedIds.length > 0
        ? resolveV2UiPoint(
            v2Catalog.catalog,
            "selection-actions",
            { fileIds: selectedIds },
            v2UiState,
          )
        : [],
    [v2Catalog.catalog, selectedIds, v2UiState],
  );

  const palette = usePalette({
    orderedFiles,
    v2ToolCommands: v2Palette.v2ToolCommands,
    runV2Command: v2Palette.runV2Command,
    isPlaying: transport.isPlayerPlaying,
    autoplay: transport.autoplay,
    selectedFile,
    canStepQueue: transport.queueState.queue.length > 1,
    shelfEnabled: v2Catalog.extensions.some(
      (entry) => entry.id === SOUND_SHELF_V2_ID && entry.enabled,
    ),
    autoTagEnabled,
    showLibrary,
    showFavorites,
    showShelf,
    showExtensions: handleShowExtensions,
    showOrganize,
    showAutoTag,
    openSettings: settingsScan.openSettings,
    togglePlayback: () => audioPlayerRef.current?.togglePlayback(),
    stepNext: () =>
      transport.stepTo("next", {
        orderedFiles,
        files,
        focusFile: selection.focusFile,
      }),
    stepPrev: () =>
      transport.stepTo("prev", {
        orderedFiles,
        files,
        focusFile: selection.focusFile,
      }),
    toggleAutoplay: () => transport.setAutoplay(!transport.autoplay),
    toggleFavoriteCurrent: () => {
      const current = selectionApiRef.current.get();
      if (current) {
        void handleToggleFavorite(current.id);
      }
    },
    addCurrentToShelf: () => {
      void extUi.handleAddCurrentToShelf();
    },
    analyzeCurrentFile: () => {
      const current = selectionApiRef.current.get();
      if (!current) return;
      void postFileAnalysis(current.id, { force: true })
        .then((state) => {
          if (state.status === "failed") {
            toast.error(state.error);
          } else {
            dispatchFileAnalysisChanged(current.id);
            if (state.status === "ready") {
              toast.success("Levels measured.");
            } else {
              toast.message("Measuring levels…");
            }
          }
        })
        .catch((error: unknown) => {
          toast.error(error instanceof Error ? error.message : "Analysis failed");
        });
    },
    playSound: (fileId) => {
      const match = orderedFiles.find((file) => file.id === fileId);
      if (match) {
        transport.playFile(orderedFiles, match);
        selection.focusFile(match);
      }
    },
    filterOriginAll: () => handleFilterTagOrigin(null),
    filterOriginManual: () => handleFilterTagOrigin("manual"),
    filterOriginRules: () => handleFilterTagOrigin("deterministic"),
    filterOriginAi: () => handleFilterTagOrigin("semantic_ai"),
    moveNext: () => handleMoveSelection(1),
    movePrev: () => handleMoveSelection(-1),
  });
  const {
    paletteOpen,
    paletteQuery,
    paletteEntries,
    activePaletteIndex,
    paletteInputRef,
    searchInputRef,
    shortcutBindings,
    closePalette,
    handlePaletteQueryChange,
    handlePaletteSelect,
    handleRebindShortcut,
    handleResetShortcuts,
    setPaletteIndex,
  } = palette;

  const selectedCollectionName = useMemo(
    () =>
      currentView === "collection"
        ? (org.collections.find((c) => c.id === selectedCollection)?.name ??
          null)
        : null,
    [currentView, org.collections, selectedCollection],
  );

  const showExtensionsView = currentView === "extensions";
  const showOrganizeView = currentView === "organize";
  const showAutoTagView = currentView === "auto-tag";

  const railView = view.railView;

  // V8 pieces 7 and 8: the column replaces the icon rail behind a build flag.
  // Extensions come from today's `sidebar` contributions through the shared
  // availability evaluator, so a row appears only while its extension is
  // enabled and every declared permission is approved.
  const v8Sidebar = isV8SidebarEnabled();
  const sidebarExtensions = useMemo(
    () => resolveSidebarExtensions(v2Catalog.catalog, v2UiState),
    [v2Catalog.catalog, v2UiState],
  );
  // Sound Shelf's item count is already loaded for the rail badge; every
  // other extension has no cheap count, so its badge is the running pip only.
  const sidebarExtensionCounts = useMemo(
    () => ({ [SOUND_SHELF_V2_ID]: shelf.soundShelfItemCount }),
    [shelf.soundShelfItemCount],
  );
  const invokeSidebarContribution = useCallback(
    (item: V2ResolvedContribution) => invokeV2RowCommand(item, []),
    [invokeV2RowCommand],
  );
  const sidebarProps = {
    currentView,
    organizeTab,
    selectedCollection,
    libraryCount: settingsScan.settings.stats.activeFiles,
    favoritesCount,
    tagsCount: org.tags.length,
    collections: org.collections,
    hasLibrary: settingsScan.settings.libraryRoots.length > 0,
    scanRunning: settingsScan.scanStatus.running,
    scanPhase: settingsScan.scanStatus.phase,
    extensions: sidebarExtensions,
    extensionCounts: sidebarExtensionCounts,
    onSelectAll: showLibrary,
    onSelectFavorites: showFavorites,
    // The sidebar's Tags row and Collections manage button open Organize on
    // their own list, as the prototype's `openOrganize(tab)` does.
    onSelectOrganize: () => showOrganize("tags"),
    onSelectCollection: handleOpenCollection,
    onManageCollections: () => showOrganize("collections"),
    onInvokeContribution: invokeSidebarContribution,
    onManageExtensions: () => settingsScan.openSettingsTab("extensions"),
    onOpenSettings: settingsScan.openSettings,
  };

  // The prototype titles the column with the folder it is in while browsing
  // (`tableTitle = folders.crumbs.at(-1).label`), and with the scope name when
  // a search flattens the list. The library root's crumb is "Library".
  const browsingFolder =
    (currentView === "all" || currentView === "directory") &&
    view.browseFolders &&
    !searchQuery.trim();
  const browseCrumbLabel = selectedDirectory?.label ?? "Library";

  const viewHeading =
    currentView === "favorites"
      ? "Favorites"
      : currentView === "extensions"
        ? "Tools"
        : currentView === "shelf"
          ? "Shelf"
          : currentView === "organize"
            ? "Organize"
            : currentView === "auto-tag"
              ? "Auto tag"
              : currentView === "collection"
                ? (selectedCollectionName ?? "Library")
                : browsingFolder
                  ? browseCrumbLabel
                  : "All files";

  const {
    smartCollectionsEnabled,
    viewingSmartCollection,
    activeSmartCollectionId,
  } = useMemo(() => {
    const smart =
      v2Catalog.extensions.find((e) => e.id === "smart-collections-v2")
        ?.enabled ?? false;
    const activeSmart = selectedCollection
      ? (org.collections.find(
          (c) => c.id === selectedCollection && c.isSmart,
        ) ?? null)
      : null;
    return {
      smartCollectionsEnabled: smart,
      viewingSmartCollection: activeSmart !== null,
      activeSmartCollectionId: activeSmart?.id ?? null,
    };
  }, [v2Catalog.extensions, selectedCollection, org.collections]);

  const showShelfView = currentView === "shelf";
  const hideHeaderActions =
    showExtensionsView || showShelfView || showOrganizeView || showAutoTagView;

  // Library-style views swap the old page header for the V8 prototype's
  // single library header bar; Tools, Organize, Auto tag and Shelf keep their
  // own page headings (Shelf also keeps its pack/clear actions).
  const showLibraryView = !hideHeaderActions;

  const libraryHeader: LibraryHeaderConfig = {
    title: viewHeading,
    // The scope's real population from `/api/files`, not the loaded page. A
    // failed first load has no total and no rows to count, so the line is
    // absent rather than "0 files" over an empty-looking library.
    count: totalFiles ?? (filesError ? null : files.length),
    query: searchQuery,
    onSearchCommit: setSearchQuery,
    density,
    onDensity: setDensity,
    searchInputRef,
    actions:
      smartCollectionsEnabled && searchQuery.trim() ? (
        <>
          {viewingSmartCollection && activeSmartCollectionId ? (
            <button
              type="button"
              className="v8lh-action"
              onClick={() => {
                void org.updateCollectionFilter(
                  activeSmartCollectionId,
                  JSON.stringify({ q: searchQuery.trim() }),
                );
              }}
            >
              Update search
            </button>
          ) : null}
          <button
            type="button"
            className="v8lh-action"
            onClick={() => extUi.setShowSaveSearch(true)}
          >
            Save search
          </button>
        </>
      ) : null,
  };

  const nextTitle = transport.nextTitleFor(files, selectedFile?.id);

  return (
    <VariantIProvider className="relative flex h-full flex-col overflow-hidden bg-canvas font-sans">
      <div className="relative flex min-h-0 flex-1">
        {v8Sidebar ? (
          <V3WorkspaceSidebar className="v8sb-desktop" resizable {...sidebarProps} />
        ) : (
          <V3IconRail
            className="hidden md:flex"
            activeView={railView}
            favoritesCount={favoritesCount}
            shelfCount={shelf.soundShelfItemCount}
            onSelectLibrary={showLibrary}
            onSelectFavorites={showFavorites}
            onSelectShelf={showShelf}
            showShelf={soundShelfEnabled}
            onSelectExtensions={handleShowExtensions}
            onSelectOrganize={() => showOrganize("tags")}
            showAutoTag={autoTagEnabled}
            onSelectAutoTag={showAutoTag}
            onOpenSettings={settingsScan.openSettings}
            settingsActive={settingsScan.showSettings}
          />
        )}

        <Dialog
          open={view.showMobileSidebar}
          onClose={() => view.closeMobileSidebar()}
          labelledBy="app-v3-mobile-nav-title"
          maxWidth="w-auto"
        >
          <div className="w-full max-w-[200px]">
            <DialogTitle id="app-v3-mobile-nav-title">
              <span className="sr-only">Navigation Menu</span>
            </DialogTitle>
            {v8Sidebar ? (
              <V3WorkspaceSidebar
                className="v8sb-dialog"
                {...sidebarProps}
                onNavigate={view.closeMobileSidebar}
              />
            ) : (
              <V3IconRail
                activeView={railView}
                favoritesCount={favoritesCount}
                shelfCount={shelf.soundShelfItemCount}
                onSelectLibrary={() => {
                  showLibrary();
                  view.closeMobileSidebar();
                }}
                onSelectFavorites={() => {
                  showFavorites();
                  view.closeMobileSidebar();
                }}
                onSelectShelf={() => {
                  showShelf();
                  view.closeMobileSidebar();
                }}
                showShelf={soundShelfEnabled}
                onSelectExtensions={() => {
                  handleShowExtensions();
                  view.closeMobileSidebar();
                }}
                onSelectOrganize={() => {
                  showOrganize("tags");
                  view.closeMobileSidebar();
                }}
                showAutoTag={autoTagEnabled}
                onSelectAutoTag={() => {
                  showAutoTag();
                  view.closeMobileSidebar();
                }}
                onOpenSettings={() => {
                  settingsScan.openSettings();
                  view.closeMobileSidebar();
                }}
                settingsActive={settingsScan.showSettings}
              />
            )}
          </div>
        </Dialog>

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-transparent">
          <V3DesktopTitleBar />

          {settingsScan.showOnboarding ? (
            <V3FirstRun
              scanStatus={settingsScan.scanStatus}
              onSaveRoot={settingsScan.saveLibraryRoot}
              onStartScan={settingsScan.startLibraryScan}
              onComplete={settingsScan.handleCompleteOnboarding}
              onDone={() => {
                settingsScan.setShowOnboarding(false);
                void reloadAfterScan();
              }}
            />
          ) : (
            <>
          <header className="shrink-0 px-4 pt-4 md:hidden">
            <div className="flex items-center gap-3">
              <Button
                tone="secondary"
                size="icon"
                className="size-10 shrink-0 rounded-xl md:hidden"
                onClick={view.openMobileSidebar}
                aria-label="Open navigation menu"
              >
                <PanelLeft className="size-4" />
              </Button>
            </div>
          </header>

          {/* The prototype's main pane starts with the pane's own head:
              library scopes open on the header bar (inside the file table),
              Organize on its tab head, Auto Tag on its tabs, and Tools and
              Shelf carry no page heading at all. Shelf keeps its pack/clear
              actions, moved into the header bar's tools slot. */}
          {showShelfView ? (
            <header className="v8lh">
              <div className="v8lh-title">
                <h2>Shelf</h2>
                <span className="v8lh-count font-mono">
                  {totalFiles ?? files.length}{" "}
                  {(totalFiles ?? files.length) === 1 ? "file" : "files"}
                </span>
              </div>
              <div className="v8lh-tools">
                {makePackV2Enabled && files.length > 0 ? (
                  <button
                    type="button"
                    className="v8lh-action inline-flex items-center gap-2"
                    onClick={() => openPackV2("shelf", [])}
                  >
                    <PackagePlus className="size-4" aria-hidden />
                    Pack Shelf
                  </button>
                ) : null}
                {files.length > 0 ? (
                  shelf.confirmClearShelf ? (
                    <>
                      <button
                        type="button"
                        className="v8lh-action inline-flex items-center gap-2 text-accent-text"
                        onClick={() => {
                          shelf.cancelClearShelf();
                          void shelf.clearShelf();
                        }}
                      >
                        Sure?
                      </button>
                      <button
                        type="button"
                        className="v8lh-action grid place-items-center"
                        onClick={() => shelf.cancelClearShelf()}
                        aria-label="Cancel clear shelf"
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="v8lh-action inline-flex items-center gap-2"
                      onClick={() => shelf.requestClearShelf()}
                    >
                      <X className="size-4" aria-hidden />
                      Clear
                    </button>
                  )
                ) : null}
              </div>
            </header>
          ) : null}

          {showExtensionsView ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <V3ExtensionGrid>
                <V3ToolsCards
                  onRunExtension={runV2Extension}
                  onEnabledToggle={() => v2Catalog.refresh()}
                />
              </V3ExtensionGrid>
            </div>
          ) : showOrganizeView ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <V3OrganizeView
                tab={organizeTab}
                onTabChange={setOrganizeTab}
                collections={org.collections}
                tags={org.tags}
                smartCounts={org.smartCounts}
                onOpenCollection={handleOpenCollection}
                onRequestSmartCount={handleRequestSmartCount}
                onCreateCollection={org.createCollection}
                onRenameCollection={org.renameCollection}
                onUpdateCollectionFilter={(id, filter) =>
                  void org.updateCollectionFilter(id, filter)
                }
                onConvertToRegularCollection={org.convertToRegularCollection}
                onDeleteCollection={org.deleteCollection}
                onUpdateCollectionColor={org.updateCollectionColor}
                onCreateTag={org.createTag}
                onRenameTag={org.renameTag}
                onMergeTag={(id, intoId) => void org.mergeTags(id, intoId)}
                onDeleteTag={org.deleteTag}
                onUpdateTagColor={org.updateTagColor}
              />
            </div>
          ) : showAutoTagView ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
              <V3AutoTagBoard
                enabled={autoTagEnabled}
                page={autoTagPage}
                onPageChange={setAutoTagPage}
                onOpenExtensionControls={view.showExtensions}
              />
            </div>
          ) : (
            <>
              <div className="v8t-split">
                <V3LibraryDropZone
                  catalog={v2Catalog.catalog}
                  uiState={v2UiState}
                >
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <V3FileTable
                      header={showLibraryView ? libraryHeader : undefined}
                      files={orderedFiles}
                      directories={directories}
                      currentDirectory={selectedDirectory}
                      currentCollectionName={selectedCollectionName}
                      browse={
                        currentView === "all" || currentView === "directory"
                          ? {
                              on: view.browseFolders,
                              onToggle: view.toggleBrowseFolders,
                            }
                          : undefined
                      }
                      onNavigate={navigateDirectory}
                      onNavigateLibrary={showLibrary}
                      selectedFileId={selectedFile?.id ?? null}
                      selectedIds={selectedIds}
                      isSelectedFilePlaying={transport.isPlayerPlaying}
                      onSelect={handleSelectFile}
                      onToggleFavorite={handleToggleFavorite}
                      searchQuery={debouncedSearchQuery}
                      isLoading={isLoadingFiles}
                      error={filesError}
                      onRetry={handleRetryFiles}
                      hasMore={hasMoreFiles}
                      onLoadMore={handleLoadMoreFiles}
                      onClearSearch={() => setSearchQuery("")}
                      soundShelfEnabled={soundShelfEnabled}
                      shelfFileIds={shelf.soundShelfFileIds}
                      resolveV2FileItems={resolveV2FileItems}
                      onV2Command={handleV2RowCommand}
                      onRemoveFile={handleRemoveFileFromLibrary}
                      onScanFolder={extUi.handleScanFolder}
                      allTags={org.tags}
                      onToggleFileTag={handleToggleFileTag}
                      sortKey={sortKey}
                      sortDir={sortDir}
                      onFlipSort={flipSort}
                    />
                  </div>
                </V3LibraryDropZone>
                {selectedFile ? (
                  <div className="v8t-split-dossier hidden min-h-0 lg:flex">
                    <V3DossierPane
                      key={selectedFile.id}
                      file={selectedFile}
                      allTags={org.tags}
                      isPlaying={transport.isPlayerPlaying}
                      onTogglePlayback={() =>
                        audioPlayerRef.current?.togglePlayback()
                      }
                      onClose={() => selection.setSelectedFile(null)}
                      onToggleTag={handleToggleFileTag}
                      onOpenFile={handleOpenDossierFile}
                      similarEnabled={autoTagEnabled}
                      workbench={dossierWorkbench}
                      slots={{
                        levels: (
                          <V3DossierLevels workbench={dossierWorkbench} />
                        ),
                        regions: (
                          <V3DossierRegions workbench={dossierWorkbench} />
                        ),
                        compare: dossierWorkbench.candidate ? (
                          <V3DossierBlind
                            fileId={selectedFile.id}
                            filename={selectedFile.filename}
                            analysis={dossierWorkbench.analysis}
                            candidate={dossierWorkbench.candidate}
                            workbench={dossierWorkbench}
                            onAudition={(fileId) => {
                              if (fileId === selectedFile.id) {
                                audioPlayerRef.current?.togglePlayback();
                                return;
                              }
                              void handleOpenDossierFile(fileId);
                            }}
                          />
                        ) : null,
                      }}
                    />
                  </div>
                ) : null}
                {v8Sidebar ? null : (
                  <V3ExtensionSidebarPanels
                    catalog={v2Catalog.catalog}
                    uiState={v2UiState}
                    onInvoke={(item) => invokeV2RowCommand(item, [])}
                  />
                )}
              </div>
            </>
          )}
            </>
          )}
          {/* The stage lives inside the workspace column, the way the
              prototype's `.v6t-stage` sits inside `.fy-shell`, so it centres on
              the column at any sidebar width without knowing it. Both pills
              share the slot; the bulk pill replaces the card. First run hides
              the stage entirely, as the prototype's `firstRun` does. */}
          {!settingsScan.showOnboarding && selectedIds.length > 1 ? (
            <V3SelectionBulkBar
              count={selectedIds.length}
              tags={org.tags}
              soundShelfEnabled={soundShelfEnabled}
              removeDefault={settingsScan.removeDefault}
              asking={confirmBulkRemove}
              onSaveAll={() => void handleBulkSaveAll()}
              onAddToQueue={handleBulkAddToQueue}
              onAddToShelf={() => void handleBulkAddToShelf()}
              onTag={(tagId) => void handleBulkTag(tagId)}
              onAskRemove={requestBulkRemove}
              onConfirmRemove={() => void executeBulkRemove(settingsScan.removeDefault)}
              onCancelRemove={cancelBulkRemove}
              onClear={handleClearSelection}
            >
              {bulkV2Items.length > 0 ? (
                <V3SelectionActions
                  items={bulkV2Items}
                  selectionCount={selectedIds.length}
                  onInvoke={(item) => invokeV2RowCommand(item, selectedIds)}
                />
              ) : null}
              {makePackV2Enabled ? (
                <BulkIcon
                  icon={<PackagePlus aria-hidden />}
                  label="Make a pack"
                  onClick={() => openPackV2("selection", selectedIds)}
                />
              ) : null}
            </V3SelectionBulkBar>
          ) : null}

          {settingsScan.showOnboarding ? null : (
          <div className={selectedIds.length > 1 ? "hidden" : undefined}>
            {/* The player slot. The bulk pill replaces the card inside this stage. */}
            <div className="v8p-stage">
              <V3AudioPlayer
                ref={audioPlayerRef}
                selectedFile={selectedFile}
                onClose={() =>
                  transport.closePlayer({
                    clearSelectedFile: () => selection.setSelectedFile(null),
                    setPlaying: transport.setIsPlayerPlaying,
                  })
                }
                onPlaybackChange={transport.setIsPlayerPlaying}
                onEnded={() =>
                  transport.trackEnded({
                    orderedFiles,
                    files,
                    focusFile: selection.focusFile,
                  })
                }
                onNext={() =>
                  transport.stepTo("next", {
                    orderedFiles,
                    files,
                    focusFile: selection.focusFile,
                  })
                }
                onPrev={() =>
                  transport.stepTo("prev", {
                    orderedFiles,
                    files,
                    focusFile: selection.focusFile,
                  })
                }
                autoplay={transport.autoplay}
                onToggleAutoplay={transport.setAutoplay}
                nextTitle={nextTitle}
                onToggleFavorite={handleToggleFavorite}
                collections={org.collections}
                onAddToCollection={extUi.handleAddToCollection}
                onCreateCollection={settingsScan.openSettings}
                tags={org.tags}
                onToggleTag={handleToggleFileTag}
              />
            </div>
          </div>
          )}

          {/* The toast host shares the stage's axis: mounted in the column, it
              spans the column, so one line sits over the pill it belongs to. */}
          <VariantIToaster />
        </main>
      </div>

      <V3CommandPalette
        open={paletteOpen}
        query={paletteQuery}
        entries={paletteEntries}
        activeIndex={activePaletteIndex}
        inputRef={paletteInputRef}
        onQueryChange={handlePaletteQueryChange}
        onHoverEntry={setPaletteIndex}
        onSelectEntry={handlePaletteSelect}
        onClose={closePalette}
      />

      <V3SettingsDialog
        open={settingsScan.showSettings}
        onOpenChange={settingsScan.setShowSettings}
        initialTab={settingsScan.settingsTab}
        settings={settingsScan.settings}
        onSaveRoot={settingsScan.handleSaveRoot}
        onRemoveRoot={settingsScan.handleRemoveRoot}
        scanStatus={settingsScan.scanStatus}
        onStartScan={settingsScan.handleStartScan}
        collections={org.collections}
        tags={org.tags}
        onCreateCollection={org.createCollection}
        onDeleteCollection={org.deleteCollection}
        onRenameCollection={(id, name) => extUi.openRenameCollection(id, name)}
        onConvertToRegularCollection={org.convertToRegularCollection}
        onCreateTag={org.createTag}
        onDeleteTag={org.deleteTag}
        v2Settings={
          <V3ExtensionsSection onEnabledToggle={() => v2Catalog.refresh()} />
        }
        zoom={settingsScan.zoom}
        onUpdateZoom={settingsScan.handleUpdateZoom}
        typeface={typeface}
        onTypefaceChange={setTypeface}
        shortcutBindings={shortcutBindings}
        onRebindShortcut={handleRebindShortcut}
        onResetShortcuts={handleResetShortcuts}
        removeDefault={settingsScan.removeDefault}
        onRemoveDefaultChange={settingsScan.handleRemoveDefaultChange}
      />

      <V3FolderJanitorDialog
        open={extUi.folderJanitorOpen}
        onOpenChange={extUi.setFolderJanitorOpen}
        initialTarget={extUi.folderJanitorTarget}
        initialFolderPath={
          extUi.folderJanitorTarget === "folder"
            ? extUi.folderJanitorFolderPath
            : undefined
        }
      />

      <V3LibraryGathererDialog
        open={extUi.gatherOpen}
        onOpenChange={extUi.handleCloseGather}
      />

      <V3MakePackV2Dialog
        open={packV2 !== null}
        onOpenChange={(open) => {
          if (!open) setPackV2(null);
        }}
        initialSource={packV2?.source ?? "selection"}
        initialFileIds={packV2?.fileIds ?? []}
      />

      <V3DropRulesV2PreviewDialog
        open={dropPreviewV2 !== null}
        onOpenChange={(open) => {
          if (!open) setDropPreviewV2(null);
        }}
        fileIds={dropPreviewV2 ?? []}
        filenames={dropPreviewFilenames}
      />

      <V3SimilarSoundsDialog
        open={similarV2 !== null}
        onOpenChange={(open) => {
          if (!open) setSimilarV2(null);
        }}
        state={similarV2}
      />

      <V3SaveSearchDialog
        open={extUi.showSaveSearch}
        onOpenChange={extUi.setShowSaveSearch}
        onSave={(name) => {
          void extUi.submitSaveSearch(name);
        }}
      />

      <V3RenameCollectionDialog
        target={extUi.renamingCollection}
        onOpenChange={(open) => {
          if (!open) extUi.setRenamingCollection(null);
        }}
        onRename={(name) => {
          void extUi.submitRenameCollection(name);
        }}
      />
    </VariantIProvider>
  );
}
