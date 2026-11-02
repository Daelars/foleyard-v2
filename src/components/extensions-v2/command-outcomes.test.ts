// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAutoTagV2Definition } from "@foleyard/auto-tag-v2";
import { createDropRulesV2Definition } from "@foleyard/drop-rules-v2";
import { createFolderJanitorV2Definition } from "@foleyard/folder-janitor-v2";
import { createLibraryGathererV2Definition } from "@foleyard/library-gatherer-v2";
import { createMakePackV2Definition } from "@foleyard/make-pack-v2";
import { createSmartCollectionsV2Definition } from "@foleyard/smart-collections-v2";
import { createSoundShelfV2Definition } from "@foleyard/sound-shelf-v2";

import { SOUND_SHELF_CHANGED_EVENT } from "@/lib/shelf-events";

import {
  canOfferV2Command,
  routeForV2Command,
  runV2CommandOutcome,
  type V2CommandOpeners,
} from "./command-outcomes";

// Area: v2 command outcomes. A picked command must open the surface or
// dialog that carries it, or run and report the value it returned; the old
// palette answered everything else with one fixed "completed" toast and
// dropped the body on the floor.

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

const { toast } = await import("sonner");

const DEFINITIONS = [
  createAutoTagV2Definition(),
  createSoundShelfV2Definition(),
  createSmartCollectionsV2Definition(),
  createDropRulesV2Definition(),
  createFolderJanitorV2Definition(),
  createLibraryGathererV2Definition(),
  createMakePackV2Definition(),
];

/**
 * Palette commands the UI does not offer on purpose: apply and prepare-drag
 * need a staging or destination grant that only the drop menu can supply.
 */
const DELIBERATELY_HIDDEN = new Set([
  "drop-rules-v2:drop-rules-v2.apply",
  "drop-rules-v2:drop-rules-v2.prepare-drag",
]);

function immediate(value: unknown) {
  return { ok: true, outcome: { kind: "immediate", value } };
}

function stubFetch(body: unknown) {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => body,
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function allOpeners(overrides: V2CommandOpeners = {}): V2CommandOpeners {
  return {
    openJanitor: () => {},
    openGather: () => {},
    openDropPreview: () => {},
    openSaveSearch: () => {},
    showShelf: () => {},
    showAutoTag: () => {},
    openExtensionSettings: () => {},
    requestClearShelf: () => {},
    ...overrides,
  };
}

describe("v2 command routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives every offered palette command an outcome", () => {
    for (const definition of DEFINITIONS) {
      const palette = (definition.contributions ?? []).filter(
        (contribution) => contribution.type === "command-palette",
      );
      expect(palette.length, `${definition.id} contributes no palette command`)
        .toBeGreaterThan(0);
      for (const contribution of palette) {
        const key = `${definition.id}:${contribution.commandId}`;
        const route = routeForV2Command(definition.id, contribution.commandId);
        if (DELIBERATELY_HIDDEN.has(key)) {
          expect(route, key).toBeNull();
        } else {
          expect(route, key).not.toBeNull();
        }
      }
    }
  });

  it("opens the surface each audited command belongs to", async () => {
    const openExtensionSettings = vi.fn();
    const showShelf = vi.fn();
    const showAutoTag = vi.fn();
    const fetchMock = stubFetch(immediate({}));
    const openers = allOpeners({
      openExtensionSettings,
      showShelf,
      showAutoTag,
    });

    await runV2CommandOutcome({
      extensionId: "drop-rules-v2",
      commandId: "drop-rules-v2.open-settings",
      title: "Configure Drop Rules",
      fileIds: [],
      openers,
    });
    await runV2CommandOutcome({
      extensionId: "sound-shelf-v2",
      commandId: "sound-shelf-v2.list",
      title: "List Shelf",
      fileIds: [],
      openers,
    });
    await runV2CommandOutcome({
      extensionId: "auto-tag-v2",
      commandId: "auto-tag-v2.clap-status",
      title: "CLAP model status",
      fileIds: [],
      openers,
    });
    await runV2CommandOutcome({
      extensionId: "auto-tag-v2",
      commandId: "auto-tag-v2.list-candidates",
      title: "List tag candidates",
      fileIds: [],
      openers,
    });

    expect(openExtensionSettings).toHaveBeenCalledTimes(1);
    expect(showShelf).toHaveBeenCalledTimes(1);
    expect(showAutoTag).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("arms the shelf confirmation instead of clearing the scratchpad", async () => {
    const showShelf = vi.fn();
    const requestClearShelf = vi.fn();
    const fetchMock = stubFetch(immediate({ added: 0, removed: 0, total: 0 }));

    await runV2CommandOutcome({
      extensionId: "sound-shelf-v2",
      commandId: "sound-shelf-v2.clear",
      title: "Clear Shelf",
      fileIds: [],
      openers: allOpeners({ showShelf, requestClearShelf }),
    });

    expect(showShelf).toHaveBeenCalledTimes(1);
    expect(requestClearShelf).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("runs a shelf mutation and reports the returned counts", async () => {
    stubFetch(immediate({ added: 2, removed: 0, total: 5 }));
    const changed = vi.fn();
    window.addEventListener(SOUND_SHELF_CHANGED_EVENT, changed);

    await runV2CommandOutcome({
      extensionId: "sound-shelf-v2",
      commandId: "sound-shelf-v2.add-selected",
      title: "Add to Shelf",
      fileIds: ["a", "b"],
      openers: allOpeners(),
    });

    window.removeEventListener(SOUND_SHELF_CHANGED_EVENT, changed);
    expect(toast.success).toHaveBeenCalledWith(
      "Added 2 sounds to the Shelf (5 sounds on the Shelf).",
    );
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("reports what the index removal removed", async () => {
    stubFetch(immediate({ removed: 3, marked: [], unknownIds: ["x"] }));

    await runV2CommandOutcome({
      extensionId: "folder-janitor-v2",
      commandId: "folder-janitor-v2.remove-files",
      title: "Remove from Index (v2)",
      fileIds: ["a", "b", "c"],
      openers: allOpeners(),
    });

    expect(toast.success).toHaveBeenCalledWith(
      "Removed 3 sounds from the Library index, 1 id unknown.",
    );
  });

  it("reports tag-file and preview results from the returned value", async () => {
    const fetchMock = stubFetch(
      immediate({
        planned: ["a.wav -> boom", "b.wav -> boom"],
        untaggedFileIds: ["c"],
        candidates: [],
        missing: [],
        taggedCount: 2,
      }),
    );

    await runV2CommandOutcome({
      extensionId: "auto-tag-v2",
      commandId: "auto-tag-v2.preview",
      title: "Preview auto-tag",
      fileIds: ["a", "b", "c"],
      openers: allOpeners(),
    });

    expect(toast.success).toHaveBeenCalledWith(
      "Would tag 2 sounds, 1 sound unmatched.",
    );
    // The selection is the command's input, not just its envelope selection.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body,
    ) as { input?: unknown; selection: { fileIds: string[] } };
    expect(body.input).toEqual({ fileIds: ["a", "b", "c"] });
    expect(body.selection.fileIds).toEqual(["a", "b", "c"]);
  });

  it("does not claim a review plan applied", async () => {
    stubFetch({
      ok: true,
      outcome: { kind: "review-required", planId: "plan_1" },
    });

    await runV2CommandOutcome({
      extensionId: "auto-tag-v2",
      commandId: "auto-tag-v2.tag-files",
      title: "Auto-tag files",
      fileIds: ["a"],
      openers: allOpeners(),
    });

    expect(toast.message).toHaveBeenCalledWith(
      "“Auto-tag files” is waiting for review.",
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("refuses a command with no outcome instead of running it", async () => {
    const fetchMock = stubFetch(immediate({}));

    await runV2CommandOutcome({
      extensionId: "drop-rules-v2",
      commandId: "drop-rules-v2.apply",
      title: "Apply Drop Rules",
      fileIds: ["a"],
      openers: allOpeners(),
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      "“Apply Drop Rules” has no outcome this view can show; it was not run.",
    );
  });

  it("will not offer a surface the renderer has no opener for", () => {
    const route = routeForV2Command("sound-shelf-v2", "sound-shelf-v2.list");
    expect(route).not.toBeNull();
    if (!route) return;
    expect(canOfferV2Command(route, allOpeners(), false)).toBe(true);
    expect(canOfferV2Command(route, {}, false)).toBe(false);

    const tagFiles = routeForV2Command("auto-tag-v2", "auto-tag-v2.tag-files");
    expect(tagFiles).not.toBeNull();
    if (!tagFiles) return;
    expect(canOfferV2Command(tagFiles, allOpeners(), false)).toBe(false);
    expect(canOfferV2Command(tagFiles, allOpeners(), true)).toBe(true);
  });
});
