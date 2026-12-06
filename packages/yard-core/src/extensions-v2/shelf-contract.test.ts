import { describe, expect, it } from "vitest";

import { toCatalogEntry, type ExtensionV2CatalogEntry } from "./catalog";
import { ExtensionV2Host } from "./host";
import { immediateV2Result } from "./invocation";
import { libraryPorts } from "./test-helpers";
import { ExtensionV2Registry } from "./registry";
import {
  resolveV2Shelves,
  DEFAULT_V2_CONTRIBUTION_ORDER,
} from "./contributions";
import type { ExtensionV2Definition } from "./definition";
import {
  checkV2ShelfProducedValue,
  shelfContributionForCommand,
  shelfVerbCommandIds,
  shelfVisibleRows,
  v2ShelfPageCount,
  validateV2ShelfPage,
  type V2ShelfPage,
} from "./shelf-contract";

// Area: shelf contract. A shelf is data: one list command returning
// rows, declared verbs/tail that always execute as commands, and page
// validation shared by the host and the renderer.

const LIST = "shelf-ext.list";
const PROMOTE = "shelf-ext.promote";
const DISMISS = "shelf-ext.dismiss";
const CLEAR = "shelf-ext.clear";

function definition(): ExtensionV2Definition {
  return {
    id: "shelf-ext",
    name: "Shelf Ext",
    version: "1.0.0",
    apiVersion: 2,
    description: "Shelf contract fixture.",
    permissions: ["library:read", "tags:write"],
    commands: [
      { id: LIST, title: "List", description: "List rows.", scope: "global" },
      {
        id: PROMOTE,
        title: "Promote",
        description: "Promote a row.",
        scope: "global",
        destructive: true,
        input: {
          kind: "object",
          properties: { word: { kind: "string", minLength: 1 } },
          required: ["word"],
        },
      },
      { id: DISMISS, title: "Dismiss", description: "Dismiss a row.", scope: "global" },
      { id: CLEAR, title: "Clear", description: "Clear the shelf.", scope: "global" },
    ],
    contributions: [
      {
        id: "shelf-ext.shelf",
        type: "shelf",
        commandId: LIST,
        title: "Candidates",
        order: 5,
        shelf: {
          verbs: [
            { commandId: PROMOTE, label: "Accept", icon: "check" },
            { commandId: DISMISS, label: "Reject", icon: "close" },
          ],
          tail: { commandId: CLEAR, label: "Clear shelf", destructive: true, icon: "trash" },
          visibleRows: 3,
          emptyText: "Nothing queued",
        },
      },
    ],
  };
}

function validPage(): V2ShelfPage {
  return {
    items: [
      {
        id: "candidate:sunset",
        label: "sunset",
        status: { tone: "info", label: "3 hits" },
        lines: [
          { id: "source", label: "From", value: "filename token" },
          { id: "seen", label: "Seen", value: "3 times", tone: "muted" },
        ],
        verbs: [
          { commandId: PROMOTE, input: { word: "sunset" } },
          { commandId: DISMISS, input: { word: "sunset" }, destructive: true },
        ],
      },
    ],
    total: 4,
  };
}

describe("shelf page validation", () => {
  it("accepts a well-formed page and counts from total", () => {
    const page = validPage();
    expect(validateV2ShelfPage(page, [PROMOTE, DISMISS])).toBeNull();
    expect(v2ShelfPageCount(page)).toBe(4);
    expect(v2ShelfPageCount({ items: page.items })).toBe(1);
  });

  it("rejects malformed rows with a row-specific reason", () => {
    expect(validateV2ShelfPage(null, [PROMOTE])).toMatch(/must be an object/);
    expect(validateV2ShelfPage({ items: [{ id: "", label: "x" }] }, [])).toMatch(
      /row 0 needs a non-empty id/,
    );
    expect(
      validateV2ShelfPage(
        { items: [{ id: "a", label: "x" }, { id: "a", label: "y" }] },
        [],
      ),
    ).toMatch(/repeats id/);
    expect(
      validateV2ShelfPage({ items: [{ id: "a", label: "x", status: { tone: "loud", label: "s" } }] }, []),
    ).toMatch(/status tone/);
    expect(
      validateV2ShelfPage({ items: [{ id: "a", label: "x", lines: [{ id: "l", label: "" }] }] }, []),
    ).toMatch(/line 0 needs a non-empty label/);
  });

  it("rejects undeclared verbs, duplicate verbs, and oversized inputs", () => {
    const undeclared = {
      items: [{ id: "a", label: "x", verbs: [{ commandId: "shelf-ext.other" }] }],
    };
    expect(validateV2ShelfPage(undeclared, [PROMOTE])).toMatch(/does not declare/);

    const duplicate = {
      items: [
        {
          id: "a",
          label: "x",
          verbs: [{ commandId: PROMOTE }, { commandId: PROMOTE }],
        },
      ],
    };
    expect(validateV2ShelfPage(duplicate, [PROMOTE])).toMatch(/repeats command/);

    const oversized = {
      items: [
        {
          id: "a",
          label: "x",
          verbs: [{ commandId: PROMOTE, input: { text: "x".repeat(4_096) } }],
        },
      ],
    };
    expect(validateV2ShelfPage(oversized, [PROMOTE])).toMatch(/the limit is 4096/);
  });

  it("rejects a total below the returned row count", () => {
    expect(
      validateV2ShelfPage({ items: [{ id: "a", label: "x" }], total: 0 }, []),
    ).toMatch(/cannot be smaller/);
  });
});

describe("shelf contribution resolution", () => {
  it("resolves verb metadata from declared commands and options", () => {
    const registry = new ExtensionV2Registry();
    registry.register(definition());
    const entry: ExtensionV2CatalogEntry = toCatalogEntry(definition());
    const shelves = resolveV2Shelves(
      [entry],
      { fileIds: [] },
      {
        isEnabled: (id) => id === "shelf-ext",
        capabilities: {},
        grantedPermissions: () => ["library:read", "tags:write"],
      },
    );
    expect(shelves).toHaveLength(1);
    const shelf = shelves[0]!;
    expect(shelf.key).toBe("v2:shelf-ext:shelf-ext.shelf");
    expect(shelf.title).toBe("Candidates");
    expect(shelf.order).toBe(5);
    expect(shelf.visibleRows).toBe(3);
    expect(shelf.emptyText).toBe("Nothing queued");
    expect(shelf.verbs).toEqual([
      { commandId: PROMOTE, label: "Accept", destructive: true, icon: "check" },
      { commandId: DISMISS, label: "Reject", destructive: false, icon: "close" },
    ]);
    expect(shelf.tail).toEqual({
      commandId: CLEAR,
      label: "Clear shelf",
      destructive: true,
      icon: "trash",
    });
    expect(shelf.availability).toEqual({ available: true });
  });

  it("omits unavailable shelves by default", () => {
    const entry = toCatalogEntry(definition());
    const shelves = resolveV2Shelves(
      [entry],
      { fileIds: [] },
      {
        isEnabled: () => false,
        capabilities: {},
        grantedPermissions: () => [],
      },
    );
    expect(shelves).toEqual([]);
    expect(DEFAULT_V2_CONTRIBUTION_ORDER).toBe(100);
  });

  it("finds the owning contribution and clamps the row cap", () => {
    const contribution = shelfContributionForCommand(definition(), LIST);
    expect(contribution?.id).toBe("shelf-ext.shelf");
    expect(shelfContributionForCommand(definition(), PROMOTE)).toBeNull();
    expect(shelfVerbCommandIds(contribution!)).toEqual([PROMOTE, DISMISS]);
    expect(shelfVisibleRows(contribution!)).toBe(3);
    expect(
      shelfVisibleRows({
        id: "x",
        type: "shelf",
        commandId: LIST,
        shelf: { visibleRows: 99 },
      }),
    ).toBe(20);
  });

  it("validates produced values only for shelf list commands", () => {
    expect(checkV2ShelfProducedValue(definition(), LIST, validPage())).toBeNull();
    expect(checkV2ShelfProducedValue(definition(), PROMOTE, { anything: true })).toBeNull();
    expect(
      checkV2ShelfProducedValue(definition(), LIST, { items: [{ id: "a" }] }),
    ).toMatch(/row 0 needs a non-empty label/);
  });
});

describe("host shelf validation", () => {
  function host(handler: () => ReturnType<typeof immediateV2Result>) {
    const registry = new ExtensionV2Registry();
    registry.register(definition());
    const instance = new ExtensionV2Host({
      registry,
      isEnabled: () => true,
      capabilities: {},
      grantedPermissions: () => ["library:read", "tags:write"],
      ports: libraryPorts([]),
    });
    instance.registerHandler("shelf-ext", LIST, handler);
    return instance;
  }

  it("returns a valid shelf page", async () => {
    const instance = host(() => immediateV2Result(validPage()));
    const result = await instance.execute({
      extensionId: "shelf-ext",
      commandId: LIST,
      selection: { fileIds: [] },
    });
    expect(result).toMatchObject({ ok: true });
  });

  it("rejects a malformed page instead of rendering it", async () => {
    const instance = host(() => immediateV2Result({ items: [{ id: "a" }] }));
    const result = await instance.execute({
      extensionId: "shelf-ext",
      commandId: LIST,
      selection: { fileIds: [] },
    });
    expect(result).toMatchObject({
      ok: false,
      code: "result-invalid",
    });
    if (!result.ok) expect(result.message).toMatch(/invalid shelf page/);
  });
});

describe("shelf contribution registration", () => {
  it("rejects an undeclared verb command", () => {
    const broken = definition();
    broken.contributions![0]!.shelf!.verbs = [
      { commandId: "shelf-ext.missing", label: "Ghost" },
    ];
    const registry = new ExtensionV2Registry();
    expect(() => registry.register(broken)).toThrow(/unknown command/);
  });

  it("rejects shelf options on a non-shelf contribution", () => {
    const broken = definition();
    broken.contributions!.push({
      id: "shelf-ext.palette",
      type: "command-palette",
      commandId: LIST,
      shelf: { verbs: [] },
    });
    const registry = new ExtensionV2Registry();
    expect(() => registry.register(broken)).toThrow(/shelf options only apply/);
  });

  it("rejects an out-of-range row cap", () => {
    const broken = definition();
    broken.contributions![0]!.shelf!.visibleRows = 0;
    const registry = new ExtensionV2Registry();
    expect(() => registry.register(broken)).toThrow(/visibleRows/);
  });
});
