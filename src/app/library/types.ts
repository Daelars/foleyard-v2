import type { TagOrigin } from "@yard-core";

export interface FileCollectionRecord {
  id: string;
  name: string;
}

export interface FileRecord {
  id: string;
  filename: string;
  path: string;
  directory: string | null;
  format: string | null;
  duration: number | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  channels?: number | null;
  fileSize: number | null;
  mtimeMs?: number | null;
  isFavorite: boolean;
  /** Set when the last scan no longer found the file on disk (soft removal). */
  removedAt?: string | null;
  tags: { id: string; name: string; origin?: TagOrigin; confidence?: number | null }[];
  /** Regular-collection membership, returned by `/api/files`. */
  collections?: FileCollectionRecord[];
}

export interface CollectionRecord {
  id: string;
  name: string;
  color?: string | null;
  fileCount?: number;
  isSmart?: boolean;
  filter?: string | null;
}

export interface TagRecord {
  id: string;
  name: string;
  color: string;
  /** Attached sounds, ignoring removed files. */
  fileCount?: number;
  /** Retired names that still resolve to this tag. */
  aliases?: string[];
}

export const CURRENT_ONBOARDING_VERSION = 1;
