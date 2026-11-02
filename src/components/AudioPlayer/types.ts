export interface AudioPlayerFileRecord {
  id: string;
  filename: string;
  path: string;
  format: string | null;
  duration: number | null;
  fileSize: number | null;
  mtimeMs?: number | null;
  isFavorite: boolean;
  tags: { id: string; name: string }[];
  /** Regular-collection membership, as `/api/files` returns it. */
  collections?: { id: string; name: string }[];
}

export interface AudioPlayerProps {
  selectedFile: AudioPlayerFileRecord | null;
  onClose: () => void;
  onPlaybackChange?: (isPlaying: boolean) => void;
  onToggleFavorite: (id: string) => Promise<void>;
  onEnded?: () => void;
  onNext: () => void;
  onPrev: () => void;
  autoplay: boolean;
  onToggleAutoplay: (checked: boolean) => void;
  nextTitle?: string | null;
  collections: { id: string; name: string; fileCount?: number; isSmart?: boolean }[];
  onAddToCollection: (collectionId: string) => Promise<void>;
  onCreateCollection?: () => void;
  /** Every tag in the library, for the player's tag layer. */
  tags?: { id: string; name: string }[];
  /** Attach or detach one tag on the playing file (POST /api/tags). */
  onToggleTag?: (fileId: string, tagId: string) => Promise<void>;
}

export interface AudioPlayerRef {
  togglePlayback: () => void;
}
