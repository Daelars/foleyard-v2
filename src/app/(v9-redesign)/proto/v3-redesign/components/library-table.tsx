"use client";

// PROTOTYPE ONLY — the Library corpus as one table. Scopes live in the
// sidebar; this surface is only rows, a local search and a density switch.
// A row opens the same dossier the Inbox uses, because a sound is a sound no
// matter which door you came through.

import { Search, X } from "lucide-react";

import { formatClock, type Asset } from "../fixtures";
import type { AssetMods } from "../use-inbox";
import { isFavorite, isOnShelf, tagsFor } from "../use-inbox";
import { Artwork } from "./artwork";

export type Density = "dense" | "comfortable";

export function LibraryTable({
  title,
  assets,
  mods,
  query,
  onQuery,
  density,
  onDensity,
  selectedId,
  onSelect,
  onAudition,
  playingId,
  compact,
}: {
  title: string;
  assets: Asset[];
  mods: Record<string, AssetMods>;
  query: string;
  onQuery: (value: string) => void;
  density: Density;
  onDensity: (density: Density) => void;
  selectedId: string | null;
  onSelect: (assetId: string) => void;
  onAudition: (assetId: string) => void;
  playingId: string | null;
  compact: boolean;
}) {
  return (
    <div className="fy-library" data-density={density}>
      <header className="fy-library-head">
        <div className="fy-library-title">
          <h2>{title}</h2>
          <span className="fy-library-count mono">
            {assets.length} {assets.length === 1 ? "file" : "files"}
          </span>
        </div>

        <div className="fy-library-tools">
          <label className="fy-filter fy-filter--library">
            <Search aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              placeholder="Search this scope"
              aria-label="Search library"
            />
            {query ? (
              <button
                type="button"
                className="fy-filter-clear"
                aria-label="Clear search"
                onClick={() => onQuery("")}
              >
                <X aria-hidden />
              </button>
            ) : null}
          </label>

          <div className="fy-density" role="group" aria-label="Row density">
            <button
              type="button"
              className="fy-density-btn mono"
              data-active={density === "dense" ? "true" : "false"}
              aria-pressed={density === "dense"}
              onClick={() => onDensity("dense")}
              title="Compact rows · 44px"
            >
              44
            </button>
            <button
              type="button"
              className="fy-density-btn mono"
              data-active={density === "comfortable" ? "true" : "false"}
              aria-pressed={density === "comfortable"}
              onClick={() => onDensity("comfortable")}
              title="Comfortable rows · 60px"
            >
              60
            </button>
          </div>
        </div>
      </header>

      <div className="fy-table-scroll">
        <table className="fy-table">
          <thead>
            <tr>
              <th scope="col" className="fy-col-play">
                <span className="fy-sr">Audition</span>
              </th>
              <th scope="col">Name</th>
              {compact ? null : <th scope="col">Tags</th>}
              <th scope="col" className="fy-col-format">
                Format
              </th>
              <th scope="col" className="fy-col-duration">
                Length
              </th>
            </tr>
          </thead>
          <tbody>
            {assets.map((asset) => {
              const modsFor = mods[asset.id];
              const tags = tagsFor(asset, modsFor);
              const selected = selectedId === asset.id;
              const playing = playingId === asset.id;
              return (
                <tr
                  key={asset.id}
                  data-selected={selected ? "true" : "false"}
                  data-playing={playing ? "true" : undefined}
                  data-on-shelf={
                    isOnShelf(asset, modsFor) ? "true" : undefined
                  }
                >
                  <td className="fy-col-play">
                    <button
                      type="button"
                      className="fy-row-art"
                      aria-label={
                        playing ? `Stop ${asset.filename}` : `Audition ${asset.filename}`
                      }
                      onClick={() => onAudition(asset.id)}
                    >
                      <Artwork asset={asset} variant="table" />
                    </button>
                  </td>
                  <th scope="row" className="fy-col-name">
                    <button
                      type="button"
                      className="fy-row-open"
                      onClick={() => onSelect(asset.id)}
                      title={`Open dossier · ${asset.filename}`}
                    >
                      <span className="fy-row-title">{asset.filename}</span>
                      <span className="fy-row-path mono">
                        {asset.folder}
                        <span className="fy-row-dot" aria-hidden>
                          ·
                        </span>
                        {asset.addedLabel}
                      </span>
                    </button>
                    <span className="fy-row-flags" aria-hidden>
                      {isFavorite(asset, modsFor) ? (
                        <span className="fy-row-flag" title="Favorite">
                          ★
                        </span>
                      ) : null}
                    </span>
                  </th>
                  {compact ? null : (
                    <td className="fy-col-tags">
                      {tags.length === 0 ? (
                        <span className="fy-row-untagged mono">untagged</span>
                      ) : (
                        <span className="fy-tag-inline">
                          {tags.slice(0, 2).map((tag) => (
                            <span
                              key={`${tag.name}-${tag.origin}`}
                              className="fy-tag-inline-item"
                              data-origin={tag.origin}
                            >
                              #{tag.name}
                            </span>
                          ))}
                          {tags.length > 2 ? (
                            <span className="fy-tag-inline-more mono">
                              +{tags.length - 2}
                            </span>
                          ) : null}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="fy-col-format">
                    <span className="fy-format mono">{asset.format}</span>
                  </td>
                  <td className="fy-col-duration mono">
                    {formatClock(asset.durationSec)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {assets.length === 0 ? (
          <p className="fy-table-empty">
            Nothing in this scope{query ? " matches that search" : ""}.
            {query ? (
              <button type="button" onClick={() => onQuery("")}>
                Clear search
              </button>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
