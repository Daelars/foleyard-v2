// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_PINNED_EXTENSIONS,
  SIDEBAR_PINS_STORAGE_KEY,
  loadPinnedExtensions,
  normalizePinnedExtensions,
  persistPinnedExtensions,
  togglePinnedExtension,
} from "./pins";

// Area: V8 sidebar (piece 8). The pin list is a per-device renderer
// preference in localStorage, owned like the shortcut bindings: junk and
// unavailable storage fall back to the shipped defaults, and the live list
// keeps working either way.

describe("sidebar pins", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("ships Auto Tag and Sound Shelf pinned", () => {
    expect(DEFAULT_PINNED_EXTENSIONS).toEqual(["auto-tag-v2", "sound-shelf-v2"]);
  });

  it("drops junk and duplicates while keeping order", () => {
    expect(
      normalizePinnedExtensions(["sound-shelf-v2", 3, "", "sound-shelf-v2", "make-pack-v2"]),
    ).toEqual(["sound-shelf-v2", "make-pack-v2"]);
  });

  it("falls back to the defaults when the stored value is not a list", () => {
    expect(normalizePinnedExtensions({ pinned: true })).toEqual(DEFAULT_PINNED_EXTENSIONS);
  });

  it("round-trips the list through localStorage", () => {
    persistPinnedExtensions(["make-pack-v2"]);
    expect(window.localStorage.getItem(SIDEBAR_PINS_STORAGE_KEY)).toBe('["make-pack-v2"]');
    expect(loadPinnedExtensions()).toEqual(["make-pack-v2"]);
  });

  it("returns the defaults for missing or corrupt storage", () => {
    expect(loadPinnedExtensions()).toEqual(DEFAULT_PINNED_EXTENSIONS);
    window.localStorage.setItem(SIDEBAR_PINS_STORAGE_KEY, "{not json");
    expect(loadPinnedExtensions()).toEqual(DEFAULT_PINNED_EXTENSIONS);
  });

  it("toggles one extension without disturbing the rest", () => {
    expect(togglePinnedExtension(["auto-tag-v2", "sound-shelf-v2"], "sound-shelf-v2")).toEqual([
      "auto-tag-v2",
    ]);
    expect(togglePinnedExtension(["auto-tag-v2"], "make-pack-v2")).toEqual([
      "auto-tag-v2",
      "make-pack-v2",
    ]);
  });
});
