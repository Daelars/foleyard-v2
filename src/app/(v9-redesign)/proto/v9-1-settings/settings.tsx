"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`, settings.
//
// A port of `../../v8-redesign/settings.tsx` to dotlight. v8's dialog is the
// design and it is held exactly: the same 768px frame with a 720px cap, the same
// head (name, version, live status, close), the same inset tab strip, the same
// 18px tab title and its line, the same 28px block heads with their state on the
// right, the same hairline rows, one section per extension, the same choice
// cards, the same About identity card, the same copy, and the same behaviour.
//
// What changes is the material: `--dl-*` tokens instead of `--fy-*`, `Icon`
// instead of lucide, and the kit's controls (`Switch`, `Button`, `TextField`,
// `SegmentedControl`, `Kbd`) instead of the hand-rolled ones. Type is the kit's
// scale, except the 18px tab title — v8's hierarchy is the thing being ported.
//
// The only real departure: v8 tinted the block-head glyphs and the About tile
// with the app's accent. dotlight has no accent, so those are `--dl-text-4` and
// `--dl-fill` — colour in the dialog now only ever means state.

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Button,
  Card,
  DotSlider,
  Icon,
  IconButton,
  Kbd,
  SegmentedControl,
  Switch,
  Text,
  TextField,
  type IconName,
} from "@/components/dotlight";

import { ConfirmInline } from "./confirm";
import type { ScanSnapshot } from "./live-library";import { type ExtSetting, type Extension } from "../v8-redesign/extensions";
import type { Organize } from "./organize";

type Glyph = IconName | "tag" | "monitor" | "sliders" | "keys";

// The real `SETTINGS_TABS`, in order, with their glyphs.
export const SECTIONS = [
  { id: "library", label: "Library & Storage", icon: "folder" },
  { id: "metadata", label: "Collections & Tags", icon: "music" },
  { id: "extensions", label: "Extensions", icon: "box" },
  { id: "appearance", label: "Appearance", icon: "monitor" },
  { id: "customisation", label: "Customisation", icon: "sliders" },
  { id: "about", label: "About", icon: "info" },
] as const satisfies ReadonlyArray<{ id: string; label: string; icon: Glyph }>;

export type Section = (typeof SECTIONS)[number]["id"];

export function isSection(value: string | null | undefined): value is Section {
  return SECTIONS.some((section) => section.id === value);
}

export const APP_VERSION = "0.1.8";

/** Each bundled tool's own package version (`definition.ts`). */
const EXT_VERSION = "1.0.0";

export const DEFAULT_SHORTCUTS = {
  "toggle-playback": "Space",
  "focus-search": "/",
  "toggle-favorite": "f",
  "move-next": "j",
  "move-prev": "k",
  "open-settings": ",",
} as const;

export type ShortcutAction = keyof typeof DEFAULT_SHORTCUTS;
export type Bindings = Record<ShortcutAction, string>;

const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  "toggle-playback": "Play / pause",
  "focus-search": "Focus search",
  "toggle-favorite": "Save / unsave current",
  "move-next": "Next sound",
  "move-prev": "Previous sound",
  "open-settings": "Open settings",
};

const RESERVED = ["Alt", "CapsLock", "Control", "Escape", "Meta", "Shift", "Tab"];

/** The kit has no tag or pencil: 14px strokes of our own. */
function TagMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M8.7 2H14v5.3l-6.2 6.2L2.5 8.2Z" strokeLinejoin="round" />
      <circle cx="11" cy="5" r="1.1" />
    </svg>
  );
}

function PencilMark() {
  return (
    <svg width={13} height={13} viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M10.6 2.6 13.4 5.4 5.6 13.2 2.4 13.6 2.8 10.4Z" />
      <path d="M9.4 3.8 12.2 6.6" />
    </svg>
  );
}

/** A display: v8 used a monitor for Appearance, and `moon` means theme. */
function MonitorMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <rect x="1.8" y="2.6" width="12.4" height="8.6" rx="1.4" />
      <path d="M6.2 13.6h3.6M8 11.2v2.4" strokeLinecap="round" />
    </svg>
  );
}

/** Sliders: v8's glyph for Customisation. */
function SlidersMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M2 4.5h8M13 4.5h1M2 11.5h3M8 11.5h6" />
      <circle cx="11" cy="4.5" r="1.6" />
      <circle cx="6" cy="11.5" r="1.6" />
    </svg>
  );
}

/** A keycap: v8's glyph for the shortcut block. */
function KeyMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <rect x="1.6" y="4.4" width="12.8" height="7.2" rx="1.6" />
      <path d="M4.4 7h1.2M7.4 7h1.2M10.4 7h1.2M4.4 9.4h7.2" />
    </svg>
  );
}

/** The tab strip's and a block head's glyph: dotlight's, or one of ours. */
function GlyphMark({ name, size = 14 }: { name: Glyph; size?: number }) {
  if (name === "tag") return <TagMark size={size} />;
  if (name === "monitor") return <MonitorMark size={size} />;
  if (name === "sliders") return <SlidersMark size={size} />;
  if (name === "keys") return <KeyMark size={size} />;
  return <Icon name={name} size={size} />;
}

// --- Layout parts (the real tab grammar) ------------------------------------

/** Each tab opens with its title and one line. */
function TabHead({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="v8d-set__tabhead">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

/** A section: an icon-and-label head, meta at the right, then its body. */
function Block({
  icon,
  title,
  meta,
  spin,
  children,
}: {
  icon: Glyph;
  title: string;
  meta?: ReactNode;
  spin?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="v8d-set__block">
      <header className="v8d-set__blockhead">
        <h4>
          <span className={spin ? "dl-spin" : undefined} style={{ display: "inline-flex" }}>
            <GlyphMark name={icon} size={15} />
          </span>
          {title}
        </h4>
        {meta}
      </header>
      {children}
    </section>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="v8d-set__chip">{children}</span>;
}

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="v8d-set__row">
      <span className="v8d-set__rowtext">
        <span className="v8d-set__rowlabel">{label}</span>
        {description ? <span className="v8d-set__rowdesc">{description}</span> : null}
      </span>
      {children}
    </div>
  );
}

function SettingControl({
  setting,
  disabled,
  onChange,
}: {
  setting: ExtSetting;
  disabled: boolean;
  onChange: (value: boolean | string | number) => void;
}) {
  if (setting.kind === "toggle") {
    return (
      <Switch
        checked={setting.value}
        onChange={onChange}
        aria-label={setting.label}
        disabled={disabled}
      />
    );
  }
  if (setting.kind === "select") {
    // The kit's SegmentedControl has no `disabled`, so while the extension is off
    // the control is made inert and its handler refuses — otherwise the row dims
    // to 50% and still toggles.
    return (
      <span inert={disabled || undefined} style={{ display: "inline-flex" }}>
        <SegmentedControl
          size="sm"
          aria-label={setting.label}
          value={String(setting.value)}
          options={setting.options.map((option) => ({ value: option.value, label: option.label }))}
          onChange={(value) => {
            if (disabled) return;
            onChange(value);
          }}
        />
      </span>
    );
  }
  if (setting.kind === "number") {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <TextField
          size="sm"
          type="number"
          min={0}
          mono
          value={setting.value}
          aria-label={setting.label}
          disabled={disabled}
          style={{ width: 88 }}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        {setting.unit ? (
          <Text as="span" size="xs" tone="faint">
            {setting.unit}
          </Text>
        ) : null}
      </span>
    );
  }
  return (
    <TextField
      size="sm"
      mono
      value={setting.value}
      aria-label={setting.label}
      disabled={disabled}
      style={{ width: 200 }}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** A trailing destructive icon that turns into the inline confirm. */
function Remove({
  label,
  verb,
  asking,
  onAsk,
  onCancel,
  onConfirm,
}: {
  label: string;
  verb: string;
  asking: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return asking ? (
    <ConfirmInline verb={verb} onCancel={onCancel} onConfirm={onConfirm} />
  ) : (
    <IconButton
      type="button"
      size="sm"
      variant="ghost"
      className="v8d-set__danger"
      aria-label={label}
      title={label}
      icon={<Icon name="trash" size={13} />}
      onClick={onAsk}
    />
  );
}

// --- Extensions (extensions/settings-section.tsx) ----------------------------

function ExtensionSection({
  ext,
  onEnable,
  onApprove,
  onSetting,
  onReset,
}: {
  ext: Extension;
  onEnable: (on: boolean) => void;
  onApprove: () => void;
  onSetting: (settingId: string, value: boolean | string | number) => void;
  onReset: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const denied = ext.permissions.filter((permission) => !ext.granted.includes(permission));

  return (
    <Card variant="inset" className="v8d-set__ext" aria-label={`${ext.name} settings`}>
      {/* Extension row: monogram, name, version, settings count, description, switch. */}
      <div className="v8d-set__extrow">
        <span className="v8d-set__monogram" aria-hidden>
          {ext.name.slice(0, 2).toUpperCase()}
        </span>
        <span className="v8d-set__exttext">
          <span className="v8d-set__extname">
            {ext.name}
            <span className="v8d-set__count">v{EXT_VERSION}</span>
            {ext.settings.length > 0 ? (
              <span className="v8d-set__count">
                {ext.settings.length} {ext.settings.length === 1 ? "setting" : "settings"}
              </span>
            ) : null}
          </span>
          <span className="v8d-set__extdesc">{ext.description}</span>
        </span>
        <Switch checked={ext.enabled} onChange={onEnable} aria-label={`Enable ${ext.name}`} />
      </div>

      <div className="v8d-set__extsub">
        <div className="v8d-set__extsubhead">
          <span>Permissions</span>
          {denied.length > 0 ? (
            asking ? (
              <ConfirmInline
                verb={`Approve ${denied.length}`}
                destructive={false}
                onCancel={() => setAsking(false)}
                onConfirm={() => {
                  setAsking(false);
                  onApprove();
                }}
              />
            ) : (
              <Button size="sm" onClick={() => setAsking(true)}>
                Approve all
              </Button>
            )
          ) : null}
        </div>
        {ext.permissions.length === 0 ? (
          <p className="v8d-set__note">No permissions declared.</p>
        ) : (
          <span className="v8d-set__perms" aria-label="Permissions">
            {ext.permissions.map((permission) => {
              const granted = ext.granted.includes(permission);
              return (
                <span
                  key={permission}
                  className="v8d-set__perm"
                  data-granted={granted ? "true" : "false"}
                  title={
                    granted
                      ? `Permission "${permission}" is granted; the host authorizes each operation.`
                      : `Permission "${permission}" is declared but not granted; commands needing it stay disabled with a reason.`
                  }
                >
                  {permission}
                </span>
              );
            })}
          </span>
        )}
        {denied.length > 0 ? (
          <p className="v8d-set__note">
            {denied.length} declared permission(s) not granted — affected commands show why they are
            unavailable instead of failing.
          </p>
        ) : null}
      </div>

      <div className="v8d-set__extsub" data-disabled={!ext.enabled}>
        <div className="v8d-set__extsubhead">
          <span>Settings</span>
          {ext.settings.length > 0 ? (
            <Button size="sm" variant="ghost" title="Reset all settings to declared defaults" onClick={onReset}>
              Reset
            </Button>
          ) : null}
        </div>
        {ext.settings.length === 0 ? (
          <p className="v8d-set__note">No settings declared.</p>
        ) : (
          <div className="v8d-set__rows">
            {ext.settings.map((setting) => (
              <SettingRow key={setting.id} label={setting.label} description={setting.description}>
                <SettingControl
                  setting={setting}
                  disabled={!ext.enabled}
                  onChange={(value) => onSetting(setting.id, value)}
                />
              </SettingRow>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

// --- Collections & Tags (metadata-tab.tsx) -----------------------------------

function MetadataTab({ org }: { org: Organize }) {
  const [newCollection, setNewCollection] = useState("");
  const [newTag, setNewTag] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [converting, setConverting] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null);

  const createCollection = () => {
    if (!newCollection.trim()) return;
    org.collection.create(newCollection.trim(), false);
    setNewCollection("");
  };
  const createTag = () => {
    if (!newTag.trim()) return;
    org.tag.create(newTag.trim().toLowerCase());
    setNewTag("");
  };

  return (
    <>
      <TabHead title="Collections & tags">
        Manage library organization without leaving the settings panel.
      </TabHead>

      <Block icon="music" title="Collections" meta={<Chip>{org.collections.length}</Chip>}>
        <div className="v8d-set__create">
          <TextField
            size="sm"
            value={newCollection}
            placeholder="Collection name"
            aria-label="Collection name"
            onChange={(event) => setNewCollection(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") createCollection();
            }}
          />
          <Button
            size="sm"
            variant="solid"
            icon={<Icon name="plus" size={13} />}
            disabled={!newCollection.trim()}
            onClick={createCollection}
          >
            Create
          </Button>
        </div>
        <div className="v8d-set__rows">
          {org.collections.length === 0 ? (
            <p className="v8d-set__empty">No collections yet.</p>
          ) : (
            org.collections.map((collection) => {
              const editing = renaming?.id === collection.id;
              return (
                <div
                  key={collection.id}
                  className="v8d-set__item"
                  data-asking={deleting === collection.id || converting === collection.id}
                >
                  <Icon
                    name={collection.smart ? "search" : "music"}
                    size={15}
                    className="v8d-set__itemicon"
                  />
                  {editing ? (
                    <TextField
                      size="sm"
                      autoFocus
                      style={{ flex: 1 }}
                      value={renaming.draft}
                      aria-label={`Rename ${collection.name}`}
                      onChange={(event) => setRenaming({ id: collection.id, draft: event.target.value })}
                      onBlur={() => setRenaming(null)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && renaming.draft.trim()) {
                          org.collection.rename(collection.id, renaming.draft.trim());
                          setRenaming(null);
                        }
                        if (event.key === "Escape") {
                          event.stopPropagation();
                          setRenaming(null);
                        }
                      }}
                    />
                  ) : (
                    <span className="v8d-set__itemname">
                      {collection.name}
                      {collection.smart ? <span className="v8d-set__pill">Smart</span> : null}
                    </span>
                  )}
                  <span className="v8d-set__count">{collection.count}</span>
                  {converting === collection.id ? (
                    <ConfirmInline
                      verb="Make regular"
                      destructive={false}
                      onCancel={() => setConverting(null)}
                      onConfirm={() => {
                        org.collection.convert(collection.id);
                        setConverting(null);
                      }}
                    />
                  ) : deleting === collection.id ? null : (
                    <span className="v8d-set__acts">
                      {collection.smart ? (
                        <IconButton
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`Convert ${collection.name} to a regular collection`}
                          title="Convert to a regular collection"
                          icon={<Icon name="music" size={13} />}
                          onClick={() => setConverting(collection.id)}
                        />
                      ) : null}
                      <IconButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Rename ${collection.name}`}
                        title="Rename"
                        icon={<PencilMark />}
                        onClick={() => setRenaming({ id: collection.id, draft: collection.name })}
                      />
                    </span>
                  )}
                  {converting === collection.id ? null : (
                    <Remove
                      label={`Delete collection ${collection.name}`}
                      verb="Delete"
                      asking={deleting === collection.id}
                      onAsk={() => setDeleting(collection.id)}
                      onCancel={() => setDeleting(null)}
                      onConfirm={() => {
                        org.collection.remove(collection.id);
                        setDeleting(null);
                      }}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      </Block>

      <Block icon="tag" title="Tags" meta={<Chip>{org.tags.length}</Chip>}>
        <div className="v8d-set__create">
          <TextField
            size="sm"
            value={newTag}
            placeholder="New tag name"
            aria-label="New tag name"
            onChange={(event) => setNewTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") createTag();
            }}
          />
          <Button
            size="sm"
            variant="solid"
            icon={<Icon name="plus" size={13} />}
            disabled={!newTag.trim()}
            onClick={createTag}
          >
            Create
          </Button>
        </div>
        <div className="v8d-set__rows">
          {org.tags.length === 0 ? (
            <p className="v8d-set__empty">No tags yet.</p>
          ) : (
            org.tags.map((tag) => (
              <div key={tag.id} className="v8d-set__item" data-asking={deleting === tag.id}>
                <span
                  style={{
                    width: 6,
                    height: 6,
                    flex: "none",
                    borderRadius: 2,
                    background: tag.color ?? "transparent",
                    boxShadow: tag.color ? undefined : "inset 0 0 0 1px var(--dl-edge-strong)",
                  }}
                  aria-hidden
                />
                <span className="v8d-set__itemname">{tag.name}</span>
                <span className="v8d-set__count">{tag.count}</span>
                <Remove
                  label={`Delete tag ${tag.name}`}
                  verb="Delete"
                  asking={deleting === tag.id}
                  onAsk={() => setDeleting(tag.id)}
                  onCancel={() => setDeleting(null)}
                  onConfirm={() => {
                    org.tag.remove(tag.id);
                    setDeleting(null);
                  }}
                />
              </div>
            ))
          )}
        </div>
      </Block>
    </>
  );
}

// --- Dialog -----------------------------------------------------------------

export function SettingsDialog({
  section,
  onSection,
  onClose,
  extensions,
  onEnable,
  onApprove,
  onSetting,
  onResetExt,
  removeDefault,
  onRemoveDefault,
  zoom,
  onZoom,
  bindings,
  onBindings,
  org,
  roots: initialRoots,
  onAddRoot,
  onRemoveRoot,
  scan,
  version,
  scanning,
  onScan,
  onNotify,
}: {
  section: Section;
  onSection: (next: Section) => void;
  onClose: () => void;
  extensions: Extension[];
  onEnable: (id: string, on: boolean) => void;
  onApprove: (id: string) => void;
  onSetting: (id: string, settingId: string, value: boolean | string | number) => void;
  onResetExt: (id: string) => void;
  removeDefault: "library" | "disk";
  onRemoveDefault: (next: "library" | "disk") => void;
  zoom: number;
  onZoom: (next: number) => void;
  bindings: Bindings;
  onBindings: (next: Bindings) => void;
  org: Organize;
  /** The real library roots, read from `/api/settings`. */
  roots: string[];
  onAddRoot: (path: string) => void;
  onRemoveRoot: (path: string) => void;
  scan: ScanSnapshot;
  version: string;
  scanning: boolean;
  onScan: () => void;
  onNotify: (text: string, tone?: "danger") => void;
}) {
  const closeRef = useRef<HTMLDivElement>(null);
  const [roots, setRoots] = useState<string[]>(initialRoots);
  const [rootDraft, setRootDraft] = useState("");
  const [validation, setValidation] = useState<{ ok: boolean; text: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [capturing, setCapturing] = useState<ShortcutAction | null>(null);
  const [conflict, setConflict] = useState<ShortcutAction | null>(null);
  const [checking, setChecking] = useState(false);

  // The roots arrive from `/api/settings`; stay in step when they reload.
  useEffect(() => {
    setRoots(initialRoots);
  }, [initialRoots]);

  // The panel takes the focus, so the first ring on screen is not the close X.
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !capturing) {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, capturing]);

  // Rebinding: the next key press becomes the binding unless it is reserved or
  // already taken ("That key is already assigned").
  useEffect(() => {
    if (!capturing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setCapturing(null);
        return;
      }
      if (RESERVED.includes(event.key)) return;
      const key =
        event.key === " " ? "Space" : event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const taken = (Object.keys(bindings) as ShortcutAction[]).find(
        (action) => action !== capturing && bindings[action] === key,
      );
      if (taken) {
        setConflict(capturing);
        return;
      }
      onBindings({ ...bindings, [capturing]: key });
      setConflict(null);
      setCapturing(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [capturing, bindings, onBindings]);

  const addRoot = () => {
    const path = rootDraft.trim();
    if (!path) {
      setValidation({ ok: false, text: "Enter a folder path first." });
      return;
    }
    if (!/^([a-z]:[\\/]|\/)/i.test(path)) {
      setValidation({ ok: false, text: "Choose a valid library folder" });
      return;
    }
    setRoots((current) => [...current, path]);
    onAddRoot(path);
    setRootDraft("");
    setValidation({ ok: true, text: "Path verified" });
    onNotify("Library folder added");
  };

  return (
    <div
      className="v8d-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={closeRef}
        tabIndex={-1}
        className="v8d-set"
        role="dialog"
        aria-modal="true"
        aria-labelledby="v8d-set-title"
      >
        <header className="v8d-set__head">
          <div className="v8d-set__title">
            <h2 id="v8d-set-title">
              <Icon name="gear" size={17} />
              Settings
            </h2>
            <p>v{version || APP_VERSION} · Foleyard Core</p>
          </div>
          <span className="v8d-set__status" role="status">
            <i data-live={scanning ? "true" : undefined} aria-hidden />
            {scanning ? "Reading metadata" : "Service Online"}
          </span>
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label="Close settings"
            title="Close settings"
            icon={<Icon name="x" size={13} />}
            onClick={onClose}
          />
        </header>

        <nav className="v8d-set__tabs" role="tablist" aria-label="Settings sections">
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              onClick={() => onSection(item.id)}
            >
              <GlyphMark name={item.icon} />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="v8d-set__body" role="tabpanel">
          {section === "library" ? (
            <>
              <TabHead title="Library location">
                The primary folder where your audio samples are stored.
              </TabHead>
              <Block
                icon="folder"
                title="Library folders"
                meta={
                  <span className="v8d-set__state" data-tone={roots.length ? "success" : "danger"}>
                    {roots.length ? "Configured" : "Required"}
                  </span>
                }
              >
                <TextField
                  className="v8d-set__wide"
                  size="sm"
                  mono
                  value={rootDraft}
                  placeholder="e.g. C:\Samples or /Volumes/Audio"
                  aria-label="Library folder"
                  invalid={validation ? !validation.ok : undefined}
                  onChange={(event) => {
                    setRootDraft(event.target.value);
                    setValidation(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") addRoot();
                  }}
                />
                <p className="v8d-set__note">
                  Enter an absolute folder path that the Foleyard server can read.
                </p>
                <div className="v8d-set__rows">
                  {roots.length === 0 ? (
                    <p className="v8d-set__empty">No library folders added.</p>
                  ) : (
                    roots.map((root) => (
                      <div key={root} className="v8d-set__item" data-asking={removing === root}>
                        <Icon name="folder" size={15} className="v8d-set__itemicon" />
                        <span className="v8d-set__itemname" style={{ fontFamily: "var(--dl-mono)" }}>
                          {root}
                        </span>
                        <Remove
                          label={`Remove library folder ${root}`}
                          verb="Remove"
                          asking={removing === root}
                          onAsk={() => setRemoving(root)}
                          onCancel={() => setRemoving(null)}
                          onConfirm={() => {
                            setRoots((current) => current.filter((item) => item !== root));
                            onRemoveRoot(root);
                            setRemoving(null);
                          }}
                        />
                      </div>
                    ))
                  )}
                </div>
                {validation ? (
                  <p className="v8d-set__validation" data-ok={validation.ok ? "true" : undefined}>
                    {validation.ok ? validation.text : `Invalid folder · ${validation.text}`}
                  </p>
                ) : null}
                <div className="v8d-set__foot">
                  <p className="v8d-set__note">Add every folder you want included in scans.</p>
                  <Button
                    size="sm"
                    variant="solid"
                    icon={<Icon name="plus" size={13} />}
                    disabled={!rootDraft.trim() || roots.includes(rootDraft.trim())}
                    onClick={addRoot}
                  >
                    Add Folder
                  </Button>
                </div>
              </Block>

              <div className="v8d-set__divider" aria-hidden />

              <TabHead title="Scan & index">
                Synchronize your database with the local filesystem.
              </TabHead>
              <Block
                icon="rescan"
                title="Library sync"
                spin={scanning}
                meta={
                  <Button
                    size="sm"
                    variant={scanning ? "ghost" : "solid"}
                    icon={<Icon name="bolt" size={13} />}
                    disabled={scanning || roots.length === 0}
                    onClick={onScan}
                  >
                    {scanning ? "Scanning..." : "Start Full Scan"}
                  </Button>
                }
              >
                <p className="v8d-set__note">Refreshes metadata and discovers new files.</p>
                <dl className="v8d-set__grid">
                  {[
                    ["Phase", scanning ? "Reading metadata" : "Idle"],
                    ["Discovered", scan.discovered.toLocaleString()],
                    ["Indexed", scan.indexed.toLocaleString()],
                    ["Metadata", scan.metadata.toLocaleString()],
                    ["Added", scan.added.toLocaleString()],
                    ["Removed", scan.removed.toLocaleString()],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </Block>
            </>
          ) : null}

          {section === "metadata" ? <MetadataTab org={org} /> : null}

          {section === "extensions" ? (
            <>
              <TabHead title="Extension management">
                Enable or disable workflow tools, review permissions, and change extension settings.
              </TabHead>
              {extensions.map((ext) => (
                <ExtensionSection
                  key={ext.id}
                  ext={ext}
                  onEnable={(on) => onEnable(ext.id, on)}
                  onApprove={() => onApprove(ext.id)}
                  onSetting={(settingId, value) => onSetting(ext.id, settingId, value)}
                  onReset={() => onResetExt(ext.id)}
                />
              ))}
            </>
          ) : null}

          {section === "appearance" ? (
            <>
              <TabHead title="Appearance">Customize how Foleyard looks on your display.</TabHead>
              <Block icon="monitor" title="Interface zoom" meta={<Chip>{zoom}%</Chip>}>
                <p className="v8d-set__note">Scale the entire UI. Useful for high-DPI screens.</p>
                <DotSlider
                  value={zoom}
                  onChange={onZoom}
                  min={50}
                  max={200}
                  step={5}
                  height={16}
                  color="slate"
                  aria-label="Interface zoom"
                />
                <div className="v8d-set__marks" aria-hidden>
                  <span>50%</span>
                  <span>100%</span>
                  <span>200%</span>
                </div>
                <div>
                  <Button size="sm" disabled={zoom === 100} onClick={() => onZoom(100)}>
                    Reset to Default
                  </Button>
                </div>
              </Block>
            </>
          ) : null}

          {section === "customisation" ? (
            <>
              <TabHead title="Customisation">
                Keyboard shortcuts and destructive-action defaults. Changes apply immediately.
              </TabHead>
              <Block
                icon="keys"
                title="Keyboard shortcuts"
                meta={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      onBindings({ ...DEFAULT_SHORTCUTS });
                      setConflict(null);
                    }}
                  >
                    Reset to defaults
                  </Button>
                }
              >
                <p className="v8d-set__note">
                  Select a shortcut, then press a new key. Shortcuts apply immediately and are kept
                  on this device.
                </p>
                <div className="v8d-set__rows">
                  {(Object.keys(SHORTCUT_LABELS) as ShortcutAction[]).map((action) => (
                    <SettingRow key={action} label={SHORTCUT_LABELS[action]}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        {conflict === action ? (
                          <span className="v8d-set__validation">That key is already assigned</span>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="v8d-set__key"
                          data-capturing={capturing === action ? "true" : undefined}
                          onClick={() => {
                            setConflict(null);
                            setCapturing(action);
                          }}
                        >
                          {capturing === action ? "Press a key" : <Kbd>{bindings[action]}</Kbd>}
                        </Button>
                      </span>
                    </SettingRow>
                  ))}
                </div>
              </Block>

              <Block icon="trash" title="Remove default">
                <p className="v8d-set__note">
                  Choose which remove behavior the bulk bar confirms with. You can still pick the
                  other option in the confirm dialog.
                </p>
                <div className="v8d-set__choices" role="radiogroup" aria-label="Default remove behavior">
                  {(
                    [
                      [
                        "library",
                        "Remove from library",
                        "Sounds no longer appear in Foleyard. Your files on disk are untouched.",
                      ],
                      [
                        "disk",
                        "Delete from disk",
                        "Permanently delete sounds from disk. This cannot be undone.",
                      ],
                    ] as const
                  ).map(([value, title, body]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={removeDefault === value}
                      data-tone={value === "disk" ? "danger" : undefined}
                      className="v8d-set__choice"
                      onClick={() => onRemoveDefault(value)}
                    >
                      <b className="v8d-set__choicetitle">{title}</b>
                      <span className="v8d-set__choicebody">{body}</span>
                    </button>
                  ))}
                </div>
              </Block>
            </>
          ) : null}

          {section === "about" ? (
            <>
              <TabHead title="About">Version info, updates, and help.</TabHead>
              <Card variant="inset" className="v8d-set__identity">
                <span className="v8d-set__identitytile" aria-hidden>
                  <Icon name="box" size={19} />
                </span>
                <span className="v8d-set__identitytext">
                  <b>Foleyard</b>
                  <span>Local-first sound library</span>
                </span>
                <Chip>v{version || APP_VERSION}</Chip>
                <Chip>Desktop Core</Chip>
              </Card>
              <p className="v8d-set__bodytext">
                Foleyard is an open-source sound library. It indexes local audio so you can search
                and organize it.
              </p>
              <div className="v8d-set__actions">
                <Button
                  size="sm"
                  loading={checking}
                  disabled={checking}
                  icon={checking ? undefined : <Icon name="download" size={13} />}
                  onClick={() => {
                    setChecking(true);
                    window.setTimeout(() => {
                      setChecking(false);
                      onNotify("Update checks are only available in the desktop app", "danger");
                    }, 600);
                  }}
                >
                  {checking ? "Checking for updates..." : "Check for Updates"}
                </Button>
                <Button size="sm" icon={<Icon name="arrow-up-right" size={13} />}>
                  Documentation
                </Button>
                <Button
                  size="sm"
                  icon={<Icon name="document" size={13} />}
                  onClick={() =>
                    onNotify("Runtime info exported. See docs/runtime.md for docs IDs.")
                  }
                >
                  Export runtime info
                </Button>
                <Button size="sm" icon={<Icon name="globe" size={13} />}>
                  GitHub
                </Button>
              </div>
              <footer className="v8d-set__foottext">
                <p>© 2026 Foleyard Contributors</p>
                <p>MIT Licensed · Built with Next.js, Electron &amp; SQLite</p>
              </footer>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
