// One meaning for a tag's colour, on every surface.
//
// The dotlight pass coloured tag chips by *origin* — slate for what you added,
// teal for what a rule added, violet for what the model suggested — while
// Organize coloured the same tags by the colour you had given them, and the
// file pane used a third map. Three encodings, two meanings, nothing learnable.
//
// In v9 a tag's colour is the colour you gave it in Organize, and nothing else.
// A tag you have not coloured is neutral; how it was made is a tooltip, not a
// hue. The swatches are Organize's own, so the two surfaces cannot drift.

import type { CSSProperties } from "react";
import type { ColorValue } from "@/components/dotlight";

export type TagColour = string | null;

/** Organize's tags, keyed by name, so a table row can look its own up. */
export function tagColourMap(
  tags: readonly { name: string; color: string | null }[],
): Map<string, TagColour> {
  return new Map(tags.map((tag) => [tag.name, tag.color]));
}

/**
 * dotlight's badges resolve a palette name to a hex, and pass anything that is
 * already a hex straight through, so a swatch needs no CSS-variable plumbing:
 * the tag's own colour goes in, and slate is what an uncoloured tag wears.
 */
export function badgeColour(color: TagColour): ColorValue {
  return (color ?? "slate") as ColorValue;
}

// One colour per sound, taken from its tags, so a file is the same colour in the
// table, the pane and the player. A sound with no coloured tag is grey.
export function assetColour(
  tags: readonly { name: string }[],
  colours: Map<string, string | null>,
): ColorValue {
  for (const tag of tags) {
    const colour = colours.get(tag.name);
    if (colour) return colour as ColorValue;
  }
  return "slate";
}

/** A sound with no coloured tag is grey; this keeps callers from allocating. */
export const NO_TAG_COLOURS: Map<string, string | null> = new Map();

/** How the tag came to be, for the chip's tooltip. */
export const ORIGIN_LABEL: Record<string, string> = {
  manual: "You tagged this",
  deterministic: "Tagged by a rule",
  semantic_ai: "Suggested by the model",
};
