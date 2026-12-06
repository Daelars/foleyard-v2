"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { FileTableDirectory } from "@/components/FileTable/types";
import type { RailView } from "@/components/IconRail";
import type { TagOrigin } from "@yard-core";
import type { LibraryView } from "./file-query";
import type { CollectionRecord } from "./types";

export type { LibraryView };
export type AutoTagPage = "coverage" | "origins";
/** Organize's two lists; the sidebar's Tags row and Collections head name one. */
export type OrganizeTab = "tags" | "collections";

export interface LibraryViewState {
  currentView: LibraryView;
  selectedCollection: string | null;
  selectedTagId: string | null;
  tagOrigin: TagOrigin | null;
  selectedDirectory: FileTableDirectory | null;
  /**
   * The All files view's folder toggle: off lists every indexed file flat,
   * on shows the folder rows and breadcrumb at the library root.
   */
  browseFolders: boolean;
  searchQuery: string;
  autoTagPage: AutoTagPage;
  /** Which Organize list opens; the pane owns the switch after mount. */
  organizeTab: OrganizeTab;
}

export const initialLibraryViewState: LibraryViewState = {
  currentView: "all",
  selectedCollection: null,
  selectedTagId: null,
  tagOrigin: null,
  selectedDirectory: null,
  browseFolders: false,
  searchQuery: "",
  autoTagPage: "coverage",
  organizeTab: "tags",
};

function clearedSelection(state: LibraryViewState): LibraryViewState {
  return {
    ...state,
    selectedCollection: null,
    selectedDirectory: null,
    selectedTagId: null,
    tagOrigin: null,
    searchQuery: "",
  };
}

export function applyShowLibrary(state: LibraryViewState): LibraryViewState {
  return { ...clearedSelection(state), currentView: "all" };
}

/** Switch the visible view without touching filters or selection. */
export function applyEnterView(
  state: LibraryViewState,
  view: LibraryView,
): LibraryViewState {
  return { ...state, currentView: view };
}

export function applyShowFavorites(state: LibraryViewState): LibraryViewState {
  return { ...clearedSelection(state), currentView: "favorites" };
}

export function applyShowExtensions(state: LibraryViewState): LibraryViewState {
  return { ...clearedSelection(state), currentView: "extensions" };
}

export function applyShowShelf(state: LibraryViewState): LibraryViewState {
  return { ...clearedSelection(state), currentView: "shelf" };
}

export function applyShowOrganize(
  state: LibraryViewState,
  tab: OrganizeTab = "tags",
): LibraryViewState {
  return {
    ...clearedSelection(state),
    currentView: "organize",
    organizeTab: tab,
  };
}

export function applyShowAutoTag(state: LibraryViewState): LibraryViewState {
  return { ...clearedSelection(state), currentView: "auto-tag" };
}

export function applyFilterTag(
  state: LibraryViewState,
  id: string | null,
): LibraryViewState {
  return { ...state, selectedTagId: id };
}

export function applyFilterTagOrigin(
  state: LibraryViewState,
  origin: TagOrigin | null,
): LibraryViewState {
  return { ...state, tagOrigin: origin };
}

export function applyNavigateDirectory(
  state: LibraryViewState,
  directory: FileTableDirectory | null,
): LibraryViewState {
  return {
    ...clearedSelection(state),
    currentView: directory ? "directory" : "all",
    selectedDirectory: directory,
  };
}

/**
 * Flip the All files folder mode. Turning it off leaves any open folder and
 * returns to the flat list; turning it on keeps the current folder.
 */
export function applyToggleBrowseFolders(
  state: LibraryViewState,
): LibraryViewState {
  const browseFolders = !state.browseFolders;
  return {
    ...state,
    browseFolders,
    selectedDirectory: browseFolders ? state.selectedDirectory : null,
    currentView:
      !browseFolders && state.currentView === "directory"
        ? "all"
        : state.currentView,
  };
}

/**
 * Smart collections with a `{ q }` filter open the library view filtered by
 * that query instead of the collection view. Returns the query when that
 * branch applies, null for a regular collection view.
 */
export function resolveSmartCollectionQuery(
  collection: CollectionRecord | undefined,
): string | null {
  if (!collection?.isSmart || !collection.filter) {
    return null;
  }
  try {
    const filter = JSON.parse(collection.filter) as { q?: string };
    return filter.q ?? "";
  } catch {
    return null;
  }
}

export function applyShowCollection(
  state: LibraryViewState,
  collection: CollectionRecord | undefined,
  collectionId: string,
): LibraryViewState {
  const smartQuery = resolveSmartCollectionQuery(collection);
  if (smartQuery !== null) {
    return {
      ...state,
      currentView: "all",
      selectedCollection: collectionId,
      selectedDirectory: null,
      searchQuery: smartQuery,
    };
  }
  return {
    ...clearedSelection(state),
    currentView: "collection",
    selectedCollection: collectionId,
  };
}

export function deriveRailView(view: LibraryView): RailView | null {
  if (view === "all" || view === "collection" || view === "directory") {
    return "library";
  }
  if (view === "favorites") {
    return "favorites";
  }
  if (view === "shelf") {
    return "shelf";
  }
  if (view === "extensions") {
    return "extensions";
  }
  if (view === "organize") {
    return "organize";
  }
  if (view === "auto-tag") {
    return "auto-tag";
  }
  return null;
}

export interface LibraryViewCallbacks {
  /** Called on every navigation so the route clears multi-select. */
  onNavigate?: () => void;
  /**
   * Sound Shelf is extension-owned. When false, a shelf view that is somehow
   * current (extension disabled while open) falls back to the Library instead
   * of running its load path against a disabled extension.
   */
  shelfAvailable?: boolean;
}

/**
 * Library view routing: current view, selected collection/tag/directory, and
 * the debounced search text. Server reads stay in `useLibraryFiles`;
 * selection stays in `use-selection`. Navigation helpers notify through the
 * explicit `onNavigate` callback and never write another hook's state
 * directly. Collection data stays an explicit call-time argument so this hook
 * can be created before the organization slice.
 */
export function useLibraryView(callbacks: LibraryViewCallbacks = {}) {
  const [viewState, setViewState] = useState<LibraryViewState>(
    initialLibraryViewState,
  );
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);

  const shelfAvailable = callbacks.shelfAvailable ?? true;

  const {
    currentView: storedView,
    selectedCollection,
    selectedTagId,
    tagOrigin,
    selectedDirectory,
  } = viewState;
  // Shelf is extension-owned: while it is unavailable the stored shelf view
  // reads as the Library, so nothing loads it, without an effect or extra
  // state. Re-enabling the extension restores whatever the stored view was.
  const currentView =
    !shelfAvailable && storedView === "shelf" ? "all" : storedView;
  const searchQuery = viewState.searchQuery;
  const autoTagPage = viewState.autoTagPage;
  const setSearchQuery = useCallback((query: string) => {
    setViewState((prev) => ({ ...prev, searchQuery: query }));
  }, []);

  // The search field owns keystroke debouncing (#259): only the settled
  // value reaches this store, so the files query consumes it directly.
  const debouncedSearchQuery = searchQuery;

  const callbacksRef = useRef(callbacks);
  useEffect(() => {
    callbacksRef.current = callbacks;
  });
  const notifyNavigated = useCallback(() => {
    callbacksRef.current.onNavigate?.();
  }, []);

  const showLibrary = useCallback(() => {
    setViewState((prev) => applyShowLibrary(prev));
    notifyNavigated();
  }, [notifyNavigated]);

  const showFavorites = useCallback(() => {
    setViewState((prev) => applyShowFavorites(prev));
    notifyNavigated();
  }, [notifyNavigated]);

  const showExtensions = useCallback(() => {
    setViewState((prev) => applyShowExtensions(prev));
    notifyNavigated();
  }, [notifyNavigated]);

  const showShelf = useCallback(() => {
    if (!shelfAvailable) return;
    setViewState((prev) => applyShowShelf(prev));
    notifyNavigated();
  }, [notifyNavigated, shelfAvailable]);

  const showOrganize = useCallback((tab: OrganizeTab = "tags") => {
    setViewState((prev) => applyShowOrganize(prev, tab));
    notifyNavigated();
  }, [notifyNavigated]);

  const showAutoTag = useCallback(() => {
    setViewState((prev) => applyShowAutoTag(prev));
    notifyNavigated();
  }, [notifyNavigated]);

  const setAutoTagPage = useCallback((page: AutoTagPage) => {
    setViewState((prev) => ({ ...prev, autoTagPage: page }));
  }, []);

  /** The Organize pane's own tab switch feeds back into the stored list. */
  const setOrganizeTab = useCallback((tab: OrganizeTab) => {
    setViewState((prev) => ({ ...prev, organizeTab: tab }));
  }, []);

  const handleFilterTag = useCallback((id: string | null) => {
    setViewState((prev) => applyFilterTag(prev, id));
  }, []);

  const handleFilterTagOrigin = useCallback((origin: TagOrigin | null) => {
    setViewState((prev) => applyFilterTagOrigin(prev, origin));
  }, []);

  const showCollection = useCallback(
    (
      collectionId: string,
      collections: CollectionRecord[],
      loadSmartCount: (id: string) => Promise<number | null>,
    ) => {
      const collection = collections.find((c) => c.id === collectionId);
      if (collection?.isSmart) {
        void loadSmartCount(collectionId);
      }
      setViewState((prev) => applyShowCollection(prev, collection, collectionId));
      notifyNavigated();
    },
    [notifyNavigated],
  );

  const navigateDirectory = useCallback(
    (directory: FileTableDirectory | null) => {
      setViewState((prev) => applyNavigateDirectory(prev, directory));
      notifyNavigated();
    },
    [notifyNavigated],
  );

  const toggleBrowseFolders = useCallback(() => {
    setViewState((prev) => applyToggleBrowseFolders(prev));
    notifyNavigated();
  }, [notifyNavigated]);

  /** Organization slice calls back when the selected collection is gone. */
  const clearCollectionSelection = useCallback(() => {
    setViewState((prev) => ({ ...prev, selectedCollection: null, currentView: "all" }));
  }, []);

  /** Organization slice calls back when a delete rolls back. */
  const restoreCollectionSelection = useCallback((id: string) => {
    setViewState((prev) => ({ ...prev, selectedCollection: id, currentView: "collection" }));
  }, []);

  /** Switch the visible view, keeping filters and selection untouched. */
  const enterView = useCallback((view: LibraryView) => {
    setViewState((prev) => applyEnterView(prev, view));
  }, []);

  const openMobileSidebar = useCallback(() => setShowMobileSidebar(true), []);
  const closeMobileSidebar = useCallback(() => setShowMobileSidebar(false), []);

  return {
    currentView,
    selectedCollection,
    selectedTagId,
    tagOrigin,
    selectedDirectory,
    browseFolders: viewState.browseFolders,
    searchQuery,
    setSearchQuery,
    debouncedSearchQuery,
    showLibrary,
    showFavorites,
    showExtensions,
    showShelf,
    showOrganize,
    showAutoTag,
    autoTagPage,
    setAutoTagPage,
    organizeTab: viewState.organizeTab,
    setOrganizeTab,
    handleFilterTag,
    handleFilterTagOrigin,
    showCollection,
    navigateDirectory,
    toggleBrowseFolders,
    clearCollectionSelection,
    restoreCollectionSelection,
    enterView,
    showMobileSidebar,
    openMobileSidebar,
    closeMobileSidebar,
    railView: deriveRailView(currentView),
  };
}
