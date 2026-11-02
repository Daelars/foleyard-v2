// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildEffectiveV2Catalog,
  ExtensionV2Registry,
  type ExtensionV2Definition,
  type V2ShelfPage,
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

// A catalog whose Auto Tag row carries a shelf, so opening it mounts rows
// instead of the `sidebar` items. The list command is served by the fetch
// stub below; verbs run through the same execute route.
const SHELF_LIST = "auto-tag-v2.list-shelf";
const SHELF_ACCEPT = "auto-tag-v2.promote";
const SHELF_REJECT = "auto-tag-v2.dismiss";
const SHELF_CLEAR = "auto-tag-v2.clear-shelf";

const shelfCatalog = (() => {
  const registry = new ExtensionV2Registry();
  registry.register({
    id: "auto-tag-v2",
    name: "Auto Tag v2",
    version: "1.0.0",
    apiVersion: 2,
    description: "Auto Tag with a shelf.",
    permissions: ["library:read"],
    commands: [
      { id: SHELF_LIST, title: "List", description: "List.", scope: "global" },
      { id: SHELF_ACCEPT, title: "Accept", description: "Accept.", scope: "global" },
      { id: SHELF_REJECT, title: "Reject", description: "Reject.", scope: "global" },
      {
        id: SHELF_CLEAR,
        title: "Clear",
        description: "Clear.",
        scope: "global",
        destructive: true,
      },
    ],
    contributions: [
      {
        id: "auto-tag-v2.side-candidates",
        type: "sidebar",
        commandId: SHELF_ACCEPT,
        title: "Review candidates",
      },
      {
        id: "auto-tag-v2.shelf-candidates",
        type: "shelf",
        commandId: SHELF_LIST,
        title: "Candidates",
        shelf: {
          visibleRows: 3,
          verbs: [
            { commandId: SHELF_ACCEPT, label: "Accept", icon: "check" },
            { commandId: SHELF_REJECT, label: "Reject", icon: "close", destructive: true },
          ],
          tail: { commandId: SHELF_CLEAR, label: "Clear shelf", destructive: true },
        },
      },
    ],
  });
  return buildEffectiveV2Catalog(registry, () => ["library:read"]);
})();

const shelfExtensions = resolveSidebarExtensions(shelfCatalog, allEnabled);

function stubShelfApi(page: V2ShelfPage) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/extensions-v2/execute")) {
        return {
          ok: true,
          json: async () => ({ ok: true, outcome: { kind: "immediate", value: page } }),
        };
      }
      return { ok: true, json: async () => ({ ok: true, jobs: [], nextCursor: null }) };
    }),
  );
  return vi.mocked(fetch);
}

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

  it("shows the full library count instead of capping it at 999+", () => {
    renderSidebar({ libraryCount: 15877 });
    const row = screen.getByRole("button", { name: "All files, 15877" });
    expect(row.textContent).toContain("15877");
    expect(screen.queryByText("999+")).toBeNull();
  });

  it("marks Tags current only while the Tags list is open", () => {
    const { rerender, props } = renderSidebar({
      currentView: "organize",
      organizeTab: "collections",
    });
    const tagsRow = screen.getByRole("button", { name: "Tags, 4" });
    expect(tagsRow.getAttribute("aria-current")).toBeNull();

    rerender(<V3WorkspaceSidebar {...props} organizeTab="tags" />);
    expect(
      screen.getByRole("button", { name: "Tags, 4" }).getAttribute("aria-current"),
    ).toBe("page");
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

  it("lists regular collections expanded, with their colour and file count", () => {
    renderSidebar({
      collections: [
        { id: "c1", name: "Night Beds", color: "#8fb8e0", fileCount: 6 },
        { id: "c2", name: "Smart Rain", isSmart: true, fileCount: 0 },
      ],
    });

    const row = screen.getByRole("button", { name: "Night Beds, 6" });
    expect(row).toBeTruthy();
    // Smart collections are a saved-search extension, not a Collections row.
    expect(screen.queryByRole("button", { name: /Smart Rain/ })).toBeNull();
    const icon = row.querySelector(".v8sb-icon");
    expect(icon?.getAttribute("style")).toContain("color:");
  });

  it("collapses the Collections rows from the head", () => {
    renderSidebar({ collections: [{ id: "c1", name: "Night Beds", fileCount: 6 }] });
    fireEvent.click(screen.getByRole("button", { name: /^Collections/ }));
    expect(screen.queryByRole("button", { name: "Night Beds, 6" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Collections/ }).getAttribute("aria-expanded")).toBe(
      "false",
    );
  });

  it("shows the real scan pip in the count's slot while a scan runs", () => {
    renderSidebar({ scanRunning: true, scanPhase: "indexing" });
    expect(screen.getByRole("img", { name: /^Scanning/ })).toBeTruthy();
    expect(screen.queryByText("12")).toBeNull();
    // No elapsed clock: the column shows the real state it has, not a fake timer.
    expect(screen.queryByText(/\d\d:\d\d/)).toBeNull();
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

describe("V3WorkspaceSidebar column", () => {
  it("is 256px wide by default and exposes the resize handle", () => {
    renderSidebar({ resizable: true });
    const column = document.querySelector<HTMLElement>(".v8sb");
    expect(column?.style.width).toBe("256px");
    const handle = screen.getByRole("separator", { name: "Resize sidebar" });
    expect(handle.getAttribute("aria-valuenow")).toBe("256");
    expect(handle.getAttribute("aria-valuemin")).toBe("208");
    expect(handle.getAttribute("aria-valuemax")).toBe("380");
  });

  it("steps the width from the keyboard and clamps to the V8 range", () => {
    renderSidebar({ resizable: true });
    const column = document.querySelector<HTMLElement>(".v8sb");
    const handle = screen.getByRole("separator", { name: "Resize sidebar" });

    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(column?.style.width).toBe("272px");

    for (let step = 0; step < 20; step += 1) {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    }
    expect(column?.style.width).toBe("208px");

    for (let step = 0; step < 20; step += 1) {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
    }
    expect(column?.style.width).toBe("380px");
  });

  it("keeps the resize handle out of the dialog mount", () => {
    renderSidebar();
    expect(screen.queryByRole("separator", { name: "Resize sidebar" })).toBeNull();
  });
});

describe("V3WorkspaceSidebar shelves", () => {
  const page: V2ShelfPage = {
    total: 5,
    items: Array.from({ length: 5 }, (_, index) => ({
      id: `row-${index}`,
      label: index === 0 ? "field-may" : `candidate-${index}`,
      status: { tone: index === 0 ? ("warn" as const) : ("muted" as const), label: index === 0 ? "Duplicate" : "Suggested 2" },
      lines: [{ id: "from", label: "From", value: "filename token" }],
      verbs: [
        { commandId: SHELF_ACCEPT, input: { word: `row-${index}` } },
        { commandId: SHELF_REJECT, input: { word: `row-${index}` } },
      ],
    })),
  };

  it("mounts the resolved shelf under the open extension", async () => {
    const fetchMock = stubShelfApi(page);
    renderSidebar({ extensions: shelfExtensions });

    expect(screen.queryByText("field-may")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Auto Tag" }));

    expect(await screen.findByText("field-may")).toBeTruthy();
    expect(screen.getByText("Duplicate")).toBeTruthy();
    expect(screen.getAllByText("Suggested 2")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Show 2 more" })).toBeTruthy();
    // The `sidebar` items only stand in when no shelf exists.
    expect(screen.queryByTitle("Review candidates")).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/extensions-v2/execute",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("expands a row into its detail lines", async () => {
    stubShelfApi(page);
    renderSidebar({ extensions: shelfExtensions });
    fireEvent.click(screen.getByRole("button", { name: "Auto Tag" }));

    fireEvent.click(await screen.findByText("field-may"));
    expect(screen.getByText("From")).toBeTruthy();
    expect(screen.getByText("filename token")).toBeTruthy();
    expect(screen.queryByText("Duplicate")).toBeNull();
  });

  it("confirms a destructive verb inline before running it", async () => {
    const fetchMock = stubShelfApi(page);
    renderSidebar({ extensions: shelfExtensions });
    fireEvent.click(screen.getByRole("button", { name: "Auto Tag" }));

    fireEvent.click(await screen.findByRole("button", { name: "Reject field-may" }));
    expect(screen.getByRole("group", { name: "Reject" })).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([, init]) =>
        String((init as RequestInit | undefined)?.body ?? "").includes(SHELF_REJECT),
      ),
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Confirm reject" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, init]) =>
          String((init as RequestInit | undefined)?.body ?? "").includes(SHELF_REJECT),
        ),
      ).toBe(true),
    );
  });

  it("renders the shelf tail once every row is visible and confirms it", async () => {
    stubShelfApi({ total: 2, items: page.items.slice(0, 2) });
    renderSidebar({ extensions: shelfExtensions });
    fireEvent.click(screen.getByRole("button", { name: "Auto Tag" }));

    const tail = await screen.findByRole("button", { name: "Clear shelf" });
    fireEvent.click(tail);
    expect(screen.getByRole("group", { name: "Clear shelf" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirm clear shelf" })).toBeTruthy();
  });

  it("falls back to sidebar items for an extension without a shelf", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: "Sound Shelf" }));
    expect(screen.getByTitle("Sound Shelf (v2)")).toBeTruthy();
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

