export type OrganizeCollection = {
  id: string;
  name: string;
  fileCount?: number;
  color?: string | null;
  isSmart?: boolean;
  /** Saved smart-collection filter JSON (`{ q }`); null for regular ones. */
  filter?: string | null;
};

export type OrganizeTag = {
  id: string;
  name: string;
  color: string;
  /** Attached sounds, ignoring removed files. */
  fileCount?: number;
  /** Retired names that still resolve to this tag. */
  aliases?: string[];
};

export interface OrganizeViewProps {
  collections: OrganizeCollection[];
  tags: OrganizeTag[];
  /** Lazily resolved smart-collection counts, keyed by collection id. */
  smartCounts?: Record<string, number>;
  onOpenCollection: (id: string) => void;
  /** Fired when a smart collection is expanded so its count resolves on open. */
  onRequestSmartCount?: (id: string) => void;
  onCreateCollection: (name: string, color?: string) => Promise<string | null>;
  onRenameCollection: (id: string, name: string) => Promise<void>;
  onUpdateCollectionFilter?: (id: string, filter: string) => void;
  onConvertToRegularCollection?: (id: string) => void;
  onDeleteCollection: (id: string) => void;
  onUpdateCollectionColor: (id: string, color: string) => void;
  onCreateTag: (name: string, color?: string) => Promise<string | null>;
  onRenameTag: (id: string, name: string) => Promise<void>;
  /** Move every attachment and retired name of `id` into `intoId`. */
  onMergeTag?: (id: string, intoId: string) => void;
  onDeleteTag: (id: string) => void;
  onUpdateTagColor: (id: string, color: string) => void;
}

export type CollectionsSectionProps = Pick<
  OrganizeViewProps,
  | "collections"
  | "smartCounts"
  | "onOpenCollection"
  | "onRequestSmartCount"
  | "onCreateCollection"
  | "onRenameCollection"
  | "onDeleteCollection"
  | "onUpdateCollectionColor"
>;

export type TagsSectionProps = Pick<
  OrganizeViewProps,
  "tags" | "onCreateTag" | "onRenameTag" | "onDeleteTag" | "onUpdateTagColor"
>;
