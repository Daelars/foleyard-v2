"use client";

// PROTOTYPE ONLY — `/p/foleyard/v9-1-settings`.
//
// v8's default shell, held exactly, re-drawn in dotlight:
//
//   column     the inbox column, its places and its extension shelves
//   transport  the tone-clip deck floating over the library
//   file pane  the mixed dossier, on the right
//   confirm    the row's own line carries the yes (`confirm.tsx`)
//
// Same hooks, fixtures, copy, keys and URL states as v8-redesign. Only the
// presentation is new: every control, row, glyph and meter below comes from
// the vendored dotlight package in `@/components/dotlight`.
//
// URL states: `?settings=<section>`, `?shelves=all` (every shelf open),
// `?organize=tags|collections`, `?first-run` (no folder yet), `?picked=3`,
// `?browse` / `?browse=ingest` (folder browsing), `?pack` (Make Pack),
// `?drop` (Drop Rules preview).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

import type { Density } from "../v3-redesign/components/library-table";
import { LibraryTable, sortAssets, type Browse, type DirEntry, type Sort } from "./library-table";
import { OrganizeView, useOrganize, type OrganizeTab } from "./organize";
import { tagColourMap } from "./tag-colour";
import { BulkBar, DirMenu, RowMenu, Toast, type RemoveFrom, type ToastState } from "./bulk";
import { FirstRun } from "./first-run";
import { DropRulesPreview, MakePackDialog, type PackSource } from "./flows";
import { ROOTS } from "../v3-redesign/fixtures";
import { filterAssets } from "../v3-redesign/components/library-sidebar";
import { ASSETS, assetById, type Asset } from "../v3-redesign/fixtures";
import { isFavorite, isOnShelf, tagsFor, useInbox } from "../v3-redesign/use-inbox";
import { usePlayback } from "../v3-redesign/use-playback";
import { useWorkbench } from "../v4-redesign/dossier/workbench";
import type { Similar } from "../v4-redesign/dossier/data";
import { useTagRun, type TagFile } from "../sidebar/auto-tag/tag-model";
import {
  DEVICES,
  replaceDevices,
  useAudition,
  type TransportMode,
} from "../v6-redesign/transport/kit";
import { EXTENSIONS, approved, type Extension } from "../v8-redesign/extensions";
import { Dossier } from "./dossier";
import { TagPane } from "./tag-pane";
import { CommandPalette, type Command } from "./panes";
import {
  DEFAULT_SHORTCUTS,
  SettingsDialog,
  isSection,
  type Bindings,
  type Section,
} from "./settings";
import { Column } from "./inbox";
import { assetsFor, labelOf, type Main } from "./sidebar";
import { Transport } from "./transport";

const MIN_WIDTH = 208;
const MAX_WIDTH = 380;
const STEP = 16;

const clampWidth = (value: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value));

export default function V8DotlightPage() {
  const api = useInbox();
  const run = useTagRun();
  const playback = usePlayback();
  const audition = useAudition();
  // The transport's rate and file-loop chips drive the real element, not
  // just the chip. Region looping stays the workbench's job.
  const transportAudition = useMemo(
    () => ({
      ...audition,
      setRate: (value: number) => {
        audition.setRate(value);
        playback.setRate(value);
      },
      setLoop: (value: Parameters<typeof audition.setLoop>[0]) => {
        audition.setLoop(value);
        playback.setLoop(value);
      },
      setGain: (value: number) => {
        audition.setGain(value);
        playback.setGain(value);
      },
      setDevice: (value: string) => {
        audition.setDevice(value);
        playback.setSink(value === "default" ? "" : value);
      },
      setNormalised: (value: boolean) => {
        audition.setNormalised(value);
        if (!value) {
          playback.setGain(audition.gainDb);
          return;
        }
        const id = transportAsset?.id;
        if (!id) return;
        const apply = async (attempt = 0) => {
          try {
            const res = await fetch(`/api/analysis?id=${encodeURIComponent(id)}`);
            const data = (await res.json()) as {
              analysis?: { integratedLufs?: number };
            };
            const lufs = data.analysis?.integratedLufs;
            if (typeof lufs === "number") {
              playback.setGain(-23 - lufs);
              return;
            }
            if (res.status === 202 && attempt < 4) {
              window.setTimeout(() => void apply(attempt + 1), 1200);
            }
          } catch {
            // Analysis is a nicety; the manual gain still works.
          }
        };
        void apply();
      },
    }),
    [audition, playback],
  );

  const [scope, setScope] = useState("all");
  const [main, setMain] = useState<Main>("library");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // What the player has loaded. Closing the file pane clears the selection but
  // must not blank the player: the transport keeps the last sound it had.
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [density, setDensity] = useState<Density>("comfortable");
  const [mode, setMode] = useState<TransportMode>("full");

  const [extensions, setExtensions] = useState<Extension[]>(EXTENSIONS);
  const [allOpen, setAllOpen] = useState(false);
  const [settings, setSettings] = useState<{ section: Section; ext: string | null } | null>(null);
  const [palette, setPalette] = useState(false);

  const org = useOrganize(api);
  // Tag colours live in Organize; the table reads the same map, so a tag is one
  // colour on every surface (and neutral until someone gives it one).
  const tagColours = useMemo(() => tagColourMap(org.tags), [org.tags]);
  const [organizeTab, setOrganizeTab] = useState<OrganizeTab>("tags");
  const [sort, setSort] = useState<Sort>({ key: "filename", dir: "asc" });
  const [picked, setPicked] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const [removed, setRemoved] = useState<string[]>([]);
  // One file the last scan could not find: the app soft-removes it and hides
  // it unless removed files are shown (`showRemoved`).
  const [missing] = useState<string[]>([]);
  const [showRemoved, setShowRemoved] = useState(false);
  const [removeFrom, setRemoveFrom] = useState<RemoveFrom>("library");
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [firstRun, setFirstRun] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [bindings, setBindings] = useState<Bindings>({ ...DEFAULT_SHORTCUTS });
  // Folder browsing: null is the Library level (its roots); otherwise
  // `rootId` or `rootId/dir/sub`.
  const [browsing, setBrowsing] = useState(false);
  const [folderKey, setFolderKey] = useState<string | null>(null);
  const [dirMenu, setDirMenu] = useState<{ key: string; x: number; y: number } | null>(null);
  const [pack, setPack] = useState<PackSource | null>(null);
  const [dropIds, setDropIds] = useState<string[] | null>(null);

  // The fixture ids in the first paint stop existing once the live library
  // lands. Pick the first real sound once, and never again: closing the pane
  // or changing scope must not resurrect a selection.
  const livePicked = useRef(false);
  useEffect(() => {
    if (livePicked.current) return;
    if (api.liveVersion === 0 || api.assets.length === 0) return;
    livePicked.current = true;
    const first = api.assets[0].id;
    setSelectedId(first);
    setLoadedId(first);
  }, [api.assets, api.liveVersion]);

  // Scope and search are answered by the server, not by the first page.
  const firstScope = useRef(true);
  const loadScope = api.loadScope;
  useEffect(() => {
    if (firstScope.current) {
      firstScope.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void loadScope(scope, query);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [scope, query, loadScope]);

  // Real outputs: replace the fixture list with the browser's own devices.
  const [devicesReady, setDevicesReady] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    void media
      .enumerateDevices()
      .then((list) => {
        if (cancelled) return;
        const outputs = list.filter((device) => device.kind === "audiooutput");
        if (outputs.length === 0) return;
        replaceDevices(
          outputs.map((device, index) => ({
            id: device.deviceId || `output-${index}`,
            name: device.label || `Output ${index + 1}`,
            sub: index === 0 ? "Default device" : "Audio output",
          })),
        );
        setDevicesReady((version) => version + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (DEVICES.length === 0) return;
    if (!DEVICES.some((device) => device.id === audition.device)) {
      audition.setDevice(DEVICES[0].id);
    }
  }, [devicesReady, audition.device, audition.setDevice]);

  const notify = useCallback(
    (text: string, tone?: "danger", undo?: () => void) =>
      setToast({ id: Date.now(), text, tone, undo }),
    [],
  );
  const clearToast = useCallback(() => setToast(null), []);

  const openOrganize = useCallback((tab: OrganizeTab) => {
    setOrganizeTab(tab);
    setMain("organize");
    setPalette(false);
  }, []);

  const [width, setWidth] = useState(256);
  const [dragging, setDragging] = useState(false);
  const grab = useRef<{ x: number; width: number } | null>(null);

  // --- URL states the viewer lists -----------------------------------------
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const section = params.get("settings");
    if (isSection(section)) setSettings({ section, ext: params.get("ext") });
    if (params.get("shelves") === "all") setAllOpen(true);
    const tab = params.get("organize");
    if (tab === "tags" || tab === "collections") openOrganize(tab);
    if (params.has("first-run")) {
      setFirstRun(true);
      setSelectedId(null);
    }
    if (params.has("browse")) {
      setBrowsing(true);
      setSelectedId(null);
      const at = params.get("browse");
      if (at) setFolderKey(at);
    }
    if (params.has("pack")) setPack("shelf");
    if (params.has("drop")) setDropIds(ASSETS.slice(0, 4).map((item) => item.id));
    const count = Number(params.get("picked"));
    if (count > 0) {
      setSelectedId(null);
      setPicked(ASSETS.slice(0, count).map((item) => item.id));
    }
  }, [openOrganize]);

  const openSettings = useCallback((section: Section = "library", ext: string | null = null) => {
    setPalette(false);
    setSettings({ section, ext });
  }, []);
  const closeSettings = useCallback(() => setSettings(null), []);

  // --- Library -------------------------------------------------------------
  const asset = selectedId ? (assetById(selectedId) as Asset | undefined) : undefined;
  // The region belongs to the file in the player: the one open in the pane,
  // or, with the pane closed, the one the transport still holds.
  const workAsset = asset ?? (loadedId ? assetById(loadedId) : undefined) ?? ASSETS[0] ?? null;
  const work = useWorkbench(workAsset);

  // The runtime catalog supplies the real enabled/approved state; the
  // fixture keeps the descriptions, icons and settings controls.
  useEffect(() => {
    if (api.liveExtensions.length === 0) return;
    setExtensions((current) =>
      current.map((ext) => {
        const live = api.liveExtensions.find(
          (candidate) => candidate.id === ext.id || candidate.id === `${ext.id}-v2`,
        );
        if (!live) return ext;
        const declared = live.declaredPermissions.split(/[\s,]+/).filter(Boolean);
        const effective = live.effectivePermissions.split(/[\s,]+/).filter(Boolean);
        const values = api.liveExtensionSettings[live.id] ?? {};
        return {
          ...ext,
          name: live.name || ext.name,
          enabled: live.enabled,
          permissions: declared.length > 0 ? declared : ext.permissions,
          granted: effective,
          settings: ext.settings.map((setting) => {
            const value = values[setting.id];
            return value === undefined
              ? setting
              : ({ ...setting, value } as typeof setting);
          }),
        };
      }),
    );
  }, [api.liveExtensions, api.liveExtensionSettings]);

  // The pane's in/out points are the region loop's bounds.
  const setRegion = playback.setRegion;
  useEffect(() => {
    if (!workAsset) return;
    setRegion(workAsset.id, work.inPoint, work.outPoint);
  }, [workAsset?.id, work.inPoint, work.outPoint, setRegion]);

  const viewAssets = useMemo(() => {
    const scoped = assetsFor(api.assets, api.mods, scope).filter(
      (candidate) =>
        !removed.includes(candidate.id) && (showRemoved || !missing.includes(candidate.id)),
    );
    const needle = query.trim().toLowerCase();
    const found = needle
      ? scoped.filter((candidate) =>
          [
            candidate.filename,
            candidate.folder,
            ...tagsFor(candidate, api.mods[candidate.id]).map((tag) => tag.name),
          ]
            .join(" ")
            .toLowerCase()
            .includes(needle),
        )
      : scoped;
    return sortAssets(found, sort);
  }, [api.assets, api.mods, scope, query, removed, missing, showRemoved, sort]);

  // --- Folder browsing -----------------------------------------------------
  // Folders are read out of the paths files already state (`asset.folder`
  // starts with its root's name), the way `browse-repository.ts` derives
  // directories rather than storing them.
  const folderView = browsing && scope === "all" && !query.trim();
  const folders = useMemo(() => {
    const live = api.assets.filter(
      (item) => !removed.includes(item.id) && (showRemoved || !missing.includes(item.id)),
    );
    const library = { label: "Library", key: null as string | null };
    if (!folderKey) {
      return {
        crumbs: [library],
        dirs: ROOTS.map((root) => ({
          key: root.id,
          name: root.name,
          count: live.filter((item) => item.rootId === root.id).length,
        })),
        files: [] as Asset[],
      };
    }
    const [rootId, ...rest] = folderKey.split("/");
    const root = ROOTS.find((item) => item.id === rootId);
    if (!root) return { crumbs: [library], dirs: [] as DirEntry[], files: [] as Asset[] };
    const prefix = [root.name, ...rest].join("/");
    const children = new Map<string, number>();
    const files: Asset[] = [];
    for (const item of live) {
      if (item.rootId !== rootId) continue;
      if (item.folder === prefix) files.push(item);
      else if (item.folder.startsWith(`${prefix}/`)) {
        const next = item.folder.slice(prefix.length + 1).split("/")[0];
        children.set(next, (children.get(next) ?? 0) + 1);
      }
    }
    return {
      crumbs: [
        library,
        { label: root.name, key: rootId },
        ...rest.map((part, index) => ({
          label: part,
          key: [rootId, ...rest.slice(0, index + 1)].join("/"),
        })),
      ],
      dirs: [...children.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, count]) => ({ key: `${folderKey}/${name}`, name, count })),
      files: sortAssets(files, sort),
    };
  }, [api.assets, removed, missing, showRemoved, folderKey, sort]);

  const browse: Browse | undefined =
    scope === "all"
      ? {
          on: browsing,
          onToggle: () => {
            setBrowsing((on) => !on);
            setFolderKey(null);
          },
          crumbs: folders.crumbs,
          dirs: folders.dirs,
          onOpen: setFolderKey,
          onBack: () => setFolderKey(folders.crumbs[folders.crumbs.length - 2]?.key ?? null),
          onDirMenu: (key, x, y) => setDirMenu({ key, x, y }),
        }
      : undefined;

  const tableAssets = folderView ? folders.files : viewAssets;
  const tableTitle = folderView ? folders.crumbs[folders.crumbs.length - 1].label : labelOf(scope);

  const pick = (id: string, how: "toggle" | "range") => {
    if (how === "range" && anchor.current) {
      const ids = tableAssets.map((item) => item.id);
      const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((x, y) => x - y);
      if (a >= 0) setPicked(ids.slice(a, b + 1));
      return;
    }
    anchor.current = id;
    setPicked((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const removeFiles = (ids: string[]) => {
    setRemoved((current) => [...current, ...ids]);
    setPicked([]);
    if (selectedId && ids.includes(selectedId)) setSelectedId(null);
    notify(
      removeFrom === "disk"
        ? `Deleted ${ids.length} from disk`
        : `Removed ${ids.length} from the library`,
      undefined,
      removeFrom === "disk"
        ? undefined
        : () => setRemoved((current) => current.filter((id) => !ids.includes(id))),
    );
  };

  const step = (delta: number) => {
    if (tableAssets.length === 0) return;
    const index = tableAssets.findIndex((item) => item.id === selectedId);
    const next = tableAssets[(index + delta + tableAssets.length) % tableAssets.length];
    setMain("library");
    setSelectedId(next.id);
  };

  const tags = asset ? tagsFor(asset, api.mods[asset.id]) : [];
  const suggestions = asset
    ? asset.suggestions.filter((name) => !tags.some((tag) => tag.name === name))
    : [];
  const similar: Similar[] = asset
    ? asset.neighbors
        .flatMap((neighbor) => {
          const other = assetById(neighbor.assetId);
          return other ? [{ asset: other, score: neighbor.score, note: neighbor.note }] : [];
        })
        .sort((a, b) => b.score - a.score)
    : [];
  const collections = asset
    ? api.mods[asset.id]?.collection
      ? [api.mods[asset.id].collection as string]
      : asset.collections
    : [];

  // --- Playback ------------------------------------------------------------
  const focused = main === "tag" ? (run.focus?.asset ?? null) : asset;
  const transportAsset = focused ?? (loadedId ? (assetById(loadedId) ?? null) : null);
  useEffect(() => {
    if (focused) setLoadedId(focused.id);
  }, [focused]);
  const { load } = playback;
  const transportId = transportAsset?.id ?? null;
  const transportSeconds = transportAsset?.durationSec ?? 0;
  useEffect(() => {
    if (transportId) load(transportId, transportSeconds);
  }, [transportId, transportSeconds, load]);

  const onAsset = useCallback((id: string) => {
    setMain("library");
    setSelectedId(id);
  }, []);

  const audit = (target: Asset) => {
    if (playback.id !== target.id) load(target.id, target.durationSec);
    playback.toggle();
  };

  const seek = (fraction: number) => {
    if (!transportAsset) return;
    if (playback.id !== transportAsset.id) load(transportAsset.id, transportAsset.durationSec);
    playback.seek(fraction);
  };

  // --- Extensions ----------------------------------------------------------
  const setEnabled = (id: string, on: boolean) => {
    setExtensions((current) =>
      current.map((ext) => (ext.id === id ? { ...ext, enabled: on } : ext)),
    );
    void fetch(`/api/extensions-v2/extensions/${id}-v2`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: on }),
    }).catch(() => {});
  };

  const setExtSetting = (id: string, settingId: string, value: boolean | string | number) => {
    setExtensions((current) =>
      current.map((ext) =>
        ext.id === id
          ? {
              ...ext,
              settings: ext.settings.map((setting) =>
                setting.id === settingId ? ({ ...setting, value } as typeof setting) : setting,
              ),
            }
          : ext,
      ),
    );
    void fetch(`/api/extensions-v2/settings/${id}-v2/${settingId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    }).catch(() => {});
  };

  // "Approve all" grants every declared permission (POST approvals).
  const approveExt = (id: string) => {
    setExtensions((current) =>
      current.map((ext) => (ext.id === id ? { ...ext, granted: [...ext.permissions] } : ext)),
    );
    const runtime = api.liveExtensions.find(
      (candidate) => candidate.id === id || candidate.id === `${id}-v2`,
    );
    const permissions = runtime?.declaredPermissions.split(/[\s,]+/).filter(Boolean) ?? [];
    if (runtime && permissions.length > 0) {
      void fetch(`/api/extensions-v2/extensions/${runtime.id}/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions }),
      }).catch(() => {});
    }
    notify(`${extensions.find((ext) => ext.id === id)?.name ?? "Extension"} approved`);
  };

  const resetExt = (id: string) => {
    setExtensions((current) =>
      current.map((ext) =>
        ext.id === id
          ? {
              ...ext,
              settings: ext.settings.map(
                (setting) => ({ ...setting, value: setting.defaultValue }) as typeof setting,
              ),
            }
          : ext,
      ),
    );
    void fetch(`/api/extensions-v2/settings/${id}-v2/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => {});
  };

  const extSetting = (extId: string, settingId: string) =>
    extensions.find((ext) => ext.id === extId)?.settings.find((setting) => setting.id === settingId)
      ?.value;

  const scan = api.runs.find((item) => item.seed.id === "scan-43");
  const scanning = api.liveScanning;
  const shelfCount = filterAssets(api.assets, api.mods, "shelf").length;

  // --- Commands ------------------------------------------------------------
  const commands: Command[] = [
    { id: "settings", name: "Open settings", kbd: "Ctrl+,", run: () => openSettings() },
    { id: "extensions", name: "Manage extensions", run: () => openSettings("extensions") },
    { id: "add-folder", name: "Add folder to library", run: () => openSettings("library") },
    {
      id: "browse",
      name: browsing ? "Show all files" : "Browse folders",
      run: () => {
        setScope("all");
        setMain("library");
        setBrowsing((on) => !on);
        setFolderKey(null);
      },
    },
    { id: "make-pack", name: "Make pack…", run: () => setPack(picked.length ? "selection" : "shelf") },
    {
      id: "drop-preview",
      name: "Preview drop rules",
      run: () => setDropIds(picked.length ? picked : tableAssets.slice(0, 4).map((item) => item.id)),
    },
    { id: "organize-tags", name: "Organize tags", run: () => openOrganize("tags") },
    { id: "organize-collections", name: "Organize collections", run: () => openOrganize("collections") },
    { id: "auto-tag", name: "Review Auto Tag", run: () => setMain("tag") },
    { id: "search", name: "Focus search", kbd: "/", run: () => focusSearch() },
    { id: "scan", name: "Scan library", run: () => notify("Scan started") },
    {
      id: "removed",
      name: showRemoved ? "Hide removed files" : "Show removed files",
      run: () => setShowRemoved((on) => !on),
    },
  ];

  function focusSearch() {
    setMain("library");
    window.setTimeout(
      () => document.querySelector<HTMLInputElement>('input[aria-label="Search library"]')?.focus(),
      0,
    );
  }

  // --- Keys ----------------------------------------------------------------
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    // The bindings Settings → Customisation edits (DEFAULT_SHORTCUTS: Space,
    // /, f, j, k, `,`) — none while typing.
    keyRef.current = (event: KeyboardEvent) => {
      const is = (action: keyof Bindings) =>
        bindings[action] === "Space"
          ? event.key === " "
          : event.key.toLowerCase() === bindings[action].toLowerCase();
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = Boolean(
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT"),
      );
      if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPalette((open) => !open);
        return;
      }
      if (settings || palette || typing || event.altKey || event.metaKey) return;
      if (event.ctrlKey) {
        if (event.key === ",") {
          event.preventDefault();
          openSettings();
        }
        return;
      }
      if (event.key === "Escape") {
        if (picked.length > 0) setPicked([]);
        else setSelectedId(null);
      } else if (is("open-settings")) {
        event.preventDefault();
        openSettings();
      } else if (is("focus-search")) {
        event.preventDefault();
        focusSearch();
      } else if (is("move-next") || is("move-prev")) {
        event.preventDefault();
        step(is("move-next") ? 1 : -1);
      } else if (is("toggle-favorite") && asset) {
        event.preventDefault();
        api.patchAsset(asset.id, { favorite: !isFavorite(asset, api.mods[asset.id]) });
      } else if (is("toggle-playback") && transportAsset && target?.tagName !== "BUTTON") {
        event.preventDefault();
        audit(transportAsset);
      }
    };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // --- Resize --------------------------------------------------------------
  const startDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    grab.current = { x: event.clientX, width };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!grab.current) return;
    setWidth(clampWidth(grab.current.width + (event.clientX - grab.current.x)));
  };
  const endDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!grab.current) return;
    grab.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  const resizeKeys = (event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setWidth((current) => clampWidth(current + (event.key === "ArrowLeft" ? -STEP : STEP)));
  };

  // --- Render --------------------------------------------------------------
  const isOn = (id: string) =>
    extensions.some((ext) => ext.id === id && ext.enabled && approved(ext));

  const mainPane = firstRun ? (
    <FirstRun onDone={() => setFirstRun(false)} />
  ) : main === "organize" ? (
    <OrganizeView
      org={org}
      tab={organizeTab}
      onTab={setOrganizeTab}
      onOpenCollection={(id) => {
        setScope(id.startsWith("smart:") ? id : `collection:${id}`);
        setMain("library");
        setSelectedId(null);
      }}
    />
  ) : main === "tag" ? (
    <TagPane run={run} playback={playback} onAudition={audit} mods={api.mods} tagColours={tagColours} />
  ) : (
    <div className="v8d-split" data-detail={asset ? "true" : "false"}>
      <div className="v8d-list">
        <LibraryTable
          title={tableTitle}
          assets={tableAssets}
          total={
            folderView || query.trim()
              ? tableAssets.length
              : scope === "all"
                ? api.liveTotal || tableAssets.length
                : tableAssets.length
          }
          browse={browse}
          mods={api.mods}
          query={query}
          onQuery={setQuery}
          density={density}
          onDensity={setDensity}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onAudition={(assetId) => {
            setSelectedId(assetId);
            const target = assetById(assetId);
            if (target) audit(target);
          }}
          playingId={playback.playing ? playback.id : null}
          compact={Boolean(asset)}
          sort={sort}
          onSort={setSort}
          picked={picked}
          onPick={pick}
          missing={missing}
          onMenu={(id, x, y) => setMenu({ id, x, y })}
          flagDuplicates={isOn("folder-janitor")}
          progress={
            playback.id
              ? {
                  id: playback.id,
                  fraction:
                    playback.position / Math.max(0.1, assetById(playback.id)?.durationSec ?? 1),
                }
              : null
          }
          onScrub={(id, fraction) => {
            const target = assetById(id);
            if (!target) return;
            const going = playback.playing && playback.id === id;
            setSelectedId(id);
            load(id, target.durationSec);
            playback.seek(fraction);
            if (!going) playback.toggle();
          }}
          onFavorite={(id) => {
            const target = assetById(id);
            if (target) api.patchAsset(id, { favorite: !isFavorite(target, api.mods[id]) });
          }}
          onShelf={
            isOn("sound-shelf")
              ? (id) => {
                  const target = assetById(id);
                  if (target) api.patchAsset(id, { onShelf: !isOnShelf(target, api.mods[id]) });
                }
              : undefined
          }
          tagColours={tagColours}
          onLoadMore={() => void api.loadMore()}
        />
      </div>
      {asset ? (
        <div className="v8d-detail">
          <Dossier
            asset={asset}
            collections={collections}
            tags={tags}
            suggestions={suggestions}
            similar={similar}
            playback={playback}
            work={work}
            features
            onAudition={() => audit(asset)}
            onSeek={seek}
            onAddTag={(name) =>
              api.patchAsset(asset.id, { addedTags: [{ name, origin: "manual" as const }] })
            }
            onFile={(collection) => api.patchAsset(asset.id, { collection })}
            onOpen={setSelectedId}
            onClose={() => setSelectedId(null)}
            api={api}
            run={run}
            extensions={extensions}
            missing={missing.includes(asset.id)}
            onRemove={(id) => removeFiles([id])}
            onAuditionAsset={audit}
            onMakePack={() => {
              setPicked([asset.id]);
              setPack("selection");
            }}
            onDropPreview={() => setDropIds([asset.id])}
            tagColours={tagColours}
          />
        </div>
      ) : null}
    </div>
  );

  const columnProps = {
    api,
    run,
    scope,
    main,
    extensions,
    allOpen,
    empty: firstRun,
    collections: org.collections,
    tagCount: org.tags.length,
    organizeTab,
    onOrganize: openOrganize,
    onPlace: (key: string) => {
      setScope(key);
      setMain("library");
      setSelectedId(null);
    },
    onTagFile: (file: TagFile) => {
      run.setFocusKey(file.key);
      setMain("tag");
    },
    onAsset,
    onAudition: audit,
    onSettings: (section?: string) => openSettings(isSection(section) ? section : "library"),
    onMakePack: () => setPack("shelf"),
    onDropPreview: () => setDropIds(tableAssets.slice(0, 4).map((item) => item.id)),
    tagColours,
  };

  return (
    <div className="v8d-app" style={zoom === 100 ? undefined : { zoom: zoom / 100 }}>
      <div className="v8d-row">
        <aside className="v8d-aside" style={{ width }}>
          <Column key={allOpen ? "all" : "rest"} {...columnProps} onApprove={approveExt} />
          <span
            className="v8d-resize"
            data-dragging={dragging}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={MAX_WIDTH}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={resizeKeys}
          />
        </aside>

        <div className="v8d-shell">
          <main
            className="v8d-main"
            aria-label={main === "tag" ? "Auto Tag" : main === "organize" ? "Organize" : labelOf(scope)}
          >
            {mainPane}
          </main>

          {firstRun ? null : (
            <div className="v8d-stage">
              <Toast key={toast?.id} toast={toast} onDone={clearToast} />
              {picked.length > 0 ? (
                <BulkBar
                  ids={picked}
                  api={api}
                  tagNames={org.tags.slice(0, 8).map((tag) => tag.name)}
                  removeFrom={removeFrom}
                  onRemove={removeFiles}
                  onClear={() => setPicked([])}
                  onNotify={(text) => notify(text)}
                  onMakePack={() => setPack("selection")}
                  onDropPreview={() => setDropIds(picked)}
                />
              ) : (
                <Transport
                  asset={transportAsset}
                  playback={playback}
                  audition={transportAudition}
                  work={work}
                  api={api}
                  mode={mode}
                  onMode={setMode}
                  onToggle={() => transportAsset && audit(transportAsset)}
                  onSeek={seek}
                  onOpen={onAsset}
                  workId={workAsset?.id}
                  tagColours={tagColours}
                  onStep={(delta) => {
                    if (tableAssets.length === 0) return;
                    const at = tableAssets.findIndex((item) => item.id === transportId);
                    const next =
                      tableAssets[(at + delta + tableAssets.length) % tableAssets.length];
                    const going = playback.playing;
                    // Step in place: the pane follows only if it is already open.
                    if (selectedId) setSelectedId(next.id);
                    else setLoadedId(next.id);
                    load(next.id, next.durationSec);
                    if (going) playback.toggle();
                  }}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {menu && assetById(menu.id) ? (
        <RowMenu
          asset={assetById(menu.id) as Asset}
          api={api}
          x={menu.x}
          y={menu.y}
          removeFrom={removeFrom}
          onClose={() => setMenu(null)}
          onRemove={(id) => removeFiles([id])}
          onNotify={notify}
          onMakePack={() => {
            setPicked([menu.id]);
            setPack("selection");
          }}
        />
      ) : null}

      {dirMenu ? (
        <DirMenu
          name={dirMenu.key}
          x={dirMenu.x}
          y={dirMenu.y}
          onClose={() => setDirMenu(null)}
          onScan={() => notify(`Folder Janitor is scanning ${dirMenu.key.split("/").pop()}`)}
          onNotify={notify}
        />
      ) : null}

      {pack ? (
        <MakePackDialog
          selectionCount={picked.length || (selectedId ? 1 : 0)}
          shelfCount={shelfCount}
          recentCount={6}
          initialSource={pack === "selection" && !picked.length && !selectedId ? "shelf" : pack}
          defaultFormat={String(extSetting("make-pack", "default-format") ?? "folder")}
          defaultManifest={Boolean(extSetting("make-pack", "include-manifest") ?? true)}
          defaultName={String(extSetting("make-pack", "pack-name") ?? "")}
          onClose={() => setPack(null)}
          onStart={({ name, count, format }) =>
            notify(`Packing ${count} into ${name}${format === "zip" ? ".zip" : ""}`)
          }
        />
      ) : null}

      {dropIds ? (
        <DropRulesPreview
          assets={dropIds.flatMap((id) => {
            const found = assetById(id);
            return found ? [found] : [];
          })}
          missing={missing}
          pattern={String(extSetting("drop-rules", "rename-pattern") ?? "{index}-{name}{ext}")}
          renameOnDrop={Boolean(extSetting("drop-rules", "rename-on-drop"))}
          copyOnDrop={Boolean(extSetting("drop-rules", "copy-on-drop"))}
          stagingName={String(extSetting("drop-rules", "prepared-drag-folder") ?? "")}
          onClose={() => setDropIds(null)}
          onApply={(copied) => notify(`Copied ${copied} to the drag folder`)}
        />
      ) : null}

      {settings ? (
        <SettingsDialog
          key={settings.ext ?? "settings"}
          section={settings.section}
          onSection={(next) => setSettings({ section: next, ext: null })}
          onClose={closeSettings}
          extensions={extensions}
          onEnable={setEnabled}
          onApprove={approveExt}
          onSetting={setExtSetting}
          onResetExt={resetExt}
          removeDefault={removeFrom}
          onRemoveDefault={setRemoveFrom}
          zoom={zoom}
          onZoom={setZoom}
          bindings={bindings}
          onBindings={setBindings}
          org={org}
          roots={api.liveRoots}
          onAddRoot={(path) => void api.addRoot(path)}
          onRemoveRoot={(path) => void api.removeRoot(path)}
          scan={api.liveScan}
          version={api.liveVersionName}
          scanning={scanning}
          onScan={() => void api.startScan()}
          onNotify={notify}

        />
      ) : null}

      {palette ? <CommandPalette commands={commands} onClose={() => setPalette(false)} /> : null}
    </div>
  );
}
