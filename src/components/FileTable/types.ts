import type { FileSortKey, TagOrigin, V2ResolvedContribution } from "@yard-core";

export interface FileTableFileRecord {
  id: string;
  filename: string;
  path: string;
  directory: string | null;
  format: string | null;
  duration: number | null;
  fileSize: number | null;
  mtimeMs?: number | null;
  isFavorite: boolean;
  /** Set when the last scan no longer found the file on disk (soft removal). */
  removedAt?: string | null;
  tags: { id: string; name: string; origin?: TagOrigin; confidence?: number | null }[];
}

export interface FileTableDirectory {
  key: string;
  label: string;
  libraryRoot: string;
  directory: string | null;
  absolutePath: string;
  isRoot: boolean;
  showRoot: boolean;
}

export interface FileTableFileTag {
  id: string;
  name: string;
  color?: string;
}

export interface SelectModifiers {
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

export type FileTableSortKey = FileSortKey;

export interface FileTableProps {
  files: FileTableFileRecord[];
  directories: FileTableDirectory[];
  currentDirectory: FileTableDirectory | null;
  currentCollectionName?: string | null;
  /**
   * All files only: the folder toggle. On shows the breadcrumb and folder
   * rows; off lists every file flat. Absent outside the All files view.
   */
  browse?: { on: boolean; onToggle: () => void };
  onNavigate: (dir: FileTableDirectory | null) => void;
  onNavigateLibrary?: () => void;
  selectedFileId: string | null;
  selectedIds?: string[];
  isSelectedFilePlaying?: boolean;
  onSelect: (
    file: FileTableFileRecord,
    index: number,
    modifiers?: SelectModifiers,
  ) => void;
  onToggleFavorite: (id: string) => Promise<void>;
  searchQuery: string;
  isLoading: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  /** Clears the search from the empty state. */
  onClearSearch?: () => void;
  soundShelfEnabled?: boolean;
  shelfFileIds?: string[];
  makePackEnabled?: boolean;
  onMakePackFile?: (file: FileTableFileRecord) => Promise<void>;
  /** v2 file-context-menu items per row (R8): resolved live, invoked by stable key. */
  resolveV2FileItems?: (fileId: string) => V2ResolvedContribution[];
  onV2Command?: (item: V2ResolvedContribution, file: FileTableFileRecord) => void;
  onRemoveFile?: (file: FileTableFileRecord) => Promise<void>;
  onScanFolder?: (folderPath: string) => void;
  allTags?: FileTableFileTag[];
  onToggleFileTag?: (fileId: string, tagId: string) => void;
  sortKey: FileTableSortKey;
  sortDir: 1 | -1;
  onFlipSort: (key: FileTableSortKey) => void;
}
