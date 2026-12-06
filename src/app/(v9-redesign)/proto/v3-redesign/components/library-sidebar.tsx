"use client";

// PROTOTYPE ONLY — Library sidebar: scopes, not decisions. Favorites, Shelf,
// Collections and folders are all filters over one file corpus, which is why
// they are sections here instead of sibling rail items.

import { Files, Folder, Heart, Bookmark, FolderOpen } from "lucide-react";
import type { ReactNode } from "react";

import { COLLECTIONS, ROOTS, type Asset } from "../fixtures";
import type { AssetMods } from "../use-inbox";
import { isFavorite, isOnShelf } from "../use-inbox";

export type ScopeKey = string;

export function scopeLabel(scope: ScopeKey): string {
  if (scope === "all") return "All files";
  if (scope === "favorites") return "Favorites";
  if (scope === "shelf") return "Shelf";
  if (scope.startsWith("collection:")) {
    const id = scope.slice("collection:".length);
    return COLLECTIONS.find((collection) => collection.id === id)?.name ?? "Collection";
  }
  if (scope.startsWith("folder:")) {
    const id = scope.slice("folder:".length);
    return ROOTS.find((root) => root.id === id)?.name ?? "Folder";
  }
  return "All files";
}

export function filterAssets(
  assets: Asset[],
  mods: Record<string, AssetMods>,
  scope: ScopeKey,
): Asset[] {
  if (scope === "favorites") {
    return assets.filter((asset) => isFavorite(asset, mods[asset.id]));
  }
  if (scope === "shelf") {
    return assets.filter((asset) => isOnShelf(asset, mods[asset.id]));
  }
  if (scope.startsWith("collection:")) {
    const id = scope.slice("collection:".length);
    const name = COLLECTIONS.find((collection) => collection.id === id)?.name;
    if (!name) return assets;
    return assets.filter(
      (asset) =>
        asset.collections.includes(name) || mods[asset.id]?.collection === name,
    );
  }
  if (scope.startsWith("folder:")) {
    const id = scope.slice("folder:".length);
    return assets.filter((asset) => asset.rootId === id);
  }
  return assets;
}

function ScopeRow({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="fy-scope"
        data-active={active ? "true" : "false"}
        aria-current={active ? "true" : undefined}
        onClick={onClick}
      >
        <span className="fy-scope-icon" aria-hidden>
          {icon}
        </span>
        <span className="fy-scope-label">{label}</span>
        <span className="fy-scope-count mono">{count}</span>
      </button>
    </li>
  );
}

export function LibrarySidebar({
  assets,
  mods,
  scope,
  onScope,
}: {
  assets: Asset[];
  mods: Record<string, AssetMods>;
  scope: ScopeKey;
  onScope: (scope: ScopeKey) => void;
}) {
  const counts = {
    all: assets.length,
    favorites: filterAssets(assets, mods, "favorites").length,
    shelf: filterAssets(assets, mods, "shelf").length,
  };

  return (
    <aside className="fy-sidebar" aria-label="Library scopes">
      <header className="fy-sidebar-head">
        <div className="fy-sidebar-title">
          <h1>Library</h1>
          <span className="fy-sidebar-count mono">{assets.length} files</span>
        </div>
      </header>

      <div className="fy-sidebar-scroll">
        <section className="fy-section" aria-label="Scopes">
          <h2 className="fy-side-label">Scopes</h2>
          <ul className="fy-scope-list">
            <ScopeRow
              icon={<Files />}
              label="All files"
              count={counts.all}
              active={scope === "all"}
              onClick={() => onScope("all")}
            />
            <ScopeRow
              icon={<Heart />}
              label="Favorites"
              count={counts.favorites}
              active={scope === "favorites"}
              onClick={() => onScope("favorites")}
            />
            <ScopeRow
              icon={<Bookmark />}
              label="Shelf"
              count={counts.shelf}
              active={scope === "shelf"}
              onClick={() => onScope("shelf")}
            />
          </ul>
        </section>

        <section className="fy-section" aria-label="Collections">
          <h2 className="fy-side-label">Collections</h2>
          <ul className="fy-scope-list">
            {COLLECTIONS.map((collection) => (
              <ScopeRow
                key={collection.id}
                icon={<Folder />}
                label={collection.name}
                count={filterAssets(assets, mods, `collection:${collection.id}`).length}
                active={scope === `collection:${collection.id}`}
                onClick={() => onScope(`collection:${collection.id}`)}
              />
            ))}
          </ul>
        </section>

        <section className="fy-section" aria-label="Folders">
          <h2 className="fy-side-label">Folders</h2>
          <ul className="fy-scope-list">
            {ROOTS.map((root) => (
              <ScopeRow
                key={root.id}
                icon={<FolderOpen />}
                label={root.name}
                count={filterAssets(assets, mods, `folder:${root.id}`).length}
                active={scope === `folder:${root.id}`}
                onClick={() => onScope(`folder:${root.id}`)}
              />
            ))}
          </ul>
        </section>
      </div>
    </aside>
  );
}
