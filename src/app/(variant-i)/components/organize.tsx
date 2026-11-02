"use client";

// app-v3 Organize in the V8 language (V8 redesign, piece 3).
//
// The real library's own labels: one list, two kinds switched in the header.
//
//   Tags         rename (the old name stays resolvable as an alias), colour,
//                merge, delete, new
//   Collections  rename, colour, delete, new; a smart one also edits its saved
//                `{ q }` filter. The app orders collections by name, so there
//                is no reorder.
//
// Every row is 40px with one right-hand slot: the count yields to the verbs on
// hover, and a verb that needs an answer (merge target, colour, confirm) takes
// the slot in place. Merge, delete and convert confirm inline.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Folder,
  GitMerge,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

import { ConfirmInline } from "@/components/variant-i";
import { ITEM_COLOR_PRESETS, resolveItemColor } from "@/lib/item-colors";
import { extractSmartQuery } from "@/lib/smart-collection-filter";

import "./organize.css";

import type {
  OrganizeCollection,
  OrganizeViewProps,
} from "@/components/organize/types";

export type {
  OrganizeCollection,
  OrganizeTag,
  OrganizeViewProps,
} from "@/components/organize/types";

type OrganizeTab = "tags" | "collections";
type Mode = "rename" | "merge" | "delete" | "color" | "filter" | "convert";
type Active = { id: string; mode: Mode } | null;

// --- Parts -----------------------------------------------------------------

function NameInput({
  value,
  placeholder,
  onSave,
  onCancel,
}: {
  value: string;
  placeholder: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      className="v8o-input"
      autoFocus
      value={draft}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Enter" && draft.trim()) onSave(draft.trim());
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    />
  );
}

function Swatches({
  value,
  onPick,
  onDone,
}: {
  value: string;
  onPick: (color: string) => void;
  onDone: () => void;
}) {
  return (
    <span className="v8o-swatches" role="radiogroup" aria-label="Colour">
      {ITEM_COLOR_PRESETS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          style={{ background: color }}
          onClick={() => {
            onPick(color);
            onDone();
          }}
        />
      ))}
    </span>
  );
}

function Dot({
  color,
  label,
  onClick,
}: {
  color: string | null;
  label?: string;
  onClick?: () => void;
}) {
  const style = color ? { background: color } : undefined;
  if (!onClick) {
    return (
      <span
        aria-hidden
        className="v8o-dot"
        data-empty={color ? undefined : "true"}
        style={style}
      />
    );
  }
  return (
    <button
      type="button"
      className="v8o-dot"
      data-empty={color ? undefined : "true"}
      style={style}
      aria-label={label}
      title="Colour"
      onClick={onClick}
    />
  );
}

function Act({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="v8o-act"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon aria-hidden />
    </button>
  );
}

function OrgRow({
  mode,
  lead,
  name,
  meta,
  count,
  acts,
  tail,
}: {
  mode: Mode | undefined;
  lead: ReactNode;
  name: ReactNode;
  meta?: ReactNode;
  count: number;
  acts: ReactNode;
  tail?: ReactNode;
}) {
  return (
    <li className="v8o-row" data-mode={mode}>
      {lead}
      <span className="v8o-name">{name}</span>
      {meta ? <span className="v8o-meta">{meta}</span> : null}
      {tail ?? (
        <>
          <span className="v8o-count mono">{count}</span>
          <span className="v8o-acts">{acts}</span>
        </>
      )}
    </li>
  );
}

// --- View ------------------------------------------------------------------

export function V3OrganizeView({
  collections,
  tags,
  smartCounts,
  onOpenCollection,
  onRequestSmartCount,
  onCreateCollection,
  onRenameCollection,
  onUpdateCollectionFilter,
  onConvertToRegularCollection,
  onDeleteCollection,
  onUpdateCollectionColor,
  onCreateTag,
  onRenameTag,
  onMergeTag,
  onDeleteTag,
  onUpdateTagColor,
  tab: controlledTab,
  onTabChange,
}: OrganizeViewProps & {
  /** Controlled list; omit to let the pane own the switch. */
  tab?: OrganizeTab;
  onTabChange?: (tab: OrganizeTab) => void;
}) {
  const [ownTab, setOwnTab] = useState<OrganizeTab>("tags");
  const tab = controlledTab ?? ownTab;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<Active>(null);
  const [mergeInto, setMergeInto] = useState("");
  const [creating, setCreating] = useState(false);

  const modeOf = (id: string) => (active?.id === id ? active.mode : undefined);
  const set = (id: string, mode: Mode) => setActive({ id, mode });
  const done = () => setActive(null);

  // Smart counts are stored lazily; ask once per collection so the row's count
  // is real, and let the hook's cache answer repeats.
  const requestedCounts = useRef(new Set<string>());
  useEffect(() => {
    for (const collection of collections) {
      if (!collection.isSmart || requestedCounts.current.has(collection.id)) {
        continue;
      }
      requestedCounts.current.add(collection.id);
      onRequestSmartCount?.(collection.id);
    }
  }, [collections, onRequestSmartCount]);

  const needle = query.trim().toLowerCase();
  const visibleTags = useMemo(
    () => tags.filter((tag) => !needle || tag.name.toLowerCase().includes(needle)),
    [tags, needle],
  );
  const visibleCollections = useMemo(
    () =>
      collections.filter(
        (item) => !needle || item.name.toLowerCase().includes(needle),
      ),
    [collections, needle],
  );

  const switchTab = (next: OrganizeTab) => {
    setOwnTab(next);
    onTabChange?.(next);
    setActive(null);
    setCreating(false);
  };

  const collectionCount = (item: OrganizeCollection) =>
    item.isSmart
      ? (smartCounts?.[item.id] ?? item.fileCount ?? 0)
      : (item.fileCount ?? 0);

  return (
    <section className="v8o" aria-label="Organize">
      <header className="v8o-head">
        <span className="v8o-tabs" role="tablist" aria-label="Organize">
          {(["tags", "collections"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-on={tab === id}
              onClick={() => switchTab(id)}
            >
              {id === "tags" ? "Tags" : "Collections"}
              <span className="mono">
                {id === "tags" ? tags.length : collections.length}
              </span>
            </button>
          ))}
        </span>
        <label className="v8o-filter">
          <Search aria-hidden />
          <input
            type="search"
            value={query}
            placeholder="Filter"
            aria-label={`Filter ${tab}`}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="v8o-btn"
          onClick={() => {
            setCreating(true);
            setActive(null);
          }}
        >
          <Plus aria-hidden />
          New
        </button>
      </header>

      <ul className="v8o-list">
        {creating ? (
          <li className="v8o-row" data-mode="rename">
            <span aria-hidden className="v8o-dot" data-empty="true" />
            <span className="v8o-name">
              <NameInput
                value=""
                placeholder={tab === "tags" ? "Tag name" : "Collection name"}
                onCancel={() => setCreating(false)}
                onSave={(name) => {
                  if (tab === "tags") void onCreateTag(name);
                  else void onCreateCollection(name);
                  setCreating(false);
                }}
              />
            </span>
          </li>
        ) : null}

        {tab === "tags"
          ? visibleTags.map((tag) => {
              const mode = modeOf(tag.id);
              const others = tags.filter((other) => other.id !== tag.id);
              return (
                <OrgRow
                  key={tag.id}
                  mode={mode}
                  lead={
                    <Dot
                      color={tag.color}
                      label={`Colour of ${tag.name}`}
                      onClick={() => set(tag.id, "color")}
                    />
                  }
                  name={
                    mode === "rename" ? (
                      <NameInput
                        value={tag.name}
                        placeholder="Tag name"
                        onCancel={done}
                        onSave={(name) => {
                          void onRenameTag(tag.id, name);
                          done();
                        }}
                      />
                    ) : (
                      `#${tag.name}`
                    )
                  }
                  meta={
                    tag.aliases && tag.aliases.length > 0
                      ? `also ${tag.aliases.map((alias) => `#${alias}`).join(", ")}`
                      : undefined
                  }
                  count={tag.fileCount ?? 0}
                  acts={
                    <>
                      <Act
                        icon={Pencil}
                        label={`Rename ${tag.name}`}
                        onClick={() => set(tag.id, "rename")}
                      />
                      {others.length > 0 && onMergeTag ? (
                        <Act
                          icon={GitMerge}
                          label={`Merge ${tag.name}`}
                          onClick={() => {
                            setMergeInto(others[0].id);
                            set(tag.id, "merge");
                          }}
                        />
                      ) : null}
                      <Act
                        icon={Trash2}
                        label={`Delete ${tag.name}`}
                        onClick={() => set(tag.id, "delete")}
                      />
                    </>
                  }
                  tail={
                    mode === "color" ? (
                      <Swatches
                        value={tag.color}
                        onPick={(color) => onUpdateTagColor(tag.id, color)}
                        onDone={done}
                      />
                    ) : mode === "merge" ? (
                      <span className="v8o-merge">
                        <select
                          className="v8o-select"
                          value={mergeInto}
                          aria-label={`Merge ${tag.name} into`}
                          onChange={(event) => setMergeInto(event.target.value)}
                        >
                          {others.map((other) => (
                            <option key={other.id} value={other.id}>
                              into #{other.name}
                            </option>
                          ))}
                        </select>
                        <ConfirmInline
                          verb="Merge"
                          onCancel={done}
                          onConfirm={() => {
                            if (mergeInto) onMergeTag?.(tag.id, mergeInto);
                            done();
                          }}
                        />
                      </span>
                    ) : mode === "delete" ? (
                      <ConfirmInline
                        verb={
                          tag.fileCount ? `Delete from ${tag.fileCount}` : "Delete"
                        }
                        onCancel={done}
                        onConfirm={() => {
                          onDeleteTag(tag.id);
                          done();
                        }}
                      />
                    ) : null
                  }
                />
              );
            })
          : visibleCollections.map((item) => {
              const mode = modeOf(item.id);
              const Icon = item.isSmart ? Sparkles : Folder;
              const smartQuery = item.isSmart
                ? extractSmartQuery(item.filter)
                : null;
              return (
                <OrgRow
                  key={item.id}
                  mode={mode}
                  lead={
                    <Dot
                      color={resolveItemColor(item.name, item.color)}
                      label={`Colour of ${item.name}`}
                      onClick={() => set(item.id, "color")}
                    />
                  }
                  name={
                    mode === "rename" ? (
                      <NameInput
                        value={item.name}
                        placeholder="Collection name"
                        onCancel={done}
                        onSave={(name) => {
                          void onRenameCollection(item.id, name);
                          done();
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="v8o-open"
                        onClick={() => onOpenCollection(item.id)}
                      >
                        <Icon aria-hidden />
                        {item.name}
                      </button>
                    )
                  }
                  meta={
                    item.isSmart ? (
                      mode === "filter" ? (
                        <NameInput
                          value={smartQuery ?? ""}
                          placeholder="Name contains"
                          onCancel={done}
                          onSave={(next) => {
                            onUpdateCollectionFilter?.(
                              item.id,
                              JSON.stringify({ q: next }),
                            );
                            done();
                          }}
                        />
                      ) : onUpdateCollectionFilter ? (
                        <button
                          type="button"
                          className="v8o-filter-value mono"
                          aria-label={`Edit filter for ${item.name}`}
                          title="Edit filter"
                          onClick={() => set(item.id, "filter")}
                        >
                          {smartQuery
                            ? `name contains “${smartQuery}”`
                            : "Filter"}
                        </button>
                      ) : smartQuery ? (
                        `name contains “${smartQuery}”`
                      ) : undefined
                    ) : undefined
                  }
                  count={collectionCount(item)}
                  acts={
                    <>
                      <Act
                        icon={Pencil}
                        label={`Rename ${item.name}`}
                        onClick={() => set(item.id, "rename")}
                      />
                      {item.isSmart && onConvertToRegularCollection ? (
                        <Act
                          icon={Folder}
                          label={`Convert ${item.name} to a regular collection`}
                          onClick={() => set(item.id, "convert")}
                        />
                      ) : null}
                      <Act
                        icon={Trash2}
                        label={`Delete ${item.name}`}
                        onClick={() => set(item.id, "delete")}
                      />
                    </>
                  }
                  tail={
                    mode === "color" ? (
                      <Swatches
                        value={resolveItemColor(item.name, item.color)}
                        onPick={(color) => onUpdateCollectionColor(item.id, color)}
                        onDone={done}
                      />
                    ) : mode === "delete" ? (
                      <ConfirmInline
                        verb="Delete"
                        onCancel={done}
                        onConfirm={() => {
                          onDeleteCollection(item.id);
                          done();
                        }}
                      />
                    ) : mode === "convert" ? (
                      <ConfirmInline
                        verb="Make regular"
                        destructive={false}
                        onCancel={done}
                        onConfirm={() => {
                          onConvertToRegularCollection?.(item.id);
                          done();
                        }}
                      />
                    ) : null
                  }
                />
              );
            })}
      </ul>

      {(tab === "tags" ? visibleTags : visibleCollections).length === 0 &&
      !creating ? (
        <p className="v8o-empty">{needle ? "Nothing matches." : "Nothing here yet."}</p>
      ) : null}
    </section>
  );
}
