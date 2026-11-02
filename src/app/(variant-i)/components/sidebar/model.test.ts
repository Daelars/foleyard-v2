import { describe, expect, it } from "vitest";

import {
  buildEffectiveV2Catalog,
  ExtensionV2Registry,
  type ExtensionV2Definition,
  type ExtensionV2Permission,
} from "@yard-core";

import {
  displayContributionTitle,
  displayExtensionName,
  resolveSidebarExtensions,
} from "./model";

// Area: V8 sidebar (piece 8). Rows come from today's `sidebar` contributions
// through the shared availability evaluator: enabled and approved only.

function definition(input: {
  id: string;
  name: string;
  permissions?: ExtensionV2Permission[];
  contributions: Array<{ id: string; title: string; order?: number }>;
}): ExtensionV2Definition {
  return {
    id: input.id,
    name: input.name,
    version: "1.0.0",
    apiVersion: 2,
    description: `${input.name} for tests.`,
    permissions: input.permissions ?? ["library:read"],
    commands: [
      { id: `${input.id}.run`, title: "Run", description: "Run.", scope: "global" },
    ],
    contributions: input.contributions.map((contribution) => ({
      id: contribution.id,
      type: "sidebar",
      commandId: `${input.id}.run`,
      title: contribution.title,
      ...(contribution.order !== undefined ? { order: contribution.order } : {}),
    })),
  };
}

const autoTag = definition({
  id: "auto-tag-v2",
  name: "Auto Tag v2",
  contributions: [
    { id: "auto-tag-v2.side-status", title: "Model status", order: 1 },
    { id: "auto-tag-v2.side-candidates", title: "Review candidates", order: 2 },
  ],
});
const soundShelf = definition({
  id: "sound-shelf-v2",
  name: "Sound Shelf v2",
  contributions: [{ id: "sound-shelf-v2.side-list", title: "Sound Shelf (v2)" }],
});
const makePack = definition({
  id: "make-pack-v2",
  name: "Make Pack v2",
  contributions: [{ id: "make-pack-v2.side-shelf", title: "Pack Shelf (v2)" }],
});

function catalogWith(grantedFor: (extensionId: string) => string[] = () => ["library:read"]) {
  const registry = new ExtensionV2Registry();
  registry.register(autoTag);
  registry.register(soundShelf);
  registry.register(makePack);
  return buildEffectiveV2Catalog(registry, grantedFor);
}

const allEnabled = {
  enabled: new Set(["auto-tag-v2", "sound-shelf-v2", "make-pack-v2"]),
  capabilities: [],
};

describe("display names", () => {
  it("drops the transitional v2 suffix the catalog still carries", () => {
    expect(displayExtensionName("Sound Shelf v2")).toBe("Sound Shelf");
    expect(displayExtensionName("Folder Janitor v2")).toBe("Folder Janitor");
    expect(displayExtensionName("Sound Shelf")).toBe("Sound Shelf");
    expect(displayContributionTitle("Pack Shelf (v2)")).toBe("Pack Shelf");
    expect(displayContributionTitle("Model status")).toBe("Model status");
  });
});

describe("resolveSidebarExtensions", () => {
  it("groups available sidebar contributions per extension in resolution order", () => {
    const extensions = resolveSidebarExtensions(catalogWith(), allEnabled);
    expect(extensions.map((extension) => extension.id)).toEqual([
      "auto-tag-v2",
      "make-pack-v2",
      "sound-shelf-v2",
    ]);
    expect(extensions[0].name).toBe("Auto Tag");
    expect(extensions[0].contributions.map((item) => item.title)).toEqual([
      "Model status",
      "Review candidates",
    ]);
    expect(extensions[2].contributions.map((item) => item.title)).toEqual(["Sound Shelf (v2)"]);
  });

  it("keeps only extensions that are enabled", () => {
    const extensions = resolveSidebarExtensions(catalogWith(), {
      enabled: new Set(["sound-shelf-v2"]),
      capabilities: [],
    });
    expect(extensions.map((extension) => extension.id)).toEqual(["sound-shelf-v2"]);
  });

  it("keeps only extensions whose declared permissions are approved", () => {
    const extensions = resolveSidebarExtensions(
      catalogWith((extensionId) =>
        extensionId === "auto-tag-v2" ? [] : ["library:read"],
      ),
      allEnabled,
    );
    expect(extensions.map((extension) => extension.id)).toEqual([
      "make-pack-v2",
      "sound-shelf-v2",
    ]);
  });

  it("returns nothing without a catalog", () => {
    expect(resolveSidebarExtensions(null, allEnabled)).toEqual([]);
  });

  it("attaches the extension's first available shelf", () => {
    const registry = new ExtensionV2Registry();
    registry.register({
      ...autoTag,
      commands: [
        ...autoTag.commands,
        {
          id: "auto-tag-v2.list-shelf",
          title: "Candidate shelf",
          description: "List candidates.",
          scope: "global",
        },
      ],
      contributions: [
        ...(autoTag.contributions ?? []),
        {
          id: "auto-tag-v2.shelf-candidates",
          type: "shelf",
          commandId: "auto-tag-v2.list-shelf",
          title: "Candidates",
          order: 10,
        },
      ],
    });
    registry.register(soundShelf);
    const extensions = resolveSidebarExtensions(
      buildEffectiveV2Catalog(registry, () => ["library:read"]),
      allEnabled,
    );

    expect(extensions[0].shelf?.commandId).toBe("auto-tag-v2.list-shelf");
    expect(extensions[1].shelf).toBeNull();
  });
});
