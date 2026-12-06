"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`: what acts on files from the
// table, each mirroring the real app (`bulk-bar.tsx`, `file-table/row-menu.tsx`,
// `toasts.tsx`).
//
//   BulkBar  two or more picked rows swap the player for one Card of verbs: the
//            count, then tag, file, keep, pack, drop, remove (with the inline
//            yes) and clear. Remove names where it removes from, and is the one
//            danger on the bar.
//   RowMenu  right-click on a row: the row's verbs; remove confirms in place.
//   DirMenu  right-click on a folder: the folder contributions.
//   Toast    one line above the player; an action error reads in danger.
//
// Menus are dotlight Cards over a List, anchored above their trigger when they
// belong to the stage, and at the pointer when they belong to a row.

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Button,
  Card,
  Divider,
  Icon,
  IconButton,
  Kbd,
  List,
  ListItem,
  Notice,
  Stat,
} from "@/components/dotlight";

import { COLLECTIONS, type Asset } from "../v3-redesign/fixtures";
import { isFavorite, isOnShelf, type InboxApi } from "../v3-redesign/use-inbox";
import { ConfirmInline } from "./confirm";

export type RemoveFrom = "library" | "disk";

// --- Glyphs the kit does not carry ------------------------------------------

/** A star: favourite. 14px, stroked, filled only while it is on. */
export function StarGlyph({ on }: { on?: boolean }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill={on ? "currentColor" : "none"}
      fillOpacity={on ? 0.22 : 0}
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M8 1.9 9.9 5.8l4.3.6-3.1 3 .7 4.2L8 11.7l-3.8 2 .7-4.2-3.1-3 4.3-.6Z" />
    </svg>
  );
}

/** A bookmark: the shelf. */
export function BookmarkGlyph({ on }: { on?: boolean }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill={on ? "currentColor" : "none"}
      fillOpacity={on ? 0.22 : 0}
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3.9 2.4h8.2v11.2L8 10.9l-4.1 2.7Z" />
    </svg>
  );
}

/** A tag. */
export function TagGlyph() {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2.5 7.3V3.4a.9.9 0 0 1 .9-.9h3.9a.9.9 0 0 1 .64.27l5 5a1.3 1.3 0 0 1 0 1.84l-3.5 3.5a1.3 1.3 0 0 1-1.84 0l-5-5a.9.9 0 0 1-.1-.81Z" />
      <circle cx="5.5" cy="5.5" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

// --- One open layer, closed by the pointer or Escape -------------------------

function useDismiss(ref: { current: HTMLElement | null }, onClose: () => void) {
  useEffect(() => {
    const away = (event: PointerEvent) => {
      const target = event.target;
      if (ref.current?.contains(target as Node)) return;
      // The trigger owns its own open and close: a pointerdown on it must not
      // close and then be reopened by the click that follows.
      if (target instanceof Element && target.closest("[data-v8d-trigger]")) return;
      onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // A menu's Escape is not the page's: closing a menu must not also drop
      // the file or the selection behind it.
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [ref, onClose]);
}

/**
 * A layer hanging over its trigger, inside the stage. The deck and the bulk bar
 * sit at the foot of the window, so a layer always opens upward.
 */
export function Popover({
  label,
  align = "start",
  width,
  onClose,
  children,
}: {
  label: string;
  align?: "start" | "end";
  width?: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useDismiss(ref, onClose);

  return (
    <Card
      ref={ref}
      variant="raised"
      textured
      role="dialog"
      aria-label={label}
      className="v8d-tr-pop"
      data-align={align}
      style={width ? { width } : undefined}
    >
      {children}
    </Card>
  );
}

/** A menu at the pointer: a row's verbs, or a folder's. */
function Menu({
  label,
  x,
  y,
  width = 236,
  onClose,
  children,
}: {
  label: string;
  x: number;
  y: number;
  width?: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useDismiss(ref, onClose);

  return (
    <Card
      ref={ref}
      variant="raised"
      textured
      role="menu"
      aria-label={label}
      className="v8d-tr-menu"
      style={{
        left: Math.max(8, Math.min(x, window.innerWidth - width - 12)),
        top: Math.max(8, Math.min(y, window.innerHeight - 320)),
        width,
      }}
    >
      {children}
    </Card>
  );
}

// --- Bulk bar ---------------------------------------------------------------

export function BulkBar({
  ids,
  api,
  tagNames,
  removeFrom,
  onRemove,
  onClear,
  onNotify,
  onMakePack,
  onDropPreview,
}: {
  onMakePack: () => void;
  onDropPreview?: () => void;
  ids: string[];
  api: InboxApi;
  tagNames: string[];
  removeFrom: RemoveFrom;
  onRemove: (ids: string[]) => void;
  onClear: () => void;
  onNotify: (text: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const close = () => setOpen(null);
  const flip = (id: string) => setOpen((current) => (current === id ? null : id));

  const n = ids.length;
  const each = (patch: Parameters<InboxApi["patchAsset"]>[1]) =>
    ids.forEach((id) => api.patchAsset(id, patch));

  return (
    <Card variant="raised" textured className="v8d-tr-bulk">
      <div className="v8d-tr-bulk__body">
        <div className="v8d-tr-bulk__count" aria-live="polite">
          <Stat value={n} label="selected" size="md" />
        </div>

        <span className="v8d-tr-anchor" data-v8d-trigger="true">
          <Button
            size="sm"
            variant="soft"
            icon={<TagGlyph />}
            iconRight={<Icon name="chevron-down" size={10} />}
            aria-haspopup="dialog"
            aria-expanded={open === "tag"}
            onClick={() => flip("tag")}
          >
            Tag
          </Button>
          {open === "tag" ? (
            <Popover label={`Tag ${n} sounds`} width={220} onClose={close}>
              <List role="none">
                {tagNames.map((name) => (
                  <ListItem
                    key={name}
                    label={`#${name}`}
                    onClick={() => {
                      each({ addedTags: [{ name, origin: "manual" as const }] });
                      close();
                      onNotify(`Tagged ${n} with #${name}`);
                    }}
                  />
                ))}
              </List>
            </Popover>
          ) : null}
        </span>

        <span className="v8d-tr-anchor" data-v8d-trigger="true">
          <Button
            size="sm"
            variant="soft"
            icon={<Icon name="folder" size={13} />}
            iconRight={<Icon name="chevron-down" size={10} />}
            aria-haspopup="dialog"
            aria-expanded={open === "collection"}
            onClick={() => flip("collection")}
          >
            Add to
          </Button>
          {open === "collection" ? (
            <Popover label={`Add ${n} to a collection`} width={220} onClose={close}>
              <List role="none">
                {COLLECTIONS.map((collection) => (
                  <ListItem
                    key={collection.id}
                    label={collection.name}
                    onClick={() => {
                      each({ collection: collection.name });
                      close();
                      onNotify(`Added ${n} to ${collection.name}`);
                    }}
                  />
                ))}
              </List>
            </Popover>
          ) : null}
        </span>

        <span className="v8d-tr-rule" aria-hidden />

        <Button
          size="sm"
          variant="soft"
          icon={<Icon name="box" size={14} />}
          onClick={onMakePack}
        >
          Pack
        </Button>

        {asking ? (
          <ConfirmInline
            verb={removeFrom === "disk" ? `Delete ${n} from disk` : `Remove ${n}`}
            onCancel={() => setAsking(false)}
            onConfirm={() => {
              setAsking(false);
              onRemove(ids);
            }}
          />
        ) : (
          <Button
            size="sm"
            variant={removeFrom === "disk" ? "danger" : "soft"}
            icon={<Icon name="trash" size={14} />}
            onClick={() => setAsking(true)}
          >
            Remove
          </Button>
        )}

        <span className="v8d-tr-anchor" data-v8d-trigger="true">
          <IconButton
            size="md"
            variant="ghost"
            aria-label="More actions"
            data-tip="More actions"
            aria-haspopup="dialog"
            aria-expanded={open === "more"}
            icon={<Icon name="chevron-down" size={14} />}
            onClick={() => flip("more")}
          />
          {open === "more" ? (
            <Popover label="More actions" width={220} onClose={close}>
              <List role="none">
                <ListItem
                  icon={<StarGlyph on />}
                  label="Favourite all"
                  onClick={() => {
                    each({ favorite: true });
                    close();
                  }}
                />
                <ListItem
                  icon={<BookmarkGlyph on />}
                  label="Add all to shelf"
                  onClick={() => {
                    each({ onShelf: true });
                    close();
                  }}
                />
                {onDropPreview ? (
                  <ListItem
                    icon={<Icon name="download" size={14} />}
                    label="Preview drop rules"
                    onClick={() => {
                      close();
                      onDropPreview();
                    }}
                  />
                ) : null}
              </List>
            </Popover>
          ) : null}
        </span>

        <span className="v8d-tr-rule" aria-hidden />

        <IconButton
          size="md"
          variant="ghost"
          aria-label="Clear selection  Esc"
          data-tip="Clear selection  Esc"
          icon={<Icon name="x" size={14} />}
          onClick={onClear}
        />
      </div>
    </Card>
  );
}

// --- Row menu ---------------------------------------------------------------

export function RowMenu({
  asset,
  api,
  x,
  y,
  removeFrom,
  onClose,
  onRemove,
  onNotify,
  onMakePack,
}: {
  onMakePack: () => void;
  asset: Asset;
  api: InboxApi;
  x: number;
  y: number;
  removeFrom: RemoveFrom;
  onClose: () => void;
  onRemove: (id: string) => void;
  onNotify: (text: string, tone?: "danger") => void;
}) {
  const [asking, setAsking] = useState(false);
  const mods = api.mods[asset.id];
  const fav = isFavorite(asset, mods);
  const shelved = isOnShelf(asset, mods);

  const item = (label: string, icon: ReactNode, run: () => void, kbd?: string) => (
    <ListItem
      label={label}
      icon={icon}
      trailing={kbd ? <Kbd>{kbd}</Kbd> : undefined}
      onClick={() => {
        run();
        onClose();
      }}
    />
  );

  return (
    <Menu label={asset.filename} x={x} y={y} onClose={onClose}>
      <List role="none">
        {item(
          fav ? "Unsave" : "Save to favorites",
          <StarGlyph on={fav} />,
          () => api.patchAsset(asset.id, { favorite: !fav }),
          "F",
        )}
        {item(
          shelved ? "Remove from Shelf" : "Add to Shelf",
          <BookmarkGlyph on={shelved} />,
          () => api.patchAsset(asset.id, { onShelf: !shelved }),
        )}
        {item("Make pack", <Icon name="box" size={14} />, onMakePack)}
      </List>

      <Divider />

      <List role="none">
        {item("Copy path", <Icon name="document" size={14} />, () => onNotify("Path copied"))}
        {item("Show in Explorer", <Icon name="folder" size={14} />, () =>
          onNotify("Show in Explorer needs the desktop app", "danger"),
        )}
      </List>

      <Divider />

      {asking ? (
        <div className="v8d-tr-menu__confirm">
          <ConfirmInline
            verb={removeFrom === "disk" ? "Delete from disk" : "Remove from library"}
            onCancel={() => setAsking(false)}
            onConfirm={() => {
              onRemove(asset.id);
              onClose();
            }}
          />
        </div>
      ) : (
        <List role="none">
          <ListItem
            className="v8d-tr-danger"
            color="red"
            icon={<Icon name="trash" size={14} />}
            label={removeFrom === "disk" ? "Delete from disk" : "Remove from library"}
            onClick={() => setAsking(true)}
          />
        </List>
      )}
    </Menu>
  );
}

/** A folder row's menu: the real `folder-context-menu` contributions. */
export function DirMenu({
  name,
  x,
  y,
  onClose,
  onScan,
  onNotify,
}: {
  name: string;
  x: number;
  y: number;
  onClose: () => void;
  onScan: () => void;
  onNotify: (text: string, tone?: "danger") => void;
}) {
  return (
    <Menu label={name} x={x} y={y} onClose={onClose}>
      <List role="none">
        <ListItem
          label="Scan with Folder Janitor"
          icon={<Icon name="rescan" size={14} />}
          onClick={() => {
            onScan();
            onClose();
          }}
        />
        <ListItem
          label="Show in Explorer"
          icon={<Icon name="folder" size={14} />}
          onClick={() => {
            onNotify("Show in Explorer needs the desktop app", "danger");
            onClose();
          }}
        />
      </List>
    </Menu>
  );
}

// --- Toast ------------------------------------------------------------------

export type ToastState = { id: number; text: string; tone?: "danger"; undo?: () => void } | null;

export function Toast({ toast, onDone }: { toast: ToastState; onDone: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDone, 3600);
    return () => window.clearTimeout(timer);
  }, [toast, onDone]);

  if (!toast) return null;

  return (
    <Card variant="raised" textured role="status" className="v8d-tr-toast">
      <Notice
        messageKey={toast.id}
        icon={<Icon name={toast.tone === "danger" ? "warning" : "info"} size={14} />}
        color={toast.tone === "danger" ? "red" : undefined}
        action={
          toast.undo ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                toast.undo?.();
                onDone();
              }}
            >
              Undo
            </Button>
          ) : undefined
        }
      >
        {toast.text}
      </Notice>
    </Card>
  );
}
