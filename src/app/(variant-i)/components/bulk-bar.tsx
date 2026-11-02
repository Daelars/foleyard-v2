"use client";

// app-v3 adapter for SelectionBulkBar: same bulk-action contract (save all,
// queue, shelf, tag, remove, clear, plus extension actions), drawn as V8's
// bulk pill in the player's slot. Removal asks inline and executes against
// the Settings → General default target.
import { useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, ListPlus, Star, Tag, Trash2, X } from "lucide-react";

import { ConfirmInline } from "@/components/variant-i";
import type { FileTableFileTag } from "@/components/FileTable/types";

import "./bulk-bar.css";
import { V8Menu, V8MenuItem } from "./menu";

export function BulkChip({
  icon,
  open = false,
  disabled = false,
  onClick,
  title,
  children,
}: {
  icon: React.ReactNode;
  open?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="v8b-chip"
      data-open={open ? "true" : undefined}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      {icon}
      {children}
    </button>
  );
}

export function BulkIcon({
  icon,
  label,
  tone,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  tone?: "danger";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="v8b-icon"
      data-tone={tone}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

export function BulkDivider() {
  return <span aria-hidden className="v8b-divider" />;
}

export function V3SelectionBulkBar({
  count,
  tags,
  soundShelfEnabled,
  removeDefault,
  asking,
  onSaveAll,
  onAddToQueue,
  onAddToShelf,
  onTag,
  onAskRemove,
  onConfirmRemove,
  onCancelRemove,
  onClear,
  children,
}: {
  count: number;
  tags: FileTableFileTag[];
  soundShelfEnabled: boolean;
  removeDefault: "library" | "disk";
  asking: boolean;
  onSaveAll: () => void;
  onAddToQueue: () => void;
  onAddToShelf: () => void;
  onTag: (tagId: string) => void;
  onAskRemove: () => void;
  onConfirmRemove: () => void;
  onCancelRemove: () => void;
  onClear: () => void;
  /** Extra chips (extension selection actions, Make Pack). */
  children?: React.ReactNode;
}) {
  const [tagOpen, setTagOpen] = useState(false);
  const [tagPos, setTagPos] = useState<{ bottom: number; left: number } | null>(
    null,
  );
  const tagTriggerRef = useRef<HTMLSpanElement>(null);
  const tagMenuRef = useRef<HTMLDivElement>(null);

  const measure = useCallback(() => {
    const trigger = tagTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    setTagPos({
      bottom: window.innerHeight - rect.top + 8,
      left: Math.min(Math.max(8, rect.left), window.innerWidth - 232),
    });
  }, []);

  useEffect(() => {
    if (!tagOpen) return;
    measure();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !tagTriggerRef.current?.contains(target) &&
        !tagMenuRef.current?.contains(target)
      ) {
        setTagOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTagOpen(false);
        tagTriggerRef.current?.querySelector("button")?.focus();
      }
    };
    const onReposition = () => measure();
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [tagOpen, measure]);

  const tagMenu = (
    <>
      <span className="v8b-anchor" ref={tagTriggerRef}>
        <BulkChip
          icon={<Tag aria-hidden />}
          open={tagOpen}
          onClick={() => (tagOpen ? setTagOpen(false) : (measure(), setTagOpen(true)))}
          title={`Tag ${count} sounds`}
        >
          Tag
        </BulkChip>
      </span>
      {tagOpen && tagPos ? (
        <div
          ref={tagMenuRef}
          className="fixed z-[70]"
          style={{ bottom: tagPos.bottom, left: tagPos.left }}
        >
          <V8Menu label={`Tag ${count} sounds`}>
            <div className="v8m-scroll">
              {tags.length === 0 ? (
                <V8MenuItem disabled>No tags yet</V8MenuItem>
              ) : (
                tags.map((tag) => (
                  <V8MenuItem
                    key={tag.id}
                    icon={
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: tag.color ?? "var(--accent-fill)" }}
                      />
                    }
                    onClick={() => {
                      setTagOpen(false);
                      onTag(tag.id);
                    }}
                  >
                    {tag.name}
                  </V8MenuItem>
                ))
              )}
            </div>
          </V8Menu>
        </div>
      ) : null}
    </>
  );

  return (
    <div className="v8b-stage">
      <div
        role="toolbar"
        aria-label={`Bulk actions for ${count} selected sounds`}
        className="v8b-pill"
      >
        <span className="v8b-count" aria-live="polite">
          {count}
        </span>
        {tagMenu}
        <BulkIcon
          icon={<ListPlus aria-hidden />}
          label="Add to queue"
          onClick={onAddToQueue}
        />
        <BulkDivider />
        <BulkIcon icon={<Star aria-hidden />} label="Save all" onClick={onSaveAll} />
        {soundShelfEnabled ? (
          <BulkIcon
            icon={<Bookmark aria-hidden />}
            label="Add to Shelf"
            onClick={onAddToShelf}
          />
        ) : null}
        {children}
        {asking ? (
          <ConfirmInline
            verb={
              removeDefault === "disk" ? `Delete ${count} from disk` : `Remove ${count}`
            }
            onConfirm={onConfirmRemove}
            onCancel={onCancelRemove}
          />
        ) : (
          <BulkIcon
            icon={<Trash2 aria-hidden />}
            label="Remove"
            tone="danger"
            onClick={onAskRemove}
          />
        )}
        <BulkDivider />
        <BulkIcon icon={<X aria-hidden />} label="Clear selection" onClick={onClear} />
      </div>
    </div>
  );
}
