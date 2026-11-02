/**
 * The V8 sidebar's extension rows over today's `sidebar` contributions
 * (V8 piece 8). Feature status: experimental. Contract: internal.
 *
 * A row exists only for an extension that contributes a `sidebar`
 * contribution the shared availability evaluator resolves as available,
 * so the column shows an extension exactly while it is enabled *and* every
 * declared permission is approved — the same test execution preflight
 * applies. Nothing here declares new contracts or calls a command; the
 * resolved items are the ones the right-hand adapter already renders.
 */

import type { ExtensionV2Catalog, V2ResolvedContribution, V2ResolvedShelf } from "@yard-core";

import { resolveV2UiPoint, type V2UiState } from "@/lib/extensions-v2/contributions";
import { resolveV2ShelvesForUi } from "@/lib/extensions-v2/shelves";

export type SidebarExtension = {
  id: string;
  /** Catalog name with the transitional "v2" suffix the catalog still carries removed. */
  name: string;
  /** Available `sidebar` contributions for this extension, in resolution order. */
  contributions: V2ResolvedContribution[];
  /** The extension's first available shelf, or null when it contributes none. */
  shelf: V2ResolvedShelf | null;
};

/** "Sound Shelf v2" → "Sound Shelf"; every other name is untouched. */
export function displayExtensionName(name: string): string {
  return name.replace(/\s+v2$/i, "").trim();
}

/** "Pack Shelf (v2)" → "Pack Shelf"; every other title is untouched. */
export function displayContributionTitle(title: string): string {
  return title.replace(/\s+\(v2\)$/i, "").trim();
}

/**
 * Group the available `sidebar` contributions per extension, keeping the
 * evaluator's order (contribution `order`, then extension ID). Extensions
 * without an available item do not appear: they live in Settings.
 */
export function resolveSidebarExtensions(
  catalog: ExtensionV2Catalog | null | undefined,
  uiState: V2UiState,
): SidebarExtension[] {
  const items = resolveV2UiPoint(catalog, "sidebar", { fileIds: [] }, uiState).filter(
    (item) => item.availability.available,
  );
  const shelves = new Map(
    resolveV2ShelvesForUi(catalog, uiState).map((shelf) => [shelf.extensionId, shelf]),
  );

  const byExtension = new Map<string, SidebarExtension>();
  for (const item of items) {
    const existing = byExtension.get(item.extensionId);
    if (existing) {
      existing.contributions.push(item);
      continue;
    }
    byExtension.set(item.extensionId, {
      id: item.extensionId,
      name: displayExtensionName(item.extensionName),
      contributions: [item],
      shelf: shelves.get(item.extensionId) ?? null,
    });
  }

  return [...byExtension.values()];
}
