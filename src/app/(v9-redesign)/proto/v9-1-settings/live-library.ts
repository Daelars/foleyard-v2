"use client";

// The bridge between Foleyard's real library and the V9.1 surface's `Asset`
// shape. Everything the prototype invented is read here from the app's own
// endpoints; anything the prototype assumed (peaks, collection names) is
// filled asynchronously and the surface re-renders when it lands.

import type { Asset, AssetTag, RootId, TagOrigin } from "../v3-redesign/fixtures";

type ApiTag = {
  id: string;
  name: string;
  color: string | null;
  origin?: string;
  confidence?: number | null;
  fileCount?: number;
};

type ApiCollection = {
  id: string;
  name: string;
  color: string | null;
  isSmart: number;
  fileCount: number;
  filter?: string | null;
};

type ApiFile = {
  id: string;
  filename: string;
  path: string;
  directory: string | null;
  libraryRoot: string;
  format: string | null;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  fileSize: number | null;
  mtimeMs: number | null;
  isFavorite: boolean;
  tags: ApiTag[];
  collections?: ApiCollection[];
};

export type LiveLibrary = {
  assets: Asset[];
  collections: ApiCollection[];
  tags: ApiTag[];
  total: number;
  version: number;
};

const FORMATS = new Set(["WAV", "FLAC", "MP3", "AIFF", "OGG"]);

/** Peaks outlive a scope swap. Without this every navigation re-decodes the
 *  same 120 files even though their waveforms are already in memory. */
const peakCache = new Map<string, number[]>();

export function cachedPeaks(fileId: string): number[] | undefined {
  return peakCache.get(fileId);
}

const ORIGINS = new Set<TagOrigin>(["manual", "deterministic", "semantic_ai"]);

function originOf(value: string | undefined): TagOrigin {
  return value && ORIGINS.has(value as TagOrigin) ? (value as TagOrigin) : "manual";
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

function relativeAge(ms: number | null): string {
  if (!ms) return "—";
  const delta = Math.max(0, Date.now() - ms);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (delta < minute) return "just now";
  if (delta < hour) return `${Math.floor(delta / minute)}m ago`;
  if (delta < day) return `${Math.floor(delta / hour)}h ago`;
  if (delta < 30 * day) return `${Math.floor(delta / day)}d ago`;
  if (delta < 365 * day) return `${Math.floor(delta / (30 * day))}mo ago`;
  return `${Math.floor(delta / (365 * day))}y ago`;
}

function rootOf(libraryRoot: string): RootId {
  const name = libraryRoot.toLowerCase();
  if (name.includes("ingest")) return "ingest";
  if (name.includes("archive")) return "archive";
  return "library";
}

function folderOf(file: ApiFile): string {
  const root =
    file.libraryRoot.split(/[\\/]/).filter(Boolean).pop() ?? "Library";
  const directory = (file.directory ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return directory ? `${root}/${directory}` : root;
}

/** The row shows a name, not a filename: extension, leading track number,
 *  library marker and underscore soup are not part of the sound's name. */
function cleanDisplayName(filename: string): string {
  let name = filename.replace(/\.[^.]+$/, "");

  // Freesound uploads read `id__uploader__name`; only the name is the sound.
  const freesound = /^\d{4,}__[^_]+__/.test(name);
  if (freesound) name = name.replace(/^\d{4,}__[^_]+__/, "");

  // Leading catalogue ids, track numbers and "1." numbering.
  name = name.replace(/^\d{4,}[ _-]+(?=[A-Za-z])/, "");
  name = name.replace(/^\d{2,3}\s+(?=[A-Za-z])/, "");
  name = name.replace(/^\d{1,2}\.\s+(?=[A-Za-z])/, "");
  name = name.replace(/^\d{2,3}[_-]+\s*/, "");
  name = name.replace(/^\d{2,3}\s+-\s+/, "");

  // Upload-site prefixes and rights markers.
  name = name.replace(/^(?:www\.)?[a-z0-9-]+\.(?:com|net|org|io|ru)\s*[-–—]\s*/i, "");
  name = name.replace(/^(?:copyright|copyryght|royalty)[- ]free\s+/i, "");
  name = name.replace(
    /[[(][^)\]]*\b(?:no copyright|royalty[- ]free)\b[^)\]]*[\])]/gi,
    "",
  );
  name = name.replace(
    /[[(][^)\]]*\b(?:official (?:video|audio|music video)|remaster(?:ed)?|lyrics?|mv)\b[^)\]]*[\])]/gi,
    "",
  );
  name = name.replace(/[[(][^)\]]*\.(?:com|net|org)[^)\]]*[\])]/gi, "");
  name = name.replace(
    /[[(]\s*(?:sfx|mus|music|vid|fx|sound effects?|sound|audio|download|hd|4k|8k|wav|mp3)\s*[\])]/gi,
    "",
  );
  name = name.replace(/\d{2,3}\s?kbps/gi, " ");
  name = name.replace(/\bno copyright(?: music)?\b/gi, " ");
  name = name.replace(/[[(]\s*[\])]/g, "");

  // Separators: underscores are always gaps, Freesound hyphens too.
  name = name.replace(/__+/g, " ");
  name = name.replace(/_+/g, " ");
  if (freesound) name = name.replace(/-+/g, " ");
  name = name.replace(/\s+/g, " ").trim();
  name = name.replace(/^[-–—\s]+|[-–—\s]+$/g, "");
  name = name.replace(/^(?:sound effects?|sfx)\s*[-–—]\s*/i, "");

  // Trailing metadata, one category word at a time.
  for (let pass = 0; pass < 3; pass += 1) {
    const next = name
      .replace(/\s*[-–—]\s*sound effects?\s+for\s+\w+$/i, "")
      .replace(
        /\s*[-–—]\s*(?:no copyright(?: music)?|royalty[- ]free(?: music)?|sound effects?|download(?: link)?|hd|wav|mp3|4k|8k|free)$/i,
        "",
      )
      .replace(
        /\s+(?:no copyright(?: music)?|royalty[- ]free(?: music)?|download(?: link)?|hd|wav|mp3|4k|8k)$/i,
        "",
      )
      .replace(/\s+(?:FREE|HD|WAV|MP3|SFX)$/, "")
      .replace(/\s+download\s+i$/i, "")
      .trim();
    if (next === name) break;
    name = next;
  }

  // Scraper ids pinned to the end (`-5235566491367750812`).
  name = name.replace(/[-_]\d{9,}$/, "");
  name = name.replace(/[\s._-]+$/, "");
  return name || filename.replace(/\.[^.]+$/, "");
}

/** One parent folder, not the whole path, with the same markers removed. */
function cleanFolderLabel(directory: string | null, libraryRoot: string): string {
  const parts = (directory ?? "").split(/[\\/]/).filter(Boolean);
  let label = parts[parts.length - 1] ?? "";
  label = label.replace(/^\d{2,3}[_-]+\s*/, "");
  label = label.replace(/[[(][^)\]]*\b(?:no copyright|royalty[- ]free)\b[^)\]]*[\])]/gi, "");
  for (let pass = 0; pass < 3; pass += 1) {
    const next = label
      .replace(/\s*[[(]\s*(?:sfx|mus|music|vid|fx|sound|audio)\s*[\])]\s*$/i, "")
      .trim();
    if (next === label) break;
    label = next;
  }
  label = label.replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  if (label) return label;
  return libraryRoot.split(/[\\/]/).filter(Boolean).pop() ?? "";
}

function toAsset(file: ApiFile): Asset {
  const format = (file.format ?? "wav").toUpperCase();
  const tags: AssetTag[] = file.tags.map((tag) => ({
    name: tag.name,
    origin: originOf(tag.origin),
    confidence: tag.confidence ?? undefined,
  }));
  return {
    id: file.id,
    filename: file.filename,
    displayName: cleanDisplayName(file.filename),
    folder: folderOf(file),
    folderLabel: cleanFolderLabel(file.directory, file.libraryRoot),
    rootId: rootOf(file.libraryRoot),
    format: (FORMATS.has(format) ? format : "WAV") as Asset["format"],
    durationSec: file.duration ?? 0,
    sampleRate: file.sampleRate ? `${Math.round(file.sampleRate / 1000)} kHz` : "—",
    bitDepth: file.bitDepth ? `${file.bitDepth} bit` : "—",
    channels:
      file.channels === 2 ? "Stereo" : file.channels === 1 ? "Mono" : file.channels ? `${file.channels} ch` : "—",
    size: formatBytes(file.fileSize),
    addedLabel: relativeAge(file.mtimeMs),
    favorite: file.isFavorite,
    onShelf: false,
    collections: (file.collections ?? []).map((collection) => collection.name),
    tags,
    suggestions: [],
    peaks: [],
    neighbors: [],
    tagEvents: [],
  };
}

export async function fetchLibraryPage(
  limit: number,
  signal?: AbortSignal,
): Promise<{ assets: Asset[]; total: number }> {
  const res = await fetch(`/api/files?limit=${limit}&offset=0&sortKey=filename&sortDir=asc`, {
    signal,
  });
  if (!res.ok) throw new Error(`Failed to load library (${res.status})`);
  const data = (await res.json()) as { files?: ApiFile[]; total?: number };
  const files = data.files ?? [];
  return {
    assets: files.map(toAsset),
    total: data.total ?? files.length,
  };
}

/** One scope, read on the server: search, favourites, a collection, or all. */
export async function fetchLibraryScope(input: {
  scope: string;
  query: string;
  signal?: AbortSignal;
  limit?: number;
  offset?: number;
}): Promise<{ assets: Asset[]; total: number }> {
  const params = new URLSearchParams();
  const query = input.query.trim();
  if (query) params.set("q", query);
  if (input.scope === "favorites") params.set("favorites", "true");
  if (input.scope.startsWith("collection:")) {
    params.set("collectionId", input.scope.slice("collection:".length));
  }
  params.set("sortKey", "filename");
  params.set("sortDir", "asc");
  params.set("limit", String(input.limit ?? 500));
  params.set("offset", String(input.offset ?? 0));
  const res = await fetch(`/api/files?${params.toString()}`, { signal: input.signal });
  if (!res.ok) throw new Error(`Failed to load library (${res.status})`);
  const data = (await res.json()) as { files?: ApiFile[]; total?: number };
  const files = data.files ?? [];
  return {
    assets: files.map(toAsset),
    total: data.total ?? files.length,
  };
}

export async function fetchCollections(signal?: AbortSignal): Promise<ApiCollection[]> {
  const res = await fetch("/api/collections", { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as { collections?: ApiCollection[] };
  return data.collections ?? [];
}

export async function fetchTags(signal?: AbortSignal): Promise<ApiTag[]> {
  const res = await fetch("/api/tags", { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as { tags?: ApiTag[] };
  return data.tags ?? [];
}

/** Fetch real peaks for the rows that are on screen first; the rest keep an
 *  empty clip until they scroll into the same window. */
export async function fillPeaks(
  assets: Asset[],
  signal?: AbortSignal,
  count = 96,
): Promise<void> {
  const targets: Asset[] = [];
  for (const asset of assets.slice(0, count)) {
    const cached = peakCache.get(asset.id);
    if (cached) {
      asset.peaks = cached;
      continue;
    }
    if (asset.peaks.length === 0) targets.push(asset);
  }
  const queue = [...targets];
  const worker = async () => {
    for (;;) {
      const asset = queue.shift();
      if (!asset) return;
      try {
        const res = await fetch(`/api/waveform?id=${encodeURIComponent(asset.id)}&peaks=96`, {
          signal,
        });
        if (!res.ok) continue;
        const data = (await res.json()) as { peaks?: number[] };
        if (Array.isArray(data.peaks) && data.peaks.length > 0) {
          asset.peaks = data.peaks;
          peakCache.set(asset.id, data.peaks);
        }
      } catch {
        // A missing waveform is not a failed library read.
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

export async function setFavorite(id: string, isFavorite: boolean): Promise<boolean> {
  const res = await fetch("/api/files", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "setFavorites", ids: [id], isFavorite }),
  });
  return res.ok;
}

export async function setFileTag(
  fileId: string,
  tagId: string,
  attached: boolean,
): Promise<boolean> {
  const res = await fetch("/api/files", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "setFileTag", fileIds: [fileId], tagId, attached }),
  });
  return res.ok;
}

/** Create a tag when the user names one the library has never seen. */
export async function ensureTag(name: string): Promise<string | null> {
  try {
    const res = await fetch("/api/tags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim() }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: string };
    return data.id ?? null;
  } catch {
    return null;
  }
}

export type RuntimeExtension = {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  declaredPermissions: string;
  effectivePermissions: string;
  /** The command that lists this extension's shelf, when it contributes one. */
  shelfCommandId?: string;
};

export type RuntimeInfo = {
  version: string;
  extensions: RuntimeExtension[];
};

export async function fetchRuntime(signal?: AbortSignal): Promise<RuntimeInfo> {
  try {
    const res = await fetch("/api/runtime", { signal });
    if (!res.ok) return { version: "", extensions: [] };
    const data = (await res.json()) as {
      identity?: { version?: string };
      extensionsV2?: Array<{
        id?: string;
        name?: string;
        version?: string;
        enabled?: boolean;
        declaredPermissions?: string;
        effectivePermissions?: string;
        contributions?: Array<{ type?: string; commandId?: string }>;
      }>;
    };
    return {
      version: data.identity?.version ?? "",
      extensions: (data.extensionsV2 ?? []).map((ext) => ({
        id: String(ext.id ?? ""),
        name: String(ext.name ?? ext.id ?? ""),
        version: String(ext.version ?? ""),
        enabled: Boolean(ext.enabled),
        declaredPermissions: String(ext.declaredPermissions ?? ""),
        effectivePermissions: String(ext.effectivePermissions ?? ""),
        shelfCommandId: (ext.contributions ?? []).find(
          (contribution) => contribution.type === "shelf",
        )?.commandId,
      })),
    };
  } catch {
    return { version: "", extensions: [] };
  }
}

/** One extension's real setting values, keyed by setting id. */
export async function fetchExtensionSettings(
  extensionId: string,
  signal?: AbortSignal,
): Promise<Record<string, boolean | string | number>> {
  try {
    const res = await fetch(`/api/extensions-v2/settings/${extensionId}`, { signal });
    if (!res.ok) return {};
    const data = (await res.json()) as {
      settings?: Array<{
        declaration?: { id?: string };
        value?: boolean | string | number;
      }>;
    };
    const out: Record<string, boolean | string | number> = {};
    for (const entry of data.settings ?? []) {
      const id = entry.declaration?.id;
      if (typeof id === "string" && entry.value !== undefined) {
        out[id] = entry.value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export type LiveJob = {
  jobId: string;
  extensionId: string;
  commandId: string;
  state: string;
  progress?: { completed?: number; total?: number };
  createdAt?: string;
  finishedAt?: string;
};

export async function fetchJobs(signal?: AbortSignal): Promise<LiveJob[]> {
  try {
    const res = await fetch("/api/extensions-v2/jobs?limit=20", { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { jobs?: LiveJob[] };
    return data.jobs ?? [];
  } catch {
    return [];
  }
}

export type ShelfItem = {
  id: string;
  label: string;
  status?: { tone?: string; label?: string };
  value?: string;
  lines?: Array<{ id: string; label: string; value?: string }>;
};

/** One shelf page: the rows shown and the extension's declared total. */
export type ShelfPage = { items: ShelfItem[]; total: number };

/** Every enabled extension's real shelf, keyed by extension id. */
export async function fetchShelves(
  extensions: RuntimeExtension[],
  signal?: AbortSignal,
): Promise<Record<string, ShelfPage>> {
  const withShelves = extensions.filter(
    (extension) => extension.enabled && extension.shelfCommandId,
  );
  const pages = await Promise.all(
    withShelves.map(async (extension) => {
      const page = await fetchShelf(extension.shelfCommandId ?? "", signal);
      return [extension.id, page] as const;
    }),
  );
  return Object.fromEntries(pages.filter(([, page]) => page.items.length > 0));
}

export async function fetchShelf(
  commandId: string,
  signal?: AbortSignal,
): Promise<ShelfPage> {
  if (!commandId) return { items: [], total: 0 };
  const extensionId = commandId.split(".")[0];
  try {
    const res = await fetch("/api/extensions-v2/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        extensionId,
        commandId,
        selection: { fileIds: [] },
      }),
    });
    if (!res.ok) return { items: [], total: 0 };
    const data = (await res.json()) as {
      outcome?: { value?: { items?: ShelfItem[]; total?: number } };
    };
    const items = data.outcome?.value?.items ?? [];
    return { items, total: data.outcome?.value?.total ?? items.length };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function fetchRoots(signal?: AbortSignal): Promise<string[]> {
  try {
    const res = await fetch("/api/settings", { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      libraryRoots?: string[];
      libraryRoot?: string | null;
    };
    return data.libraryRoots ?? (data.libraryRoot ? [data.libraryRoot] : []);
  } catch {
    return [];
  }
}

export type ScanSnapshot = {
  running: boolean;
  phase: string;
  discovered: number;
  indexed: number;
  metadata: number;
  added: number;
  removed: number;
};

const EMPTY_SCAN: ScanSnapshot = {
  running: false,
  phase: "idle",
  discovered: 0,
  indexed: 0,
  metadata: 0,
  added: 0,
  removed: 0,
};

export async function fetchScan(signal?: AbortSignal): Promise<ScanSnapshot> {
  try {
    const res = await fetch("/api/scan", { signal });
    if (!res.ok) return EMPTY_SCAN;
    const data = (await res.json()) as {
      running?: boolean;
      phase?: string;
      discovered?: number;
      indexed?: number;
      metadataProcessed?: number;
      added?: number;
      removed?: number;
    };
    return {
      running: Boolean(data.running),
      phase: data.phase ?? "idle",
      discovered: data.discovered ?? 0,
      indexed: data.indexed ?? 0,
      metadata: data.metadataProcessed ?? 0,
      added: data.added ?? 0,
      removed: data.removed ?? 0,
    };
  } catch {
    return EMPTY_SCAN;
  }
}

export async function fetchScanRunning(signal?: AbortSignal): Promise<boolean> {
  const status = await fetchScan(signal);
  return status.running;
}

export async function saveLibraryRoot(path: string): Promise<string[] | null> {
  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", path }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { libraryRoots?: string[] };
    return data.libraryRoots ?? null;
  } catch {
    return null;
  }
}

export async function removeLibraryRoot(path: string): Promise<string[] | null> {
  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", path }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { libraryRoots?: string[] };
    return data.libraryRoots ?? null;
  } catch {
    return null;
  }
}

export async function startLibraryScan(): Promise<boolean> {
  try {
    const res = await fetch("/api/scan", { method: "POST" });
    return res.ok;
  } catch {
    return false;
  }
}

export type { ApiCollection, ApiTag };
