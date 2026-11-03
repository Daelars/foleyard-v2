import { describe, expect, it } from "vitest";

import {
  buildEffectiveV2Catalog,
  createV2ExtendedOperations,
  createV2OperationServices,
  ExtensionV2Host,
  ExtensionV2Registry,
  resolveV2PointContributions,
  type Collection,
  type ExtensionV2Definition,
  type IndexedAudioFile,
  type V2CollectionPorts,
  type V2HostServices,
  type V2LibraryReadPorts,
  type V2ShelfPage,
} from "yard-core";

import {
  createSmartCollectionsV2Definition,
  registerSmartCollectionsV2Handlers,
  SMART_COLLECTIONS_V2_DELETE_COLLECTION,
  SMART_COLLECTIONS_V2_ID,
  SMART_COLLECTIONS_V2_LIST_SHELF,
  SMART_COLLECTIONS_V2_SAVE_SEARCH,
} from "./index";

// Area: extension v2 C3 (#178). Smart Collections v2 save-search
// through the real host preflight with an in-memory collections port
// that mirrors the app adapter (validates the query, rejects invalid
// queries with a reason). Covers a successful save, invalid-query
// rejection (never a silent empty Collection), missing name/query,
// result-schema validation, permission denial, and the no-v1-imports
// boundary.

const FULL_PERMISSIONS = ["collections:read", "collections:write", "library:read"];

function record(id: string): IndexedAudioFile {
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
  };
}

/** Extract the trimmed `q` from the stored filter JSON, or null. */
function extractQuery(filter: string): string | null {
  try {
    const parsed = JSON.parse(filter) as { q?: unknown };
    return typeof parsed.q === "string" && parsed.q.trim() ? parsed.q.trim() : null;
  } catch {
    return null;
  }
}

type World = {
  host: ExtensionV2Host;
  collections: Map<string, Collection>;
  definition: ExtensionV2Definition;
  calls: {
    countSmart: number;
    countSmartMany: number;
    batchIds: string[] | null;
  };
};

function world(overrides?: {
  granted?: string[];
  invalidQuery?: string;
  withoutBatchCounts?: boolean;
}): World {
  const definition = createSmartCollectionsV2Definition();
  const registry = new ExtensionV2Registry();
  registry.register(definition);
  const granted = overrides?.granted ?? FULL_PERMISSIONS;
  const files = [record("a")];
  const byId = new Map(files.map((file) => [file.id, file]));
  const library: V2LibraryReadPorts = {
    getFileById: (id) => byId.get(id) ?? null,
    getFilesByIds: (ids) => ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : [])),
    listPage: () => ({ files, nextCursor: null }),
  };
  const store = new Map<string, Collection>();
  let seq = 0;
  const countFor = (id: string): number | null => {
    // Mirror the app repository: count active filenames containing `q`.
    const query = extractQuery(store.get(id)?.filter ?? "");
    if (!query) return null;
    return files.filter((file) => file.filename.includes(query)).length;
  };
  const calls: World["calls"] = { countSmart: 0, countSmartMany: 0, batchIds: null };
  const collectionPorts: V2CollectionPorts = {
    list: () => [...store.values()],
    get: (id) => store.get(id) ?? null,
    countSmart: (id) => {
      calls.countSmart += 1;
      return countFor(id);
    },
    ...(overrides?.withoutBatchCounts
      ? {}
      : {
          countSmartMany: (ids: string[]) => {
            calls.countSmartMany += 1;
            calls.batchIds = [...ids];
            return new Map(ids.map((id) => [id, countFor(id)]));
          },
        }),
    createSmart: (name, filter) => {
      // Mirror the app adapter: an invalid query fails with a reason
      // instead of creating a Collection that matches nothing.
      const query = extractQuery(filter);
      if (!query || (overrides?.invalidQuery && query === overrides.invalidQuery)) {
        throw new Error(
          `Smart Collection query ${JSON.stringify(filter)} is invalid; save a query the search box accepts.`,
        );
      }
      const id = `c${(seq += 1)}`;
      store.set(id, { id, name, isSmart: true, filter, fileCount: 0 } as Collection);
      return id;
    },
    updateSmartFilter: () => {},
    attachFile: () => {},
    detachFile: () => {},
    deleteCollection: (id) => {
      store.delete(id);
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
        grants: { authorize: () => ({ ok: false, message: "no grants" }) } as never,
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
        collections: collectionPorts,
      }),
    }),
  };
  const host = new ExtensionV2Host(services);
  registerSmartCollectionsV2Handlers(host);
  return { host, collections: store, definition, calls };
}

async function save(world: World, input: Record<string, unknown>): Promise<unknown> {
  return world.host.execute({
    extensionId: SMART_COLLECTIONS_V2_ID,
    commandId: SMART_COLLECTIONS_V2_SAVE_SEARCH,
    input,
    selection: {},
  });
}

describe("smart-collections-v2 save-search", () => {
  it("rejects an invalid query with a reason, never a silent empty collection", async () => {
    const w = world({ invalidQuery: "((" });
    const result = await save(w, { name: "Broken", query: "((" });
    expect((result as { ok: boolean }).ok).toBe(false);
    if (!(result as { ok: boolean }).ok) {
      expect((result as { code: string; message: string }).code).toBe("input-invalid");
      expect((result as { message: string }).message).toMatch(/invalid/i);
    }
    expect(w.collections.size).toBe(0);
  });

  it("rejects a blank query before touching collections", async () => {
    const w = world();
    const result = await save(w, { name: "Empty", query: "   " });
    expect((result as { ok: boolean }).ok).toBe(false);
    expect(w.collections.size).toBe(0);
  });

  it("denies execution when collections:write is not approved", async () => {
    const w = world({ granted: ["collections:read", "library:read"] });
    const result = await save(w, { name: "Kicks", query: "kick" });
    expect((result as { ok: boolean }).ok).toBe(false);
    expect(w.collections.size).toBe(0);
  });
});

describe("smart-collections-v2 shelf", () => {
  function immediate<T>(result: unknown): T {
    expect(result).toMatchObject({ ok: true, outcome: { kind: "immediate" } });
    return (result as { outcome: { value: unknown } }).outcome.value as T;
  }

  async function listShelf(w: World, input: Record<string, unknown> = {}) {
    return immediate<V2ShelfPage>(
      await w.host.execute({
        extensionId: SMART_COLLECTIONS_V2_ID,
        commandId: SMART_COLLECTIONS_V2_LIST_SHELF,
        input,
        selection: { fileIds: [] },
      }),
    );
  }

  async function saveNamed(w: World, name: string, query: string) {
    await save(w, { name, query });
  }

  it("lists saved smart collections with real counts and criteria", async () => {
    const w = world();
    await saveNamed(w, "Kicks", "kick");
    await saveNamed(w, "A sounds", "a");
    w.collections.set("regular-1", {
      id: "regular-1",
      name: "Regular",
      isSmart: false,
      filter: null,
      fileCount: 9,
    } as Collection);

    const page = await listShelf(w);
    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.label)).toEqual(["A sounds", "Kicks"]);

    const a = page.items.find((item) => item.label === "A sounds")!;
    expect(a.status).toEqual({ tone: "info", label: "1 file" });
    expect(a.lines).toEqual([
      { id: "criteria", label: "Name contains", value: "a" },
    ]);
    expect(a.verbs).toEqual([
      {
        commandId: SMART_COLLECTIONS_V2_DELETE_COLLECTION,
        input: { collectionId: a.id, confirm: true },
      },
    ]);

    const kicks = page.items.find((item) => item.label === "Kicks")!;
    expect(kicks.status).toEqual({ tone: "muted", label: "0 files" });
    expect(kicks.lines?.[0].value).toBe("kick");
  });

  it("caps the page while the badge total reports every smart collection", async () => {
    const w = world();
    await saveNamed(w, "One", "a");
    await saveNamed(w, "Two", "a");
    await saveNamed(w, "Three", "a");
    const page = await listShelf(w, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(3);
  });

  it("resolves the whole page in one batched count, never one call per row", async () => {
    const w = world();
    await saveNamed(w, "Kicks A", "kick");
    await saveNamed(w, "Kicks B", "kick");
    await saveNamed(w, "A sounds", "a");
    w.collections.set("broken", {
      id: "broken",
      name: "Broken",
      isSmart: true,
      filter: "not-json",
      fileCount: 0,
    } as Collection);

    const page = await listShelf(w);
    expect(page.total).toBe(4);
    expect(w.calls.countSmartMany).toBe(1);
    expect(w.calls.countSmart).toBe(0);
    // Only the rendered page's ids cross the port, as a single call.
    expect(w.calls.batchIds).toEqual(page.items.map((item) => item.id));
    expect(page.items.find((item) => item.label === "A sounds")!.status).toEqual({
      tone: "info",
      label: "1 file",
    });
    expect(page.items.find((item) => item.label === "Broken")!.status).toEqual({
      tone: "muted",
      label: "0 files",
    });
  });

  it("caps the batched count at the rendered page", async () => {
    const w = world();
    await saveNamed(w, "One", "a");
    await saveNamed(w, "Two", "a");
    await saveNamed(w, "Three", "a");
    const page = await listShelf(w, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(w.calls.batchIds).toEqual([page.items[0].id]);
  });

  it("falls back to per-collection counts on hosts without a batch port", async () => {
    const w = world({ withoutBatchCounts: true });
    await saveNamed(w, "Kicks", "kick");
    await saveNamed(w, "A sounds", "a");
    const page = await listShelf(w);
    expect(w.calls.countSmartMany).toBe(0);
    expect(w.calls.countSmart).toBe(2);
    expect(page.items.map((item) => item.status?.label)).toEqual(["1 file", "0 files"]);
  });

  it("deletes through the row's verb and leaves sounds untouched", async () => {
    const w = world();
    await saveNamed(w, "Kicks", "kick");
    const page = await listShelf(w);
    const row = page.items[0];
    const remove = row.verbs!.find(
      (verb) => verb.commandId === SMART_COLLECTIONS_V2_DELETE_COLLECTION,
    )!;
    const result = immediate<{ collectionId: string; deleted: boolean }>(
      await w.host.execute({
        extensionId: SMART_COLLECTIONS_V2_ID,
        commandId: remove.commandId,
        input: remove.input,
        selection: { fileIds: [] },
      }),
    );
    expect(result).toEqual({ collectionId: row.id, deleted: true });
    expect(w.collections.has(row.id)).toBe(false);
    expect((await listShelf(w)).items).toEqual([]);
  });

  it("rejects a delete without confirmation or outside the smart shelf", async () => {
    const w = world();
    await saveNamed(w, "Kicks", "kick");
    const smartId = [...w.collections.keys()][0]!;

    const unconfirmed = await w.host.execute({
      extensionId: SMART_COLLECTIONS_V2_ID,
      commandId: SMART_COLLECTIONS_V2_DELETE_COLLECTION,
      input: { collectionId: smartId, confirm: false },
      selection: { fileIds: [] },
    });
    expect(unconfirmed).toMatchObject({ ok: false, code: "input-invalid" });
    expect(w.collections.has(smartId)).toBe(true);

    w.collections.set("regular-1", {
      id: "regular-1",
      name: "Regular",
      isSmart: false,
      filter: null,
      fileCount: 0,
    } as Collection);
    const regular = await w.host.execute({
      extensionId: SMART_COLLECTIONS_V2_ID,
      commandId: SMART_COLLECTIONS_V2_DELETE_COLLECTION,
      input: { collectionId: "regular-1", confirm: true },
      selection: { fileIds: [] },
    });
    expect(regular).toMatchObject({ ok: false, code: "input-invalid" });
    expect(w.collections.has("regular-1")).toBe(true);
  });

  it("keeps the shelf and its verb behind the same permission preflight", async () => {
    const noRead = world({ granted: ["collections:write", "library:read"] });
    noRead.collections.set("c1", {
      id: "c1",
      name: "Kicks",
      isSmart: true,
      filter: JSON.stringify({ q: "kick" }),
      fileCount: 0,
    } as Collection);
    const deniedList = await noRead.host.execute({
      extensionId: SMART_COLLECTIONS_V2_ID,
      commandId: SMART_COLLECTIONS_V2_LIST_SHELF,
      input: {},
      selection: { fileIds: [] },
    });
    expect(deniedList).toMatchObject({ ok: false, code: "permission-denied" });

    const noWrite = world({ granted: ["collections:read", "library:read"] });
    noWrite.collections.set("c1", {
      id: "c1",
      name: "Kicks",
      isSmart: true,
      filter: JSON.stringify({ q: "kick" }),
      fileCount: 0,
    } as Collection);
    const deniedDelete = await noWrite.host.execute({
      extensionId: SMART_COLLECTIONS_V2_ID,
      commandId: SMART_COLLECTIONS_V2_DELETE_COLLECTION,
      input: { collectionId: "c1", confirm: true },
      selection: { fileIds: [] },
    });
    expect(deniedDelete).toMatchObject({ ok: false, code: "permission-denied" });
    expect(noWrite.collections.has("c1")).toBe(true);
  });

  it("declares the shelf contribution for the V8 sidebar", () => {
    const definition = createSmartCollectionsV2Definition();
    const shelf = definition.contributions?.find(
      (contribution) => contribution.type === "shelf",
    );
    expect(shelf?.commandId).toBe(SMART_COLLECTIONS_V2_LIST_SHELF);
    expect(shelf?.shelf?.verbs?.map((verb) => verb.commandId)).toEqual([
      SMART_COLLECTIONS_V2_DELETE_COLLECTION,
    ]);
    expect(shelf?.shelf?.verbs?.[0].destructive).toBe(true);
    expect(shelf?.shelf?.visibleRows).toBe(3);
  });
});

describe("smart-collections-v2 boundaries", () => {
  it("exposes save-search through the generic contribution points", () => {
    const { definition } = world();
    const registry = new ExtensionV2Registry();
    registry.register(definition);
    const catalog = buildEffectiveV2Catalog(registry, () => [...FULL_PERMISSIONS]);
    const ui = {
      isEnabled: () => true,
      capabilities: {},
      grantedPermissions: () => [...FULL_PERMISSIONS],
    };
    const sidebar = resolveV2PointContributions(catalog.entries, "sidebar", { fileIds: [] }, ui);
    expect(sidebar.map((item) => item.commandId)).toEqual([SMART_COLLECTIONS_V2_SAVE_SEARCH]);
    const palette = resolveV2PointContributions(catalog.entries, "palette", { fileIds: [] }, ui);
    expect(palette.map((item) => item.commandId)).toEqual([SMART_COLLECTIONS_V2_SAVE_SEARCH]);
  });
});
