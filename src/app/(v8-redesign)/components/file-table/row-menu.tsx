"use client";

// app-v3 adapter for FileRowMenu: the file-row context menu as V8 items
// (icon, label, optional trailing detail), a tag checklist with provenance
// marks, v2 contributions, and removal that confirms inline on the same
// line.
import { useState } from "react";
import {
  Bookmark,
  Copy,
  FolderOpen,
  PackagePlus,
  Puzzle,
  Star,
  Trash2,
  X,
} from "lucide-react";

import { ConfirmInline } from "@/components/variant-i";
import { TagOriginMark } from "@/components/FileTable/tag-origin-mark";
import type {
  FileTableFileRecord,
  FileTableFileTag,
} from "@/components/FileTable/types";
import type { V2ResolvedContribution } from "@yard-core";

import {
  V8MenuConfirm,
  V8MenuItem,
  V8MenuSeparator,
} from "../menu";

export function V3RowMenuItems({
  file,
  handleCopyPath,
  handleCopyName,
  onToggleFavorite,
  makePackEnabled,
  onMakePackFile,
  soundShelfEnabled,
  inShelf,
  onToggleShelf,
  allTags,
  onToggleFileTag,
  onRemoveFile,
  onClose,
  onRevealInExplorer,
  v2Items,
  onV2Command,
}: {
  file: FileTableFileRecord;
  handleCopyPath: (file: FileTableFileRecord) => Promise<void>;
  /** Copies the stored filename verbatim; omitted surfaces hide the item. */
  handleCopyName?: (file: FileTableFileRecord) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  makePackEnabled: boolean;
  onMakePackFile?: (file: FileTableFileRecord) => Promise<void>;
  soundShelfEnabled: boolean;
  inShelf: boolean;
  onToggleShelf: () => void;
  allTags?: FileTableFileTag[];
  onToggleFileTag?: (fileId: string, tagId: string) => void;
  onRemoveFile?: (file: FileTableFileRecord) => Promise<void>;
  onClose?: () => void;
  onRevealInExplorer?: (file: FileTableFileRecord) => void;
  v2Items?: V2ResolvedContribution[];
  onV2Command?: (item: V2ResolvedContribution) => void;
}) {
  const [asking, setAsking] = useState(false);
  const attachmentsByTagId = new Map(file.tags.map((item) => [item.id, item]));

  return (
    <>
      <V8MenuItem
        icon={<Copy />}
        onClick={() => {
          void handleCopyPath(file);
          onClose?.();
        }}
      >
        Copy path
      </V8MenuItem>
      {handleCopyName ? (
        <V8MenuItem
          icon={<Copy />}
          onClick={() => {
            void handleCopyName(file);
            onClose?.();
          }}
        >
          Copy name
        </V8MenuItem>
      ) : null}
      <V8MenuItem
        icon={<Star />}
        onClick={() => {
          void onToggleFavorite(file.id);
          onClose?.();
        }}
      >
        {file.isFavorite ? "Unsave" : "Save to favorites"}
      </V8MenuItem>
      {makePackEnabled ? (
        <V8MenuItem
          icon={<PackagePlus />}
          onClick={() => {
            void onMakePackFile?.(file);
            onClose?.();
          }}
        >
          Make Pack
        </V8MenuItem>
      ) : null}
      {onRevealInExplorer ? (
        <V8MenuItem
          icon={<FolderOpen />}
          onClick={() => {
            onRevealInExplorer(file);
            onClose?.();
          }}
        >
          Show in Explorer
        </V8MenuItem>
      ) : null}
      {soundShelfEnabled ? (
        <>
          <V8MenuSeparator />
          <V8MenuItem
            icon={inShelf ? <X /> : <Bookmark />}
            onClick={() => {
              void onToggleShelf();
              onClose?.();
            }}
          >
            {inShelf ? "Remove from Shelf" : "Add to Shelf"}
          </V8MenuItem>
        </>
      ) : null}
      <V8MenuSeparator />
      <div className="v8m-scroll">
        {allTags && allTags.length > 0 ? (
          allTags.map((tag) => {
            const attached = file.tags.some((item) => item.id === tag.id);
            return (
              <V8MenuItem
                key={tag.id}
                checked={attached}
                icon={
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: tag.color ?? "var(--accent-fill)" }}
                  />
                }
                meta={
                  <TagOriginMark
                    origin={attachmentsByTagId.get(tag.id)?.origin}
                    confidence={attachmentsByTagId.get(tag.id)?.confidence}
                  />
                }
                onClick={() => onToggleFileTag?.(file.id, tag.id)}
              >
                {tag.name}
              </V8MenuItem>
            );
          })
        ) : (
          <V8MenuItem disabled>No tags yet</V8MenuItem>
        )}
      </div>
      {v2Items && v2Items.length > 0 && onV2Command ? (
        <>
          <V8MenuSeparator />
          {v2Items.map((item) => {
            const disabled = !item.availability.available;
            return (
              <V8MenuItem
                key={item.key}
                icon={<Puzzle />}
                disabled={disabled}
                title={
                  disabled && !item.availability.available
                    ? item.availability.reason
                    : `${item.title} · ${item.extensionName}`
                }
                onClick={() => {
                  if (!disabled) {
                    onV2Command(item);
                    onClose?.();
                  }
                }}
              >
                {item.title}
              </V8MenuItem>
            );
          })}
        </>
      ) : null}
      {onRemoveFile ? (
        <>
          <V8MenuSeparator />
          {asking ? (
            <V8MenuConfirm>
              <ConfirmInline
                verb="Remove from library"
                onCancel={() => setAsking(false)}
                onConfirm={() => {
                  setAsking(false);
                  void onRemoveFile(file);
                  onClose?.();
                }}
              />
            </V8MenuConfirm>
          ) : (
            <V8MenuItem
              icon={<Trash2 />}
              danger
              onClick={() => setAsking(true)}
            >
              Remove from library
            </V8MenuItem>
          )}
        </>
      ) : null}
    </>
  );
}
