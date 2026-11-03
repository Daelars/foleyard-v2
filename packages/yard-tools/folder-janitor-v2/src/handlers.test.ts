import { describe, expect, it } from "vitest";

import {
  createV2ExtendedOperations,
  createV2OperationServices,
  ExtensionV2Host,
  ExtensionV2Registry,
  V2GrantStore,
  validateV2Value,
  type ExtensionV2Definition,
  type IndexedAudioFile,
  type V2DirectoryEntry,
  type V2FolderScanPorts,
  type V2HostServices,
  type V2LibraryMutationPorts,
  type V2LibraryReadPorts,
  type V2PathIo,
  type V2ShelfPage,
  validateV2ShelfPage,
} from "yard-core";

import {
  createFolderJanitorV2Definition,
  FOLDER_JANITOR_V2_DELETE_FOLDERS,
  FOLDER_JANITOR_V2_ID,
  FOLDER_JANITOR_V2_LIST_SHELF,
  FOLDER_JANITOR_V2_REMOVE_ALL_FINDINGS,
  FOLDER_JANITOR_V2_REMOVE_FILES,
  FOLDER_JANITOR_V2_REMOVE_FINDING,
  FOLDER_JANITOR_V2_SCAN_LIBRARY,
  registerFolderJanitorV2Handlers,
  type FolderJanitorV2DeleteResult,
  type FolderJanitorV2RemoveResult,
  type FolderJanitorV2ScanResult,
} from "./index";

// Area: extension v2 J4 (#179). Folder Janitor v2 handlers through the
// real host: index-derived issues + empty-folder + missing-file from
// the bounded folder walk, remove-files via the mutation op, and the
// destructive delete-folders plan contract (review gate, revalidated
// deletion, non-empty refusal), plus permission denial and the
// no-v1-imports boundary.

const FULL = [
  "library:read",
  "library:write",
  "files:read",
  "files:delete",
  "settings:read",
  "settings:write",
];

function record(id: string, overrides?: Partial<IndexedAudioFile>): IndexedAudioFile {
  return {
    id,
    path: `/lib/${id}.wav`,
    filename: `${id}.wav`,
    libraryRoot: "/lib",
    directory: null,
    format: "wav",
    duration: 60,
    sampleRate: 44100,
    bitDepth: 16,
    channels: 2,
    fileSize: 2048,
    isFavorite: false,
    removedAt: null,
    lastScannedAt: "2026-09-06T00:00:00.000Z",
    mtimeMs: 1,
    ...overrides,
  };
}

function fakePathIo(existing: string[]): V2PathIo {
  const known = new Set(existing);
  return {
    realpath: async (candidate) => {
      if (!known.has(candidate)) {
        throw Object.assign(new Error(`ENOENT: ${candidate}`), { code: "ENOENT" });
      }
      return candidate;
    },
    lstat: async (candidate) => ({ exists: known.has(candidate), isLink: false }),
  };
}

const FILES: IndexedAudioFile[] = [
  record("a"),
  record("tiny", { path: "/lib/tiny.wav", filename: "tiny.wav", fileSize: 100 }),
  record("zero", { path: "/lib/zero.wav", filename: "zero.wav", fileSize: 0 }),
  record("weird", { path: "/lib/w.xyz", filename: "w.xyz", format: "xyz" }),
  record("dupe1", { path: "/lib/dupe.wav", filename: "dupe.wav" }),
  record("dupe2", { path: "/lib/sub/dupe.wav", filename: "dupe.wav", directory: "/lib/sub" }),
  record("gone", { path: "/lib/gone.wav", filename: "gone.wav" }),
];

function dirEntry(name: string, path: string, kind: "file" | "directory"): V2DirectoryEntry {
  return { name, path, kind, size: kind === "file" ? 2048 : null };
}

type World = {
  host: ExtensionV2Host;
  removed: string[];
  markedRemoved: string[];
  calls: { getFile: number; getFiles: number };
  listRequests: Array<{ path: string; withSizes: boolean | undefined }>;
  definition: ExtensionV2Definition;
};

function world(overrides?: { granted?: string[] }): World {
  const definition = createFolderJanitorV2Definition();
  const registry = new ExtensionV2Registry();
  registry.register(definition);
  const granted = overrides?.granted ?? FULL;
  const files = FILES.map((file) => ({ ...file }));
  const byId = new Map(files.map((file) => [file.id, file]));
  const calls = { getFile: 0, getFiles: 0 };
  const library: V2LibraryReadPorts = {
    getFileById: (id) => {
      calls.getFile += 1;
      return byId.get(id) ?? null;
    },
    getFilesByIds: (ids) => {
      calls.getFiles += 1;
      return ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []));
    },
    listPage: () => ({ files, nextCursor: null }),
  };
  const tree = new Map<string, V2DirectoryEntry[]>([
    [
      "/lib",
      [
        dirEntry("a.wav", "/lib/a.wav", "file"),
        dirEntry("tiny.wav", "/lib/tiny.wav", "file"),
        dirEntry("zero.wav", "/lib/zero.wav", "file"),
        dirEntry("w.xyz", "/lib/w.xyz", "file"),
        dirEntry("dupe.wav", "/lib/dupe.wav", "file"),
        dirEntry("empty", "/lib/empty", "directory"),
        dirEntry("sub", "/lib/sub", "directory"),
      ],
    ],
    ["/lib/empty", []],
    ["/lib/sub", [dirEntry("dupe.wav", "/lib/sub/dupe.wav", "file")]],
  ]);
  const removed: string[] = [];
  const knownPaths = [
    "/lib",
    "/lib/empty",
    "/lib/sub",
    "/lib/a.wav",
    "/lib/tiny.wav",
    "/lib/zero.wav",
    "/lib/w.xyz",
    "/lib/dupe.wav",
    "/lib/sub/dupe.wav",
  ];
  const folderPorts: V2FolderScanPorts = {
    libraryRoots: () => ["/lib"],
    pathIo: () => fakePathIo(knownPaths),
    listDirectory: async (canonical, options) => {
      listRequests.push({ path: canonical, withSizes: options?.withSizes });
      const entries = tree.get(canonical);
      if (!entries) throw Object.assign(new Error(`ENOENT: ${canonical}`), { code: "ENOENT" });
      return entries.map((entry) => ({ ...entry }));
    },
    removeEmptyDirectory: async (canonical) => {
      removed.push(canonical);
      tree.delete(canonical);
    },
  };
  const markedRemoved: string[] = [];
  const listRequests: Array<{ path: string; withSizes: boolean | undefined }> = [];
  const stateStore = new Map<string, unknown>();
  const mutationPorts: V2LibraryMutationPorts = {
    markRemovedByPaths: (paths) => {
      markedRemoved.push(...paths);
    },
    insertRecords: () => {},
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
        grants: new V2GrantStore(),
        library,
        files: {
          readFileBytes: async () => new Uint8Array(),
          copyFile: async () => {},
          writeFileBytes: async () => {},
          deleteFile: async () => {},
          exists: async () => false,
          libraryRoots: () => ["/lib"],
          pathIo: () => fakePathIo(knownPaths),
        },
        archive: { createZipArchive: async () => ({ bytesWritten: 0 }) },
        settings: { readRaw: () => undefined, writeRaw: () => {} },
        extensionState: {
          readAll: () => Object.fromEntries(stateStore),
          writeAll: (_extensionId, next) => {
            stateStore.clear();
            for (const [key, value] of Object.entries(next)) {
              stateStore.set(key, value);
            }
          },
        },
        settingsDeclarations: definition.settings,
      }),
      ...createV2ExtendedOperations({
        extensionId: binding.extensionId,
        effectivePermissions: binding.effectivePermissions,
        library,
        mutations: mutationPorts,
        folders: folderPorts,
      }),
    }),
  };
  const host = new ExtensionV2Host(services);
  registerFolderJanitorV2Handlers(host);
  return { host, removed, markedRemoved, calls, listRequests, definition };
}

function immediateValue<T>(result: unknown): T {
  expect(result).toMatchObject({ ok: true });
  const outcome = (result as { outcome: { kind: string; value: unknown } }).outcome;
  expect(outcome.kind).toBe("immediate");
  return outcome.value as T;
}

describe("folder-janitor-v2 scan-library", () => {
  it("reports index-derived issues, empty folders, and missing files", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: FOLDER_JANITOR_V2_ID,
      commandId: FOLDER_JANITOR_V2_SCAN_LIBRARY,
      input: {},
      selection: {},
    });
    const value = immediateValue<FolderJanitorV2ScanResult>(result);
    expect(value.scannedFiles).toBe(FILES.length);
    expect(value.scannedRoots).toEqual(["/lib"]);
    const byKind = new Map<string, string[]>();
    value.issueKinds.forEach((kind, index) => {
      const list = byKind.get(kind) ?? [];
      list.push(value.issueFileIds[index]!);
      byKind.set(kind, list);
    });
    expect(byKind.get("broken")).toEqual(["zero"]);
    expect(byKind.get("tiny-file")).toEqual(["tiny"]);
    expect(byKind.get("weird-format")).toEqual(["weird"]);
    expect(byKind.get("duplicate")?.[0]).toBe("dupe1,dupe2");
    expect(value.issueKinds).toContain("empty-folder");
    expect(byKind.get("missing-file")).toEqual(["gone"]);
    expect(value.truncated).toBe(false);
    // The walk only needs names and kinds, so no per-file stat.
    expect(w.listRequests.length).toBeGreaterThan(0);
    expect(w.listRequests.every((request) => request.withSizes === false)).toBe(true);
    const command = w.definition.commands.find((c) => c.id === FOLDER_JANITOR_V2_SCAN_LIBRARY)!;
    expect(validateV2Value(command.result!, value, "result")).toBeNull();
  });

  it("denies the scan without files:read", async () => {
    const w = world({ granted: ["library:read", "settings:read"] });
    const result = await w.host.execute({
      extensionId: FOLDER_JANITOR_V2_ID,
      commandId: FOLDER_JANITOR_V2_SCAN_LIBRARY,
      input: {},
      selection: {},
    });
    expect(result.ok).toBe(false);
  });
});

describe("folder-janitor-v2 remove-files", () => {
  it("marks selected sounds removed from the index", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: FOLDER_JANITOR_V2_ID,
      commandId: FOLDER_JANITOR_V2_REMOVE_FILES,
      input: {},
      selection: { fileIds: ["a", "tiny"] },
    });
    const value = immediateValue<FolderJanitorV2RemoveResult>(result);
    expect(value.removed).toBe(2);
    expect(value.marked.sort()).toEqual(["a", "tiny"]);
    expect(w.markedRemoved.sort()).toEqual(["/lib/a.wav", "/lib/tiny.wav"]);
  });
});

describe("folder-janitor-v2 delete-folders plan contract", () => {
  it("previews a review plan, then deletes only after review", async () => {
    const w = world();
    const first = await w.host.execute({
      extensionId: FOLDER_JANITOR_V2_ID,
      commandId: FOLDER_JANITOR_V2_DELETE_FOLDERS,
      input: { folders: ["/lib/empty"] },
      selection: {},
    });
    expect(first.ok).toBe(true);
    if (!first.ok || first.outcome.kind !== "review-required") {
      throw new Error("expected a review-required outcome");
    }
    expect(w.removed).toEqual([]);
    const reviewed = w.host.reviewPlan(first.outcome.planId);
    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) throw new Error("expected review payload");
    expect(reviewed.review.destructive).toBe(true);
    const applied = await w.host.applyPlan(first.outcome.planId, {
      targets: reviewed.review.targets,
      options: reviewed.review.options,
    });
    const value = immediateValue<FolderJanitorV2DeleteResult>(applied);
    expect(value.deleted).toBe(1);
    expect(value.deletedPaths).toEqual(["/lib/empty"]);
    expect(w.removed).toEqual(["/lib/empty"]);
  });

  it("rejects an unreviewed destructive apply", async () => {
    const w = world();
    const first = await w.host.execute({
      extensionId: FOLDER_JANITOR_V2_ID,
      commandId: FOLDER_JANITOR_V2_DELETE_FOLDERS,
      input: { folders: ["/lib/empty"] },
      selection: {},
    });
    if (!first.ok || first.outcome.kind !== "review-required") {
      throw new Error("expected a review-required outcome");
    }
    const applied = await w.host.applyPlan(first.outcome.planId, {
      targets: { fileIds: [] },
      options: { folders: ["/lib/empty"] },
    });
    expect(applied.ok).toBe(false);
    if (!applied.ok) expect(applied.code).toBe("review-required");
    expect(w.removed).toEqual([]);
  });

  it("fails a non-empty folder with a reason instead of deleting it", async () => {
    const w = world();
    const first = await w.host.execute({
      extensionId: FOLDER_JANITOR_V2_ID,
      commandId: FOLDER_JANITOR_V2_DELETE_FOLDERS,
      input: { folders: ["/lib/sub"] },
      selection: {},
    });
    if (!first.ok || first.outcome.kind !== "review-required") {
      throw new Error("expected a review-required outcome");
    }
    const reviewed = w.host.reviewPlan(first.outcome.planId);
    if (!reviewed.ok) throw new Error("expected review payload");
    const applied = await w.host.applyPlan(first.outcome.planId, {
      targets: reviewed.review.targets,
      options: reviewed.review.options,
    });
    const value = immediateValue<FolderJanitorV2DeleteResult>(applied);
    expect(value.deleted).toBe(0);
    expect(value.failedPaths).toEqual(["/lib/sub"]);
    expect(value.failedReasons[0]).toMatch(/no longer empty|only empty/i);
    expect(w.removed).toEqual([]);
  });
});

describe("folder-janitor-v2 shelf", () => {
  async function scanLibrary(w: World) {
    return immediateValue<FolderJanitorV2ScanResult>(
      await w.host.execute({
        extensionId: FOLDER_JANITOR_V2_ID,
        commandId: FOLDER_JANITOR_V2_SCAN_LIBRARY,
        input: {},
        selection: {},
      }),
    );
  }

  async function listShelf(w: World, input: Record<string, unknown> = {}) {
    return immediateValue<V2ShelfPage>(
      await w.host.execute({
        extensionId: FOLDER_JANITOR_V2_ID,
        commandId: FOLDER_JANITOR_V2_LIST_SHELF,
        input,
        selection: {},
      }),
    );
  }

  it("is empty until a scan has run", async () => {
    const w = world();
    const page = await listShelf(w);
    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
  });

  it("lists the latest scan's tiny, empty and unusual-format sounds", async () => {
    const w = world();
    await scanLibrary(w);
    const page = await listShelf(w);
    expect(page.total).toBe(3);
    expect(page.items.map((item) => item.label).sort()).toEqual([
      "tiny.wav",
      "w.xyz",
      "zero.wav",
    ]);
    const byLabel = new Map(page.items.map((item) => [item.label, item]));
    expect(byLabel.get("tiny.wav")?.status).toEqual({ tone: "warn", label: "Tiny" });
    expect(byLabel.get("zero.wav")?.status).toEqual({ tone: "warn", label: "Empty" });
    expect(byLabel.get("w.xyz")?.status).toEqual({ tone: "warn", label: "Format" });
    expect(byLabel.get("tiny.wav")?.lines?.map((line) => line.id)).toEqual([
      "in",
      "size",
      "why",
    ]);
    expect(byLabel.get("tiny.wav")?.lines?.map((line) => line.value)).toEqual([
      "/lib",
      "100 B",
      "File is smaller than 1024 bytes.",
    ]);
    expect(byLabel.get("w.xyz")?.lines?.find((line) => line.id === "size")?.value).toBe("2 KB");
    expect(byLabel.get("tiny.wav")?.verbs).toEqual([
      { commandId: FOLDER_JANITOR_V2_REMOVE_FINDING, input: { fileIds: ["tiny"] } },
    ]);
    // Duplicates, missing files and empty folders stay out of the shelf.
    expect(page.items).toHaveLength(3);
    // Listing writes nothing.
    expect(w.markedRemoved).toEqual([]);
    expect(validateV2ShelfPage(page, [FOLDER_JANITOR_V2_REMOVE_FINDING])).toBeNull();
  });

  it("caps the page while the badge total reports every finding", async () => {
    const w = world();
    await scanLibrary(w);
    const page = await listShelf(w, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(3);
  });

  it("resolves every finding with one batched lookup, not one per id", async () => {
    const w = world();
    await scanLibrary(w);
    w.calls.getFile = 0;
    w.calls.getFiles = 0;
    const page = await listShelf(w);
    expect(page.total).toBe(3);
    expect(w.calls.getFiles).toBe(1);
    expect(w.calls.getFile).toBe(0);
  });

  it("removes one finding through the row's verb and drops the row", async () => {
    const w = world();
    await scanLibrary(w);
    const tiny = (await listShelf(w)).items.find((item) => item.label === "tiny.wav")!;
    const remove = tiny.verbs!.find(
      (verb) => verb.commandId === FOLDER_JANITOR_V2_REMOVE_FINDING,
    )!;
    const removed = immediateValue<FolderJanitorV2RemoveResult>(
      await w.host.execute({
        extensionId: FOLDER_JANITOR_V2_ID,
        commandId: remove.commandId,
        input: remove.input,
        selection: {},
      }),
    );
    expect(removed.removed).toBe(1);
    expect(w.markedRemoved).toEqual(["/lib/tiny.wav"]);
    const after = await listShelf(w);
    expect(after.items.map((item) => item.label)).not.toContain("tiny.wav");
    expect(after.total).toBe(2);
  });

  it("removes every listed finding through the tail command", async () => {
    const w = world();
    await scanLibrary(w);
    const removed = immediateValue<FolderJanitorV2RemoveResult>(
      await w.host.execute({
        extensionId: FOLDER_JANITOR_V2_ID,
        commandId: FOLDER_JANITOR_V2_REMOVE_ALL_FINDINGS,
        selection: {},
      }),
    );
    expect(removed.removed).toBe(3);
    expect(w.markedRemoved.sort()).toEqual(["/lib/tiny.wav", "/lib/w.xyz", "/lib/zero.wav"]);
    expect((await listShelf(w)).items).toEqual([]);
  });

  it("keeps the shelf behind the same permission preflight as any command", async () => {
    const w = world({ granted: ["settings:read"] });
    const result = await w.host.execute({
      extensionId: FOLDER_JANITOR_V2_ID,
      commandId: FOLDER_JANITOR_V2_LIST_SHELF,
      input: {},
      selection: {},
    });
    expect(result).toMatchObject({ ok: false, code: "permission-denied" });
  });

  it("declares the shelf contribution for the sidebar", () => {
    const definition = createFolderJanitorV2Definition();
    const shelf = definition.contributions?.find(
      (contribution) => contribution.type === "shelf",
    );
    expect(shelf?.commandId).toBe(FOLDER_JANITOR_V2_LIST_SHELF);
    expect(shelf?.shelf?.verbs?.map((verb) => verb.commandId)).toEqual([
      FOLDER_JANITOR_V2_REMOVE_FINDING,
    ]);
    expect(shelf?.shelf?.tail?.commandId).toBe(FOLDER_JANITOR_V2_REMOVE_ALL_FINDINGS);
    expect(shelf?.shelf?.tail?.label).toBe("Remove all");
    expect(shelf?.shelf?.visibleRows).toBe(3);
  });
});
