import { describe, expect, it } from "vitest";

import {
  buildEffectiveV2Catalog,
  createV2ExtendedOperations,
  createV2OperationServices,
  ExtensionV2Host,
  ExtensionV2Registry,
  resolveV2PointContributions,
  validateV2Value,
  type ExtensionV2Definition,
  type IndexedAudioFile,
  type V2HostServices,
  type V2LibraryReadPorts,
  type V2ShelfPage,
  type V2ShelfPorts,
} from "yard-core";

import {
  createSoundShelfV2Definition,
  registerSoundShelfV2Handlers,
  SOUND_SHELF_V2_ADD,
  SOUND_SHELF_V2_CLEAR,
  SOUND_SHELF_V2_ID,
  SOUND_SHELF_V2_LIST,
  SOUND_SHELF_V2_LIST_SHELF,
  SOUND_SHELF_V2_PLAY,
  SOUND_SHELF_V2_REMOVE,
  SOUND_SHELF_V2_UNSHELVE,
  type SoundShelfV2ListResult,
  type SoundShelfV2MutationResult,
} from "./index";

// Area: extension v2 S2 (#177). Sound Shelf v2 handlers through the
// real host preflight with an in-memory shelf store: add/remove/clear/
// list, add validation against the Library index (nothing stored on
// reject), read-time repair of unindexed entries, per-extension
// isolation via the op, result-schema validation, permission denial,
// and the no-v1-imports boundary.

const FULL_PERMISSIONS = ["library:read"];

function record(id: string, overrides?: Partial<IndexedAudioFile>): IndexedAudioFile {
  return {
    id,
    path: `/lib/${id}.mp3`,
    filename: `${id}.mp3`,
    libraryRoot: "/lib",
    directory: null,
    format: "mp3",
    duration: 60,
    sampleRate: 44100,
    bitDepth: 16,
    channels: 2,
    fileSize: 4,
    isFavorite: false,
    removedAt: null,
    lastScannedAt: "2026-09-06T00:00:00.000Z",
    mtimeMs: 1,
    ...overrides,
  };
}

type World = {
  host: ExtensionV2Host;
  store: Map<string, string[]>;
  definition: ExtensionV2Definition;
  calls: {
    getFile: string[];
    getFilesByIds: string[][];
  };
};

function world(overrides?: {
  granted?: string[];
  files?: IndexedAudioFile[];
  seed?: string[];
}): World {
  const definition = createSoundShelfV2Definition();
  const registry = new ExtensionV2Registry();
  registry.register(definition);
  const granted = overrides?.granted ?? FULL_PERMISSIONS;
  const files = overrides?.files ?? [record("a"), record("b"), record("c")];
  const byId = new Map(files.map((file) => [file.id, file]));
  const calls = {
    getFile: [] as string[],
    getFilesByIds: [] as string[][],
  };
  const library: V2LibraryReadPorts = {
    getFileById: (id) => {
      calls.getFile.push(id);
      return byId.get(id) ?? null;
    },
    getFilesByIds: (ids) => {
      calls.getFilesByIds.push([...ids]);
      return ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []));
    },
    listPage: () => ({ files, nextCursor: null }),
  };
  const store = new Map<string, string[]>();
  if (overrides?.seed) store.set(SOUND_SHELF_V2_ID, [...overrides.seed]);
  const shelfPorts: V2ShelfPorts = {
    readIds: (extensionId) => [...(store.get(extensionId) ?? [])],
    writeIds: (extensionId, ids) => {
      store.set(extensionId, [...ids]);
    },
  };
  const services: V2HostServices = {
    registry,
    isEnabled: () => true,
    capabilities: {},
    grantedPermissions: () => [...granted],
    ports: library,
    authorizeGrant: () => ({ ok: true }),
    createOperations: (binding) => ({
      ...createV2OperationServices({
        ...binding,
        grants: { authorize: () => ({ ok: false, message: "no grants in this port" }) } as never,
        library,
        files: {
          readFileBytes: async () => new Uint8Array(),
          copyFile: async () => {},
          writeFileBytes: async () => {},
          deleteFile: async () => {},
          exists: async () => false,
          libraryRoots: () => ["/lib"],
          pathIo: () => ({
            realpath: async (p) => p,
            lstat: async () => ({ exists: true, isLink: false }),
          }),
        },
        archive: { createZipArchive: async () => ({ bytesWritten: 0 }) },
        settings: { readRaw: () => undefined, writeRaw: () => {} },
        extensionState: { readAll: () => ({}), writeAll: () => {} },
      }),
      ...createV2ExtendedOperations({
        extensionId: binding.extensionId,
        effectivePermissions: binding.effectivePermissions,
        library,
        shelf: shelfPorts,
      }),
    }),
  };
  const host = new ExtensionV2Host(services);
  registerSoundShelfV2Handlers(host);
  return { host, store, definition, calls };
}

function immediateValue<T>(result: unknown): T {
  expect(result).toMatchObject({ ok: true });
  const outcome = (result as { outcome: { kind: string; value: unknown } }).outcome;
  expect(outcome.kind).toBe("immediate");
  return outcome.value as T;
}

async function run(
  world: World,
  commandId: string,
  fileIds: string[],
): Promise<unknown> {
  return world.host.execute({
    extensionId: SOUND_SHELF_V2_ID,
    commandId,
    input: {},
    selection: { fileIds },
  });
}

describe("sound-shelf-v2 add/remove/clear/list", () => {
  it("adds selected sounds and persists the shelf", async () => {
    const w = world();
    const value = immediateValue<SoundShelfV2MutationResult>(
      await run(w, SOUND_SHELF_V2_ADD, ["a", "b"]),
    );
    expect(value).toEqual({ added: 2, removed: 0, total: 2 });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a", "b"]);
    const command = w.definition.commands.find((c) => c.id === SOUND_SHELF_V2_ADD)!;
    expect(validateV2Value(command.result!, value, "result")).toBeNull();
  });

  it("dedupes re-adds so the shelf never doubles an entry", async () => {
    const w = world({ seed: ["a"] });
    const value = immediateValue<SoundShelfV2MutationResult>(
      await run(w, SOUND_SHELF_V2_ADD, ["a", "b"]),
    );
    expect(value).toEqual({ added: 1, removed: 0, total: 2 });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a", "b"]);
  });

  it("removes selected sounds and reports the remaining total", async () => {
    const w = world({ seed: ["a", "b", "c"] });
    const value = immediateValue<SoundShelfV2MutationResult>(
      await run(w, SOUND_SHELF_V2_REMOVE, ["b"]),
    );
    expect(value).toEqual({ added: 0, removed: 1, total: 2 });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a", "c"]);
  });

  it("clears the whole shelf", async () => {
    const w = world({ seed: ["a", "b"] });
    const value = immediateValue<SoundShelfV2MutationResult>(
      await run(w, SOUND_SHELF_V2_CLEAR, []),
    );
    expect(value).toEqual({ added: 0, removed: 2, total: 0 });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual([]);
  });

  it("lists the shelf and prunes entries that left the Library index", async () => {
    const w = world({ files: [record("a"), record("c")], seed: ["a", "gone", "c"] });
    const value = immediateValue<SoundShelfV2ListResult>(await run(w, SOUND_SHELF_V2_LIST, []));
    expect(value.ids).toEqual(["a", "c"]);
    expect(value.repaired).toEqual(["gone"]);
    expect(value.total).toBe(2);
    // The repaired list is written back so the scratchpad never
    // accumulates dead entries.
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a", "c"]);
    const command = w.definition.commands.find((c) => c.id === SOUND_SHELF_V2_LIST)!;
    expect(validateV2Value(command.result!, value, "result")).toBeNull();
  });
});

describe("sound-shelf-v2 shelf", () => {
  async function listShelf(w: World, input: Record<string, unknown> = {}) {
    return immediateValue<V2ShelfPage>(
      await w.host.execute({
        extensionId: SOUND_SHELF_V2_ID,
        commandId: SOUND_SHELF_V2_LIST_SHELF,
        input,
        selection: { fileIds: [] },
      }),
    );
  }

  async function runVerb(
    w: World,
    commandId: string,
    input: Record<string, unknown>,
  ) {
    return w.host.execute({
      extensionId: SOUND_SHELF_V2_ID,
      commandId,
      input,
      selection: { fileIds: [] },
    });
  }

  it("lists the shelved files as rows with play and unshelve verbs", async () => {
    const w = world({ seed: ["a", "b"] });
    const page = await listShelf(w);
    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.label)).toEqual(["a.mp3", "b.mp3"]);
    const a = page.items[0]!;
    expect(a.id).toBe("a");
    expect(a.value).toBe("1:00");
    expect(a.lines?.map((line) => line.id)).toEqual(["folder", "format"]);
    expect(a.lines?.[1].value).toBe("MP3 / 44.1 kHz");
    expect(a.verbs?.map((verb) => verb.commandId)).toEqual([
      SOUND_SHELF_V2_PLAY,
      SOUND_SHELF_V2_UNSHELVE,
    ]);
    expect(a.verbs?.map((verb) => verb.input)).toEqual([
      { fileId: "a" },
      { fileId: "a" },
    ]);
    // Listing writes nothing and leaves the scratchpad untouched.
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a", "b"]);
  });

  it("caps the page while the badge total reports the whole shelf", async () => {
    const w = world({ seed: ["a", "b", "c"] });
    const page = await listShelf(w, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(3);
  });

  it("repairs unindexed sounds before building rows", async () => {
    const w = world({ files: [record("a"), record("c")], seed: ["a", "gone", "c"] });
    const page = await listShelf(w);
    expect(page.items.map((item) => item.id)).toEqual(["a", "c"]);
    expect(page.total).toBe(2);
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a", "c"]);
  });

  it("resolves liveness and the visible page in two batched reads", async () => {
    const w = world({ seed: ["a", "b", "c"] });
    const page = await listShelf(w, { limit: 2 });
    expect(page.items.map((item) => item.id)).toEqual(["a", "b"]);
    expect(page.total).toBe(3);
    // One batch for the whole shelf's liveness, one for just the page rows.
    expect(w.calls.getFilesByIds).toEqual([
      ["a", "b", "c"],
      ["a", "b"],
    ]);
    // No per-id point lookup anywhere on the list path.
    expect(w.calls.getFile).toEqual([]);
  });

  it("runs the row's play verb and returns the live audition target", async () => {
    const w = world({ seed: ["a"] });
    const row = (await listShelf(w)).items[0]!;
    const play = row.verbs!.find(
      (verb) => verb.commandId === SOUND_SHELF_V2_PLAY,
    )!;
    const value = immediateValue<{ fileId: string; filename: string }>(
      await runVerb(w, play.commandId, play.input as Record<string, unknown>),
    );
    expect(value).toEqual({ fileId: "a", filename: "a.mp3" });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a"]);
  });

  it("rejects play for a sound that is not in the Library index", async () => {
    const w = world({ seed: ["a"] });
    const result = await runVerb(w, SOUND_SHELF_V2_PLAY, { fileId: "gone" });
    expect(result).toMatchObject({ ok: false, code: "input-invalid" });
  });

  it("unshelves exactly the row's sound and reports the remaining total", async () => {
    const w = world({ seed: ["a", "b"] });
    const row = (await listShelf(w)).items[0]!;
    const unshelve = row.verbs!.find(
      (verb) => verb.commandId === SOUND_SHELF_V2_UNSHELVE,
    )!;
    const value = immediateValue<SoundShelfV2MutationResult>(
      await runVerb(w, unshelve.commandId, unshelve.input as Record<string, unknown>),
    );
    expect(value).toEqual({ added: 0, removed: 1, total: 1 });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["b"]);
    expect((await listShelf(w)).items.map((item) => item.id)).toEqual(["b"]);
  });

  it("rejects unshelving a stale row instead of reporting a false success", async () => {
    const w = world({ seed: ["a"] });
    const result = await runVerb(w, SOUND_SHELF_V2_UNSHELVE, { fileId: "b" });
    expect(result).toMatchObject({ ok: false, code: "input-invalid" });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a"]);
  });

  it("clears the whole shelf through the declared tail verb", async () => {
    const w = world({ seed: ["a", "b"] });
    const value = immediateValue<SoundShelfV2MutationResult>(
      await runVerb(w, SOUND_SHELF_V2_CLEAR, {}),
    );
    expect(value).toEqual({ added: 0, removed: 2, total: 0 });
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual([]);
  });

  it("keeps the shelf and its verbs behind the same permission preflight", async () => {
    const w = world({ granted: [], seed: ["a"] });
    for (const [commandId, input] of [
      [SOUND_SHELF_V2_LIST_SHELF, {}],
      [SOUND_SHELF_V2_PLAY, { fileId: "a" }],
      [SOUND_SHELF_V2_UNSHELVE, { fileId: "a" }],
    ] as const) {
      const result = await runVerb(w, commandId, input);
      expect(result).toMatchObject({ ok: false, code: "permission-denied" });
    }
    expect(w.store.get(SOUND_SHELF_V2_ID)).toEqual(["a"]);
  });

  it("declares the shelf contribution for the V8 sidebar", () => {
    const definition = createSoundShelfV2Definition();
    const shelf = definition.contributions?.find(
      (contribution) => contribution.type === "shelf",
    );
    expect(shelf?.commandId).toBe(SOUND_SHELF_V2_LIST_SHELF);
    expect(shelf?.shelf?.verbs?.map((verb) => verb.commandId)).toEqual([
      SOUND_SHELF_V2_PLAY,
      SOUND_SHELF_V2_UNSHELVE,
    ]);
    expect(shelf?.shelf?.tail).toMatchObject({
      commandId: SOUND_SHELF_V2_CLEAR,
      label: "Clear shelf",
      destructive: true,
    });
    expect(shelf?.shelf?.visibleRows).toBe(3);
  });
});

describe("sound-shelf-v2 boundaries", () => {
  it("rejects a removed selected record before writing to the shelf", async () => {
    const w = world({ files: [record("gone", { removedAt: "2026-09-06T00:00:00.000Z" })] });
    const result = await run(w, SOUND_SHELF_V2_ADD, ["gone"]);
    expect((result as { ok: boolean }).ok).toBe(false);
    expect(w.store.has(SOUND_SHELF_V2_ID)).toBe(false);
  });

  it("denies execution when library:read is not approved", async () => {
    const w = world({ granted: [] });
    const result = await run(w, SOUND_SHELF_V2_ADD, ["a"]);
    expect((result as { ok: boolean }).ok).toBe(false);
    expect(w.store.has(SOUND_SHELF_V2_ID)).toBe(false);
  });

  it("exposes commands through the generic contribution points", () => {
    const { definition } = world();
    const registry = new ExtensionV2Registry();
    registry.register(definition);
    const catalog = buildEffectiveV2Catalog(registry, () => [...FULL_PERMISSIONS]);
    const ui = {
      isEnabled: () => true,
      capabilities: {},
      grantedPermissions: () => [...FULL_PERMISSIONS],
    };
    const fileMenu = resolveV2PointContributions(catalog.entries, "context-menu", { fileIds: ["a"] }, ui);
    expect(fileMenu.map((item) => item.commandId).sort()).toEqual(
      [SOUND_SHELF_V2_ADD, SOUND_SHELF_V2_REMOVE].sort(),
    );
    const sidebar = resolveV2PointContributions(catalog.entries, "sidebar", { fileIds: [] }, ui);
    expect(sidebar.map((item) => item.commandId)).toEqual([SOUND_SHELF_V2_LIST]);
  });
});
