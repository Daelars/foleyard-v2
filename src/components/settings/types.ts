import type { ScanStatusResponse } from "@/lib/scanner/types";
import type { RemoveDefault, ShortcutAction, ShortcutBindings } from "@/components/Shortcuts/shortcuts";
/** The bundled UI typefaces (Settings -> Appearance). */
export type TypefaceId = "tessera" | "halden" | "beacon";

/** The settings dialog's top tab bar, in display order. */
export type SettingsTab =
  | "library"
  | "metadata"
  | "extensions"
  | "appearance"
  | "customisation"
  | "about";

export type ValidationResult = {
  valid: boolean;
  normalizedPath: string | null;
  readable: boolean;
  audioFileCount: number;
  samples: string[];
  error: string | null;
};

export interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Tab the dialog opens on; the sidebar's Manage extensions asks for `extensions`. */
  initialTab?: SettingsTab;
  settings: {
    libraryRoot: string | null;
    libraryRoots: string[];
    stats: { activeFiles: number; removedFiles: number };
  };
  onSaveRoot: (path: string) => Promise<void>;
  onRemoveRoot: (path: string) => Promise<void>;
  scanStatus: ScanStatusResponse;
  onStartScan: () => Promise<void>;
  collections: { id: string; name: string; fileCount?: number; isSmart?: boolean; filter?: string | null }[];
  tags: { id: string; name: string; color: string }[];
  onCreateCollection: (name: string, color?: string) => Promise<string | null | void>;
  onDeleteCollection: (id: string) => Promise<void>;
  onRenameCollection?: (id: string, name: string) => void;
  onConvertToRegularCollection?: (id: string) => void;
  onCreateTag: (name: string, color?: string) => Promise<string | null | void>;
  onDeleteTag: (id: string) => Promise<void>;
  zoom?: number;
  onUpdateZoom?: (zoom: number) => void;
  typeface?: TypefaceId;
  onTypefaceChange?: (typeface: TypefaceId) => void;
  /** v2 settings slot (R8): live v2 extension management renders here. */
  v2Settings?: React.ReactNode;
  shortcutBindings?: ShortcutBindings;
  onRebindShortcut?: (action: ShortcutAction, key: string) => void;
  onResetShortcuts?: () => void;
  removeDefault?: RemoveDefault;
  onRemoveDefaultChange?: (value: RemoveDefault) => void;
}

export type SettingsDialogBodyProps = Pick<
  SettingsDialogProps,
  | "initialTab"
  | "settings"
  | "onSaveRoot"
  | "onRemoveRoot"
  | "scanStatus"
  | "onStartScan"
  | "collections"
  | "tags"
  | "onCreateCollection"
  | "onDeleteCollection"
  | "onRenameCollection"
  | "onConvertToRegularCollection"
  | "onCreateTag"
  | "onDeleteTag"
  | "v2Settings"
  | "zoom"
  | "onUpdateZoom"
  | "typeface"
  | "onTypefaceChange"
  | "shortcutBindings"
  | "onRebindShortcut"
  | "onResetShortcuts"
  | "removeDefault"
  | "onRemoveDefaultChange"
>;

export type LibraryTabProps = Pick<SettingsDialogProps, "settings" | "onSaveRoot" | "onRemoveRoot" | "scanStatus" | "onStartScan">;

export type MetadataTabProps = Pick<SettingsDialogProps, "collections" | "tags" | "onCreateCollection" | "onDeleteCollection" | "onRenameCollection" | "onConvertToRegularCollection" | "onCreateTag" | "onDeleteTag">;

export type AppearanceTabProps = Pick<
  SettingsDialogProps,
  "zoom" | "onUpdateZoom" | "typeface" | "onTypefaceChange"
>;

export type ShortcutsTabProps = Pick<SettingsDialogProps, "shortcutBindings" | "onRebindShortcut" | "onResetShortcuts" | "removeDefault" | "onRemoveDefaultChange">;
