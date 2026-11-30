"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`, Organize.
//
// v8-redesign's `organize.tsx`, held exactly: the same lists, the same verbs,
// the same alias-on-rename and freeze-on-convert rules. The surface is
// dotlight's: a SegmentedControl for the two kinds, a TextField filter, a
// composer at the head of the current list, and 40px rows whose swatch, name
// and count sit together, with every verb behind the row's ⋯.
//
//   Tags         rename (the old name is kept as an alias, as
//                `renameTagPreservingAlias` does), colour, merge, delete, new
//   Collections  rename, colour, delete, new; a smart one also edits its
//                saved `{ q }` filter. The app orders collections by name
//                (`getAllCollections`), so there is no reorder.
//
// A verb that needs an answer (merge target, colour, confirm) takes the row's
// tail in place, the same rule the column and the table follow.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  Badge,
  Button,
  Card,
  Icon,
  IconButton,
  List,
  ListItem,
  SegmentedControl,
  Stack,
  Text,
  TextField,
} from "@/components/dotlight";

import { filterAssets } from "../v3-redesign/components/library-sidebar";
import { ASSETS, COLLECTIONS } from "../v3-redesign/fixtures";
import { tagsFor, type InboxApi } from "../v3-redesign/use-inbox";
import { ConfirmInline } from "./confirm";
import { SMART_COLLECTIONS } from "../v8-redesign/extensions";
import { TAG_SWATCHES, fallbackTagColour } from "./tag-colour";

export const SWATCHES = [
  "#f0503c",
  "#d9a27f",
  "#e5c07b",
  "#4fc47d",
  "#5fb3b3",
  "#8fb8e0",
  "#a78bfa",
  "#d68fb8",
] as const;

export type TagDef = { id: string; name: string; color: string | null; count: number; aliases: string[] };
export type CollectionDef = {
  id: string;
  name: string;
  color: string | null;
  smart: boolean;
  query?: string;
  count: number;
};

export type OrganizeTab = "tags" | "collections";

const smartCount = (query: string) =>
  ASSETS.filter((asset) => asset.filename.toLowerCase().includes(query.toLowerCase())).length;

export function useOrganize(api: InboxApi) {
  const [tags, setTags] = useState<TagDef[]>(() => {
    const counts = new Map<string, number>();
    for (const asset of ASSETS) {
      for (const tag of tagsFor(asset, undefined)) {
        counts.set(tag.name, (counts.get(tag.name) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count], index) => ({
        id: `t-${name}`,
        name,
        count,
        color: index % 5 === 0 ? SWATCHES[index % SWATCHES.length] : null,
        aliases: [],
      }));
  });

  const [collections, setCollections] = useState<CollectionDef[]>(() => [
    ...COLLECTIONS.map((collection, index) => ({
      id: collection.id,
      name: collection.name,
      color: [SWATCHES[0], SWATCHES[5], null][index] ?? null,
      smart: false,
      count: filterAssets(api.assets, api.mods, `collection:${collection.id}`).length,
    })),
    ...SMART_COLLECTIONS.map((smart) => ({
      id: `smart:${smart.id}`,
      name: smart.name,
      color: null,
      smart: true,
      query: smart.query,
      count: smartCount(smart.query),
    })),
  ]);

  // The live library replaces the fixture lists once it lands. The fixture
  // state above is the first paint; this is the real Organize.
  useEffect(() => {
    if (!api.liveVersion) return;
    setTags(
      api.liveTags.map((tag) => ({
        id: tag.id,
        name: tag.name,
        color: tag.color ?? fallbackTagColour(tag.name),
        count: tag.fileCount ?? 0,
        aliases: [],
      })),
    );
    setCollections(
      api.liveCollections.map((collection, index) => ({
        id: collection.isSmart ? `smart:${collection.id}` : collection.id,
        name: collection.name,
        color: collection.color ?? TAG_SWATCHES[index % TAG_SWATCHES.length],
        smart: Boolean(collection.isSmart),
        query: collection.filter ?? undefined,
        count: collection.fileCount,
      })),
    );
  }, [api.liveVersion, api.liveCollections, api.liveTags]);

  const byName = <T extends { name: string }>(list: T[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name));

  return {
    tags,
    collections,
    tag: {
      create: (name: string) =>
        setTags((current) =>
          byName([...current, { id: `t-${Date.now()}`, name, color: null, count: 0, aliases: [] }]),
        ),
      rename: (id: string, name: string) =>
        setTags((current) =>
          byName(
            current.map((tag) =>
              tag.id === id && tag.name !== name
                ? { ...tag, name, aliases: [...tag.aliases, tag.name] }
                : tag,
            ),
          ),
        ),
      color: (id: string, color: string | null) =>
        setTags((current) => current.map((tag) => (tag.id === id ? { ...tag, color } : tag))),
      merge: (sourceId: string, targetId: string) =>
        setTags((current) => {
          const source = current.find((tag) => tag.id === sourceId);
          if (!source) return current;
          return current
            .filter((tag) => tag.id !== sourceId)
            .map((tag) =>
              tag.id === targetId
                ? {
                    ...tag,
                    count: tag.count + source.count,
                    aliases: [...tag.aliases, source.name, ...source.aliases],
                  }
                : tag,
            );
        }),
      remove: (id: string) => setTags((current) => current.filter((tag) => tag.id !== id)),
    },
    collection: {
      create: (name: string, smart: boolean) =>
        setCollections((current) =>
          byName([
            ...current,
            smart
              ? { id: `smart:${Date.now()}`, name, color: null, smart, query: name.toLowerCase(), count: smartCount(name) }
              : { id: `c-${Date.now()}`, name, color: null, smart, count: 0 },
          ]),
        ),
      rename: (id: string, name: string) =>
        setCollections((current) =>
          byName(current.map((item) => (item.id === id ? { ...item, name } : item))),
        ),
      color: (id: string, color: string | null) =>
        setCollections((current) =>
          current.map((item) => (item.id === id ? { ...item, color } : item)),
        ),
      filter: (id: string, query: string) =>
        setCollections((current) =>
          current.map((item) =>
            item.id === id ? { ...item, query, count: smartCount(query) } : item,
          ),
        ),
      remove: (id: string) =>
        setCollections((current) => current.filter((item) => item.id !== id)),
      /** The app's "Convert to a regular collection": members are frozen. */
      convert: (id: string) =>
        setCollections((current) =>
          current.map((item) =>
            item.id === id ? { ...item, smart: false, query: undefined } : item,
          ),
        ),
    },
  };
}

export type Organize = ReturnType<typeof useOrganize>;

// --- Glyphs dotlight does not carry ----------------------------------------

/** A pencil, for rename. 13px, stroked, `currentColor`. */
function Pencil() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M9.4 2.3 11.7 4.6 5.1 11.2 2.3 11.7 2.8 8.9Z" />
      <path d="M8.2 3.5 10.5 5.8" />
    </svg>
  );
}

/** Two arrows into one, for merge. */
function MergeGlyph() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2.6 2.4v2.9c0 1.1.9 2 2 2h4.6" />
      <path d="M2.6 11.6V8.7c0-1.1.9-2 2-2h4.6" />
      <path d="M8.3 5.3 10.5 7.3 8.3 9.3" />
    </svg>
  );
}

/** Three dots: a row's verbs. */
function MoreGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
      <circle cx="3.3" cy="7" r="1.05" />
      <circle cx="7" cy="7" r="1.05" />
      <circle cx="10.7" cy="7" r="1.05" />
    </svg>
  );
}

/** A row's colour: filled when set, a ring when not. */
function ColourGlyph({ color }: { color: string | null }) {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden>
      <circle
        cx="7"
        cy="7"
        r="4.6"
        fill={color ?? "none"}
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  );
}

/** A tag, for the tag list's identity. */
function TagGlyph() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2.4 7.1V2.4h4.7l4.5 4.5-4.7 4.7Z" />
      <circle cx="4.9" cy="4.9" r=".9" />
    </svg>
  );
}

// --- Parts -----------------------------------------------------------------

type Mode = "rename" | "merge" | "delete" | "color" | "filter" | "convert" | null;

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
    <TextField
      className="v8d-dlg-grow"
      size="sm"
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
  value: string | null;
  onPick: (color: string | null) => void;
  onDone: () => void;
}) {
  return (
    <span className="v8d-dlg-swatches" role="radiogroup" aria-label="Colour">
      {SWATCHES.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          className="v8d-dlg-swatch"
          data-picked={value === color ? "true" : undefined}
          style={{ background: color }}
          onClick={() => {
            onPick(color);
            onDone();
          }}
        />
      ))}
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        aria-label="No colour"
        className="v8d-dlg-swatch v8d-dlg-swatch--none"
        data-picked={value === null ? "true" : undefined}
        onClick={() => {
          onPick(null);
          onDone();
        }}
      />
    </span>
  );
}

function Dot({ color, onClick, label }: { color: string | null; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      className="v8d-dlg-dot"
      data-empty={color ? undefined : "true"}
      style={color ? { background: color } : undefined}
      aria-label={label}
      data-tip="Colour"
      onClick={onClick}
    />
  );
}

/**
 * A row's verbs, hanging under its ⋯ button. Fixed so the scroll area cannot
 * clip it; the pointer or Escape closes it.
 */
function RowMenu({
  x,
  y,
  label,
  onClose,
  children,
}: {
  x: number;
  y: number;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const away = (event: PointerEvent) => {
      const target = event.target;
      if (ref.current?.contains(target as Node)) return;
      // The trigger owns its own open and close, as in `bulk.tsx`.
      if (target instanceof Element && target.closest("[data-v8d-menu]")) return;
      onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);

  const width = 196;
  return (
    <Card
      ref={ref}
      variant="raised"
      textured
      role="menu"
      aria-label={label}
      style={{
        position: "fixed",
        zIndex: 90,
        width,
        left: Math.max(8, Math.min(x - width, window.innerWidth - width - 12)),
        top: Math.min(y + 6, window.innerHeight - 248),
        padding: 6,
      }}
    >
      <List role="none" style={{ marginInline: 0 }}>
        {children}
      </List>
    </Card>
  );
}

function OrgRow({
  mode,
  lead,
  name,
  meta,
  count,
  more,
  tail,
}: {
  mode: Mode;
  lead: ReactNode;
  name: ReactNode;
  meta?: ReactNode;
  count: number;
  more: ReactNode;
  tail: ReactNode;
}) {
  return (
    <li className="v8d-dlg-orgrow" data-mode={mode ?? undefined}>
      {lead}
      <span className="v8d-dlg-orgname">
        <span style={{ display: "flex", flex: 1, minWidth: 0, alignItems: "center", gap: 9 }}>
          {name}
          <Text as="span" mono numeric size="sm" tone="muted" style={{ flex: "none" }}>
            {count}
          </Text>
          {meta ? <span className="v8d-dlg-orgmeta">{meta}</span> : null}
        </span>
      </span>
      {tail}
      {more}
    </li>
  );
}

// --- View ------------------------------------------------------------------

export function OrganizeView({
  org,
  tab,
  onTab,
  onOpenCollection,
}: {
  org: Organize;
  tab: OrganizeTab;
  onTab: (tab: OrganizeTab) => void;
  onOpenCollection: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<{ id: string; mode: Mode } | null>(null);
  const [mergeInto, setMergeInto] = useState("");
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [newSmart, setNewSmart] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  const modeOf = (id: string): Mode => (active?.id === id ? active.mode : null);
  const set = (id: string, mode: Mode) => {
    setMenu(null);
    setActive(mode ? { id, mode } : null);
  };
  const done = () => setActive(null);
  const toggleMenu = (id: string, event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu((current) =>
      current?.id === id ? null : { id, x: rect.right, y: rect.bottom },
    );
  };

  const needle = query.trim().toLowerCase();
  const tags = useMemo(
    () => org.tags.filter((tag) => !needle || tag.name.includes(needle)),
    [org.tags, needle],
  );
  const collections = useMemo(
    () => org.collections.filter((item) => !needle || item.name.toLowerCase().includes(needle)),
    [org.collections, needle],
  );

  const menuItem = (label: string, icon: ReactNode, run: () => void) => (
    <ListItem
      key={label}
      icon={icon}
      label={label}
      onClick={() => {
        run();
        setMenu(null);
      }}
    />
  );

  const rowMenu = () => {
    if (!menu) return null;
    if (tab === "tags") {
      const tag = org.tags.find((item) => item.id === menu.id);
      if (!tag) return null;
      const others = org.tags.filter((other) => other.id !== tag.id);
      return (
        <RowMenu
          x={menu.x}
          y={menu.y}
          label={`Actions for #${tag.name}`}
          onClose={() => setMenu(null)}
        >
          {menuItem("Rename", <Pencil />, () => set(tag.id, "rename"))}
          {menuItem("Colour", <ColourGlyph color={tag.color} />, () => set(tag.id, "color"))}
          {menuItem("Merge", <MergeGlyph />, () => {
            setMergeInto(others[0]?.id ?? "");
            set(tag.id, "merge");
          })}
          {menuItem("Delete", <Icon name="trash" size={13} />, () => set(tag.id, "delete"))}
        </RowMenu>
      );
    }
    const item = org.collections.find((entry) => entry.id === menu.id);
    if (!item) return null;
    return (
      <RowMenu
        x={menu.x}
        y={menu.y}
        label={`Actions for ${item.name}`}
        onClose={() => setMenu(null)}
      >
        {menuItem("Rename", <Pencil />, () => set(item.id, "rename"))}
        {menuItem("Colour", <ColourGlyph color={item.color} />, () => set(item.id, "color"))}
        {item.smart
          ? menuItem("Edit filter", <Icon name="search" size={13} />, () => set(item.id, "filter"))
          : null}
        {item.smart
          ? menuItem("Convert to regular", <Icon name="folder" size={13} />, () => set(item.id, "convert"))
          : null}
        {menuItem("Delete", <Icon name="trash" size={13} />, () => set(item.id, "delete"))}
      </RowMenu>
    );
  };

  const switchTab = (next: OrganizeTab) => {
    onTab(next);
    setActive(null);
    setMenu(null);
    setCreating(false);
    setDraft("");
  };

  const startCreate = () => {
    setDraft("");
    setNewSmart(false);
    setCreating(true);
    setActive(null);
    setMenu(null);
  };

  const create = () => {
    const name = draft.trim();
    if (!name) return;
    if (tab === "tags") org.tag.create(name.toLowerCase());
    else org.collection.create(name, newSmart);
    setDraft("");
    setCreating(false);
  };

  return (
    <section className="v8d-dlg-organize" aria-label="Organize">
      <header className="v8d-dlg-orghead">
        <Text as="h1" size="lg" weight="semibold" style={{ margin: 0 }}>
          Organize
        </Text>
        <SegmentedControl
          aria-label="Organize"
          value={tab}
          onChange={switchTab}
          options={[
            {
              value: "tags",
              label: (
                <>
                  Tags{" "}
                  <Text as="span" mono numeric size="xs" tone="muted">
                    {org.tags.length}
                  </Text>
                </>
              ),
            },
            {
              value: "collections",
              label: (
                <>
                  Collections{" "}
                  <Text as="span" mono numeric size="xs" tone="muted">
                    {org.collections.length}
                  </Text>
                </>
              ),
            },
          ]}
        />
        <span style={{ flex: 1 }} aria-hidden />
        <TextField
          className="v8d-dlg-orgsearch"
          type="search"
          value={query}
          placeholder="Filter"
          aria-label={`Filter ${tab}`}
          icon={<Icon name="search" size={13} />}
          onChange={(event) => {
            setQuery(event.target.value);
            setMenu(null);
          }}
        />
        <Button variant="soft" icon={<Icon name="plus" size={13} />} onClick={startCreate}>
          New
        </Button>
      </header>

      <div className="v8d-dlg-orgscroll" onScroll={() => setMenu(null)}>
        {creating ? (
          <div className="v8d-dlg-orgcomposer">
            <TextField
              className="v8d-dlg-grow"
              autoFocus
              value={draft}
              placeholder={tab === "tags" ? "Tag name" : "Collection name"}
              aria-label={tab === "tags" ? "Tag name" : "Collection name"}
              trailing={
                tab === "tags" ? <TagGlyph /> : <Icon name={newSmart ? "sparkle" : "folder"} size={13} />
              }
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") create();
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setCreating(false);
                }
              }}
            />
            {tab === "collections" ? (
              <SegmentedControl
                size="sm"
                aria-label="Kind"
                value={newSmart ? "smart" : "regular"}
                onChange={(value) => setNewSmart(value === "smart")}
                options={[
                  { value: "regular", label: "Regular" },
                  { value: "smart", label: "Smart" },
                ]}
              />
            ) : null}
            <Button variant="solid" disabled={!draft.trim()} onClick={create}>
              Create
            </Button>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
        ) : null}

        <ul className="v8d-dlg-orglist">
          {tab === "tags"
            ? tags.map((tag) => {
                const mode = modeOf(tag.id);
                const others = org.tags.filter((other) => other.id !== tag.id);
                return (
                  <OrgRow
                    key={tag.id}
                    mode={mode}
                    lead={<Dot color={tag.color} label={`Colour of ${tag.name}`} onClick={() => set(tag.id, "color")} />}
                    name={
                      mode === "rename" ? (
                        <NameInput
                          value={tag.name}
                          placeholder="Tag name"
                          onCancel={done}
                          onSave={(name) => {
                            org.tag.rename(tag.id, name.toLowerCase());
                            done();
                          }}
                        />
                      ) : (
                        `#${tag.name}`
                      )
                    }
                    meta={tag.aliases.length > 0 ? `also ${tag.aliases.map((a) => `#${a}`).join(", ")}` : undefined}
                    count={tag.count}
                    more={
                      <IconButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Actions for #${tag.name}`}
                        aria-haspopup="menu"
                        aria-expanded={menu?.id === tag.id}
                        data-tip="Actions"
                        data-v8d-menu="true"
                        style={{ color: "var(--dl-text-4)" }}
                        icon={<MoreGlyph />}
                        onClick={(event) => toggleMenu(tag.id, event)}
                      />
                    }
                    tail={
                      mode === "color" ? (
                        <Swatches value={tag.color} onPick={(color) => org.tag.color(tag.id, color)} onDone={done} />
                      ) : mode === "merge" ? (
                        <span className="v8d-dlg-orgmerge">
                          <span className="dl-field dl-field--sm v8d-dlg-select">
                            <span className="dl-field__control">
                              <select
                                className="dl-field__input"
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
                            </span>
                          </span>
                          <ConfirmInline
                            verb="Merge"
                            onCancel={done}
                            onConfirm={() => {
                              org.tag.merge(tag.id, mergeInto);
                              done();
                            }}
                          />
                        </span>
                      ) : mode === "delete" ? (
                        <ConfirmInline
                          verb={tag.count ? `Delete from ${tag.count}` : "Delete"}
                          onCancel={done}
                          onConfirm={() => {
                            org.tag.remove(tag.id);
                            done();
                          }}
                        />
                      ) : null
                    }
                  />
                );
              })
            : collections.map((item) => {
                const mode = modeOf(item.id);
                return (
                  <OrgRow
                    key={item.id}
                    mode={mode}
                    lead={<Dot color={item.color} label={`Colour of ${item.name}`} onClick={() => set(item.id, "color")} />}
                    name={
                      mode === "rename" ? (
                        <NameInput
                          value={item.name}
                          placeholder="Collection name"
                          onCancel={done}
                          onSave={(name) => {
                            org.collection.rename(item.id, name);
                            done();
                          }}
                        />
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="v8d-dlg-open"
                          onClick={() => onOpenCollection(item.id)}
                        >
                          {item.name}
                        </Button>
                      )
                    }
                    meta={
                      item.smart ? (
                        mode === "filter" ? (
                          <NameInput
                            value={item.query ?? ""}
                            placeholder="Name contains"
                            onCancel={done}
                            onSave={(next) => {
                              org.collection.filter(item.id, next);
                              done();
                            }}
                          />
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="v8d-dlg-filter"
                            data-tip="Edit filter"
                            icon={<Icon name="search" size={12} />}
                            onClick={() => set(item.id, "filter")}
                          >
                            name contains “{item.query}”
                          </Button>
                        )
                      ) : undefined
                    }
                    count={item.count}
                    more={
                      <IconButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Actions for ${item.name}`}
                        aria-haspopup="menu"
                        aria-expanded={menu?.id === item.id}
                        data-tip="Actions"
                        data-v8d-menu="true"
                        style={{ color: "var(--dl-text-4)" }}
                        icon={<MoreGlyph />}
                        onClick={(event) => toggleMenu(item.id, event)}
                      />
                    }
                    tail={
                      mode === "color" ? (
                        <Swatches value={item.color} onPick={(color) => org.collection.color(item.id, color)} onDone={done} />
                      ) : mode === "delete" ? (
                        <ConfirmInline
                          verb="Delete"
                          onCancel={done}
                          onConfirm={() => {
                            org.collection.remove(item.id);
                            done();
                          }}
                        />
                      ) : mode === "convert" ? (
                        <ConfirmInline
                          verb="Make regular"
                          destructive={false}
                          onCancel={done}
                          onConfirm={() => {
                            org.collection.convert(item.id);
                            done();
                          }}
                        />
                      ) : null
                    }
                  />
                );
              })}
        </ul>

        {(tab === "tags" ? tags : collections).length === 0 && !creating ? (
          <Stack className="v8d-dlg-orgempty" align="center" gap={6}>
            <Badge color="slate" variant="outline">
              {tab === "tags" ? <TagGlyph /> : <Icon name="folder" size={12} />}
            </Badge>
            <Text tone="muted" size="sm">
              {needle ? "Nothing matches." : "Nothing here yet."}
            </Text>
          </Stack>
        ) : null}
      </div>

      {rowMenu()}
    </section>
  );
}
