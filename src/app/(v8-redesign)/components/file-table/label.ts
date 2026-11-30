// Display labels for library rows. Everything here is presentation only: the
// scanner, the stored filename and the on-disk path never change. A "cleaned"
// label strips the extension, a library marker such as `(SFX)` and a leading
// track index so the row reads like a sound name, while the raw filename stays
// available through the row title, the dossier and Copy name.
//
// Library markers are only stripped when they are structural: every folder
// below the collection bucket (`SFX`, `MUSIC`, ...) ends with the same trailing
// parenthetical. A one-off `(SFX)` on a filename in a mixed folder stays put.

const PATH_SEPARATOR = /[\\/]/;

/** Case-insensitive set of the coarse collection tags hidden behind specific ones. */
const GENERIC_TAG_NAMES = new Set(["sfx", "mus"]);

const TRAILING_MARKER = /\s*\(([^()]+)\)$/;

export type CleanedFileLabel = {
  /** Lowercase extension without the dot, or "" when the name has none. */
  extension: string;
  /** Leading track number (`001`) when the name carries one. */
  index: string | null;
  /** The ellipsizing part of the name. */
  head: string;
  /** The final token that contains a digit (`bpm-01`, `01`), pinned visible. */
  tail: string;
  /** The full cleaned label, used for screen-reader text and duplicate checks. */
  name: string;
};

/** Split a stored directory/path on either separator, dropping empty parts. */
export function pathSegments(value: string | null | undefined): string[] {
  if (!value) return [];
  return value.split(PATH_SEPARATOR).filter(Boolean);
}

function sharedMarker(segments: string[]): string | null {
  if (segments.length === 0) return null;
  let marker: string | null = null;
  for (const segment of segments) {
    const match = TRAILING_MARKER.exec(segment.trim());
    if (!match) return null;
    if (marker === null) marker = match[1];
    else if (marker.toLowerCase() !== match[1].toLowerCase()) return null;
  }
  return marker;
}

/**
 * The marker that every folder segment shares, or null. The first segment
 * names the collection bucket (`SFX`, `MUSIC`) and does not carry it, so the
 * check starts one level down.
 */
export function libraryMarker(
  directory: string | null | undefined,
): string | null {
  return sharedMarker(pathSegments(directory).slice(1));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Strip a trailing marker from a folder or filename, including repeats. */
export function stripLibraryMarker(value: string, marker: string | null): string {
  if (!marker) return value;
  const repeated = new RegExp(`(\\s*\\(${escapeRegExp(marker)}\\))+$`, "i");
  return value.replace(repeated, "");
}

/**
 * The folder path as label segments: markers stripped, original segments kept.
 * The last segment is the parent folder; duplicates may show one level more.
 */
export function folderSegments(
  directory: string | null | undefined,
  marker = libraryMarker(directory),
): string[] {
  return pathSegments(directory).map(
    (segment) => stripLibraryMarker(segment, marker).trim() || segment,
  );
}

/**
 * Clean a filename for display:
 * 1. strip the extension,
 * 2. strip a trailing library marker (only when the folders agree on one),
 * 3. move a leading `001_` / `002 - ` index out of the name,
 * 4. underscores to spaces, collapse whitespace, no recasing,
 * 5. pin the last token containing a digit so truncation keeps it visible.
 */
export function cleanFileLabel(
  filename: string,
  directory: string | null | undefined,
): CleanedFileLabel {
  const dot = filename.lastIndexOf(".");
  const hasExtension = dot > 0 && dot < filename.length - 1;
  const extension = hasExtension ? filename.slice(dot + 1).toLowerCase() : "";
  let name = hasExtension ? filename.slice(0, dot) : filename;

  name = stripLibraryMarker(name, libraryMarker(directory)).trim();

  let index: string | null = null;
  const leadingIndex = /^(\d{1,4})\s*[-_.]\s*(?=\S)/.exec(name);
  if (leadingIndex) {
    index = leadingIndex[1];
    name = name.slice(leadingIndex[0].length);
  }

  name = name.replace(/_/g, " ").replace(/\s{2,}/g, " ").trim();

  const lastToken = /^(.*\S)\s+(\S*\d\S*)$/.exec(name);
  const head = lastToken ? lastToken[1] : name;
  const tail = lastToken ? lastToken[2] : "";

  return {
    extension,
    index,
    head,
    tail,
    name: [index, head, tail].filter(Boolean).join(" "),
  };
}

/** Stable key for "two rows show the same cleaned name". */
export function labelKey(label: CleanedFileLabel): string {
  return label.name;
}

/** Case-insensitive check for the coarse collection tags. */
export function isGenericTagName(name: string): boolean {
  return GENERIC_TAG_NAMES.has(name.trim().toLowerCase());
}

/**
 * The two chips a row shows. `sfx`/`mus` are collection buckets, not useful
 * detail, so they only fill space when the file has no specific tag; a tag
 * like `kick` always wins the slot.
 */
export function rowTagPreview<T extends { name: string }>(
  tags: T[],
): { shown: T[]; hidden: number } {
  const specific = tags.filter((tag) => !isGenericTagName(tag.name));
  if (specific.length > 0) {
    return { shown: specific.slice(0, 2), hidden: Math.max(0, specific.length - 2) };
  }
  return { shown: tags.slice(0, 2), hidden: Math.max(0, tags.length - 2) };
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * Compact age from a file's mtime, e.g. "28m ago", "yesterday", "1mo ago".
 * Returns null when the record carries no mtime, so a line never invents one.
 */
export function relativeAge(
  mtimeMs: number | null | undefined,
  now = Date.now(),
): string | null {
  if (typeof mtimeMs !== "number" || !Number.isFinite(mtimeMs)) return null;
  const seconds = Math.max(0, (now - mtimeMs) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < HOUR) return `${Math.max(1, Math.round(seconds / MINUTE))}m ago`;
  if (seconds < DAY) return `${Math.round(seconds / HOUR)}h ago`;
  if (seconds < 2 * DAY) return "yesterday";
  if (seconds < WEEK) return `${Math.round(seconds / DAY)}d ago`;
  if (seconds < MONTH) return `${Math.round(seconds / WEEK)}w ago`;
  if (seconds < YEAR) return `${Math.round(seconds / MONTH)}mo ago`;
  return `${Math.round(seconds / YEAR)}y ago`;
}

/**
 * The LENGTH column: `8.0s` under ten seconds, `m:ss` above. Rounding to whole
 * minutes used to turn short files into `00:00`, so sub-minute values keep
 * their tenths instead.
 */
export function formatLength(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return "\u2013";
  }
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  const total = Math.round(seconds);
  return `${Math.floor(total / MINUTE)}:${String(total % MINUTE).padStart(2, "0")}`;
}

/** Whether two stored directory paths name the same folder. */
export function sameDirectory(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!a || !b) return false;
  return pathSegments(a).join("/").toLowerCase() === pathSegments(b).join("/").toLowerCase();
}
