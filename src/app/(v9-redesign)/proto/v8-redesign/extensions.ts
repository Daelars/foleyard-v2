// PROTOTYPE ONLY — the extension catalog the V8 column and settings read.
//
// The seven bundled tools are foleyard v2's (`packages/yard-tools/*/src/
// definition.ts`): description, declared permissions and declared settings
// (label, description, type, default) are copied from those definitions.
// Names drop the transitional "v2" suffix the catalog still carries.
//
// The real host enables and approves separately (`docs/architecture/
// extensions.md`): enabling never grants, and a sidebar contribution only
// renders while its extension is enabled *and* every declared permission is
// granted. `granted` is that state; Library Gatherer starts enabled but
// unapproved so the approval prompt has something to show.
//
// Bundled only: the app has no marketplace, install flow or remote loading,
// so there is nothing to add — only to enable and approve.

import {
  ArrowDownToLine,
  Bookmark,
  Eraser,
  FolderInput,
  Package,
  Sparkles,
  Tags,
  type LucideIcon,
} from "lucide-react";

export type ExtSetting = {
  id: string;
  label: string;
  description?: string;
} & (
  | { kind: "toggle"; value: boolean; defaultValue: boolean }
  | { kind: "text"; value: string; defaultValue: string }
  | { kind: "number"; value: number; defaultValue: number; unit?: string }
  | {
      kind: "select";
      value: string;
      defaultValue: string;
      options: { value: string; label: string }[];
    }
);

export type Extension = {
  id: string;
  name: string;
  icon: LucideIcon;
  description: string;
  permissions: string[];
  granted: string[];
  enabled: boolean;
  settings: ExtSetting[];
};

export const approved = (ext: Extension) =>
  ext.permissions.every((permission) => ext.granted.includes(permission));

const all = (permissions: string[]) => ({ permissions, granted: [...permissions] });

export const EXTENSIONS: Extension[] = [
  {
    id: "auto-tag",
    name: "Auto Tag",
    icon: Tags,
    description:
      "Tag new arrivals with deterministic filename rules. Preview plans first, tag in the background, every write marked deterministic.",
    ...all([
      "library:read",
      "files:read",
      "tags:read",
      "tags:write",
      "settings:read",
      "embeddings:read",
      "embeddings:write",
    ]),
    enabled: true,
    settings: [],
  },
  {
    id: "sound-shelf",
    name: "Sound Shelf",
    icon: Bookmark,
    description:
      "A temporary holding area for maybe sounds while searching. Not favorites, just a short-term scratchpad.",
    ...all(["library:read"]),
    enabled: true,
    settings: [],
  },
  {
    id: "smart-collections",
    name: "Smart Collections",
    icon: Sparkles,
    description:
      "Save any search as a live-updating collection. Files matching the search criteria appear automatically.",
    ...all(["collections:read", "collections:write", "library:read"]),
    enabled: true,
    settings: [],
  },
  {
    id: "make-pack",
    name: "Make Pack",
    icon: Package,
    description:
      "Turn selected sounds, Sound Shelf items, or recently previewed sounds into a clean folder or ZIP pack.",
    ...all([
      "library:read",
      "files:read",
      "files:copy",
      "files:write",
      "settings:read",
      "settings:write",
      "desktop:reveal",
      "desktop:open",
    ]),
    enabled: true,
    settings: [
      {
        id: "pack-name",
        label: "Pack name",
        description: "Default pack name. Blank falls back to a per-source default.",
        kind: "text",
        value: "",
        defaultValue: "",
      },
      {
        id: "default-format",
        label: "Default output format",
        description: "Create packs as a folder or a ZIP archive.",
        kind: "select",
        value: "folder",
        defaultValue: "folder",
        options: [
          { value: "folder", label: "Folder" },
          { value: "zip", label: "Zip" },
        ],
      },
      {
        id: "include-manifest",
        label: "Include manifest",
        description: "Write a manifest.json file with source file metadata.",
        kind: "toggle",
        value: true,
        defaultValue: true,
      },
    ],
  },
  {
    id: "folder-janitor",
    name: "Folder Janitor",
    icon: Eraser,
    description:
      "Find duplicate sounds, empty files, empty folders, tiny junk files, unusual formats, and missing files, then clean up.",
    ...all([
      "library:read",
      "library:write",
      "files:read",
      "files:delete",
      "settings:read",
      "settings:write",
    ]),
    enabled: true,
    settings: [
      {
        id: "tiny-file-threshold",
        label: "Tiny file threshold",
        description: "Files below this size are reported as junk candidates.",
        kind: "number",
        value: 1024,
        defaultValue: 1024,
        unit: "bytes",
      },
      {
        id: "allowed-formats",
        label: "Allowed formats",
        description: "Comma-separated audio formats considered normal.",
        kind: "text",
        value: "wav,aif,aiff,mp3,flac,ogg,m4a,aac",
        defaultValue: "wav,aif,aiff,mp3,flac,ogg,m4a,aac",
      },
    ],
  },
  {
    id: "drop-rules",
    name: "Drop Rules",
    icon: ArrowDownToLine,
    description:
      "Control what happens when a sound leaves Foleyard: copy, rename, and mark sounds as used.",
    ...all([
      "library:read",
      "files:read",
      "files:copy",
      "files:write",
      "drop:read",
      "drop:modify",
      "settings:read",
    ]),
    enabled: true,
    settings: [
      {
        id: "copy-on-drop",
        label: "Copy on drop",
        description: "Drag a safe prepared copy instead of the source file.",
        kind: "toggle",
        value: true,
        defaultValue: true,
      },
      {
        id: "rename-on-drop",
        label: "Rename on drop",
        description: "Apply the rename pattern to files dragged out of Foleyard.",
        kind: "toggle",
        value: true,
        defaultValue: true,
      },
      {
        id: "rename-pattern",
        label: "Rename pattern",
        description: "Supports {name}, {index}, {ext}, {format}, {date}, and {time}.",
        kind: "text",
        value: "{index}-{name}{ext}",
        defaultValue: "{index}-{name}{ext}",
      },
      {
        id: "prepared-drag-folder",
        label: "Prepared drag folder",
        description:
          "Display name for the staging grant used for renamed drag-out copies. Staging itself is grant-scoped, never a raw path.",
        kind: "text",
        value: "",
        defaultValue: "",
      },
      {
        id: "mark-used",
        label: "Mark used",
        description: "Write a small used-sounds report when sounds leave Foleyard.",
        kind: "toggle",
        value: true,
        defaultValue: true,
      },
    ],
  },
  {
    id: "library-gatherer",
    name: "Library Gatherer",
    icon: FolderInput,
    description:
      "Pull sounds from scattered folders, drives, packs, and project folders into one main Foleyard library.",
    permissions: [
      "library:read",
      "library:write",
      "files:read",
      "files:copy",
      "settings:read",
      "settings:write",
    ],
    granted: ["library:read", "files:read", "settings:read", "settings:write"],
    enabled: true,
    settings: [
      {
        id: "preserve-folder-names",
        label: "Preserve folder names",
        description: "Prefix gathered sounds with their source folder name.",
        kind: "toggle",
        value: true,
        defaultValue: true,
      },
      {
        id: "skip-duplicates",
        label: "Skip duplicates",
        description:
          "Skip files whose name already exists in the destination instead of failing the gather.",
        kind: "toggle",
        value: true,
        defaultValue: true,
      },
    ],
  },
];

/** Saved searches: a smart collection is a saved `{ q }` filename filter. */
export const SMART_COLLECTIONS = [
  { id: "rain", name: "Rain", query: "rain" },
  { id: "whoosh", name: "Whooshes", query: "whoosh" },
] as const;
