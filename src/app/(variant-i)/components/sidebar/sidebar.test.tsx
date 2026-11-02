// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildEffectiveV2Catalog,
  ExtensionV2Registry,
  type ExtensionV2Definition,
} from "@yard-core";

import { resolveSidebarExtensions } from "./model";
import { SIDEBAR_PINS_STORAGE_KEY } from "./pins";
import { V3WorkspaceSidebar } from "./sidebar";

// Area: V8 sidebar (pieces 7 and 8). Places route to the existing views; the
// Extensions section exists only over today's `sidebar` contributions and
// only while an extension is enabled and approved; one accordion row is open
// at a time; pins are per device.

type SidebarProps = ComponentProps<typeof V3WorkspaceSidebar>;

function definition(input: {
  id: string;
  name: string;
  contributions: Array<{ id: string; title: string; order?: number }>;
}): ExtensionV2Definition {
  return {
    id: input.id,
    name: input.name,
    version: "1.0.0",
    apiVersion: 2,
    description: `${input.name} for tests.`,
    permissions: ["library:read"],
    commands: [{ id: `${input.id}.run`, title: "Run", description: "Run.", scope: "global" }],
    contributions: input.contributions.map((contribution) => ({
      id: contribution.id,
      type: "sidebar",
      commandId: `${input.id}.run`,
      title: contribution.title,
      ...(contribution.order !== undefined ? { order: contribution.order } : {}),
    })),
  };
}

const catalog = (() => {
  const registry = new ExtensionV2Registry();
  registry.register(
    definition({
      id: "auto-tag-v2",
      name: "Auto Tag v2",
      contributions: [
        { id: "auto-tag-v2.side-status", title: "Model status", order: 1 },
        { id: "auto-tag-v2.side-candidates", title: "Review candidates", order: 2 },
      ],
    }),
  );
  registry.register(
    definition({
      id: "sound-shelf-v2",
      name: "Sound Shelf v2",
      contributions: [{ id: "sound-shelf-v2.side-list", title: "Sound Shelf (v2)" }],
    }),
  );
  registry.register(
    definition({
      id: "make-pack-v2",
      name: "Make Pack v2",
      contributions: [{ id: "make-pack-v2.side-shelf", title: "Pack Shelf (v2)" }],
    }),
  );
  return buildEffectiveV2Catalog(registry, () => ["library:read"]);
})();

const allEnabled = {
  enabled: new Set(["auto-tag-v2", "sound-shelf-v2", "make-pack-v2"]),
  capabilities: [],
};

const extensions = resolveSidebarExtensions(catalog, allEnabled);

function baseProps(): SidebarProps {
  return {
    currentView: "all",
    selectedCollection: null,
    libraryCount: 12,
    favoritesCount: 3,
    tagsCount: 4,
    collections: [],
    hasLibrary: true,
    scanRunning: false,
    scanPhase: "idle",
    extensions,
    onSelectAll: vi.fn(),
    onSelectFavorites: vi.fn(),
    onSelectOrganize: vi.fn(),
    onSelectCollection: vi.fn(),
    onManageCollections: vi.fn(),
    onInvokeContribution: vi.fn(),
    onManageExtensions: vi.fn(),
    onOpenSettings: vi.fn(),
  };
}

function renderSidebar(overrides: Partial<SidebarProps> = {}) {
  const props = { ...baseProps(), ...overrides };
  const view = render(<V3WorkspaceSidebar {...props} />);
  return { ...view, props };
}

beforeEach(() => {
  window.localStorage.clear();
  // The running badge polls the job list; no jobs by default.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, jobs: [], nextCursor: null }),
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("V3WorkspaceSidebar places", () => {
  it("routes All files, Favorites and Tags to the existing views", () => {
    const { props } = renderSidebar();
    expect(screen.getByRole("button", { name: "All files, 12" }).getAttribute("aria-current")).toBe(
      "page",
    );

    fireEvent.click(screen.getByRole("button", { name: "Favorites, 3" }));
    expect(props.onSelectFavorites).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Tags, 4" }));
    expect(props.onSelectOrganize).toHaveBeenCalled();
  });

  it("opens a collection and marks the active one", () => {
    const { props } = renderSidebar({
      currentView: "collection",
      selectedCollection: "c2",
      collections: [
        { id: "c1", name: "Whooshes", fileCount: 8 },
        { id: "c2", name: "Rain", color: "#5aa9e6" },
      ],
    });

    expect(screen.getByRole("button", { name: "Rain" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "Whooshes, 8" }));
    expect(props.onSelectCollection).toHaveBeenCalledWith("c1");
  });

  it("shows the real scan pip in the count's slot while a scan runs", () => {
    renderSidebar({ scanRunning: true, scanPhase: "indexing" });
    expect(screen.getByRole("img", { name: /^Scanning/ })).toBeTruthy();
    expect(screen.queryByText("12")).toBeNull();
  });

  it("is places only before the first library folder exists", () => {
    renderSidebar({ hasLibrary: false, collections: [{ id: "c1", name: "Rain" }] });
    expect(screen.getByRole("button", { name: "All files, 12" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Tags/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Collections/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Extensions/ })).toBeNull();
  });

  it("walks the rows with the arrow keys from the single tab stop", () => {
    renderSidebar();
    const all = screen.getByRole("button", { name: "All files, 12" });
    const favorites = screen.getByRole("button", { name: "Favorites, 3" });
    expect(all.getAttribute("tabindex")).toBe("0");
    expect(favorites.getAttribute("tabindex")).toBe("-1");

    all.focus();
    fireEvent.keyDown(all, { key: "ArrowDown" });
    expect(document.activeElement).toBe(favorites);
  });
});

describe("V3WorkspaceSidebar extensions", () => {
  it("lists approved extensions and pins the defaults above More tools", () => {
    renderSidebar();
    expect(screen.getByRole("button", { name: "Auto Tag" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sound Shelf" })).toBeTruthy();
    // Make Pack is not pinned, so it waits behind the collapsed group.
    expect(screen.queryByRole("button", { name: "Make Pack" })).toBeNull();
    expect(screen.getByRole("button", { name: "More tools, 1" })).toBeTruthy();
  });

  it("hides an extension that is not enabled or not approved", () => {
    renderSidebar({
      extensions: resolveSidebarExtensions(catalog, {
        enabled: new Set(["sound-shelf-v2"]),
        capabilities: [],
      }),
    });
    expect(screen.queryByRole("button", { name: "Auto Tag" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sound Shelf" })).toBeTruthy();
  });

  it("opens one extension at a time and invokes its contributions", () => {
    const { props } = renderSidebar();

    fireEvent.click(screen.getByRole("button", { name: "Auto Tag" }));
    expect(screen.getByTitle("Model status")).toBeTruthy();
    expect(screen.getByTitle("Review candidates")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Sound Shelf" }));
    expect(screen.queryByTitle("Model status")).toBeNull();
    expect(screen.getByTitle("Sound Shelf (v2)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Auto Tag" }));
    fireEvent.click(screen.getByTitle("Review candidates"));
    expect(props.onInvokeContribution).toHaveBeenCalledWith(
      expect.objectContaining({ contributionId: "auto-tag-v2.side-candidates" }),
    );
  });

  it("opens More tools in place", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: "More tools, 1" }));
    expect(screen.getByRole("button", { name: "Make Pack" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Make Pack" }));
    expect(screen.getByTitle("Pack Shelf (v2)")).toBeTruthy();
  });

  it("shows a loaded count on the extension row", () => {
    renderSidebar({ extensionCounts: { "sound-shelf-v2": 7 } });
    expect(screen.getByRole("button", { name: "Sound Shelf, 7" })).toBeTruthy();
  });

  it("shows the running pip from the v2 job snapshot", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          ok: true,
          jobs: [{ extensionId: "sound-shelf-v2", state: "running" }],
          nextCursor: null,
        }),
      })),
    );
    renderSidebar();
    expect(await screen.findByRole("img", { name: "Running" })).toBeTruthy();
  });

  it("pins and unpins per device through localStorage", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: "Unpin Sound Shelf" }));
    expect(JSON.parse(window.localStorage.getItem(SIDEBAR_PINS_STORAGE_KEY) ?? "null")).toEqual([
      "auto-tag-v2",
    ]);

    cleanup();
    renderSidebar();
    expect(screen.queryByRole("button", { name: "Sound Shelf" })).toBeNull();
    expect(screen.getByRole("button", { name: "More tools, 2" })).toBeTruthy();
  });

  it("collapses the whole section from its head", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: /^Extensions/ }));
    expect(screen.queryByRole("button", { name: "Auto Tag" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Extensions/ }).getAttribute("aria-expanded")).toBe(
      "false",
    );
  });

  it("routes the manage buttons and the settings footer", () => {
    const { props } = renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: "Manage extensions" }));
    expect(props.onManageExtensions).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Manage collections" }));
    expect(props.onManageCollections).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(props.onOpenSettings).toHaveBeenCalled();
  });

  it("reports navigation so a mobile surface can close itself", () => {
    const onNavigate = vi.fn();
    const { props } = renderSidebar({ onNavigate });
    fireEvent.click(screen.getByRole("button", { name: "Favorites, 3" }));
    expect(props.onSelectFavorites).toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalled();
  });
});

