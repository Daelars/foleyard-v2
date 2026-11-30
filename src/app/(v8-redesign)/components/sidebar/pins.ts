/**
 * Per-device extension pin list for the V8 sidebar (V8 piece 8).
 * Feature status: experimental. Contract: internal.
 *
 * Same ownership as the other renderer preferences in
 * `src/components/Shortcuts/shortcuts.ts`: the list lives in
 * `localStorage`, the server never reads it, and every failure is
 * best-effort — the live in-memory list keeps working when storage is
 * unavailable or holds junk.
 *
 * The list holds extension IDs, not row positions, so a pinned tool stays
 * pinned when the catalog order changes. Auto Tag and Sound Shelf are the
 * defaults, exactly as V8 shipped them.
 */

export const SIDEBAR_PINS_STORAGE_KEY = "foleyard-sidebar-pins";

/** Always a row of their own when enabled and approved. */
export const DEFAULT_PINNED_EXTENSIONS = ["auto-tag-v2", "sound-shelf-v2"];

/** Drop empty/non-string entries and duplicates, keeping first-seen order. */
export function normalizePinnedExtensions(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_PINNED_EXTENSIONS];
  }
  const seen = new Set<string>();
  const pinned: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !entry.trim() || seen.has(entry)) {
      continue;
    }
    seen.add(entry);
    pinned.push(entry);
  }
  return pinned;
}

export function loadPinnedExtensions(): string[] {
  if (typeof window === "undefined") {
    return [...DEFAULT_PINNED_EXTENSIONS];
  }

  try {
    const raw = window.localStorage.getItem(SIDEBAR_PINS_STORAGE_KEY);
    if (!raw) {
      return [...DEFAULT_PINNED_EXTENSIONS];
    }
    return normalizePinnedExtensions(JSON.parse(raw) as unknown);
  } catch {
    return [...DEFAULT_PINNED_EXTENSIONS];
  }
}

export function persistPinnedExtensions(pinned: string[]): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      SIDEBAR_PINS_STORAGE_KEY,
      JSON.stringify(normalizePinnedExtensions(pinned)),
    );
  } catch {
    // Client prefs are best-effort; the live list keeps working.
  }
}

/** Toggle one extension in the list, keeping the rest in order. */
export function togglePinnedExtension(pinned: string[], extensionId: string): string[] {
  return pinned.includes(extensionId)
    ? pinned.filter((id) => id !== extensionId)
    : [...pinned, extensionId];
}
