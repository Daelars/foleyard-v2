import { describe, expect, it } from "vitest";

import {
  createV2ExtendedOperations,
  createV2OperationServices,
  ExtensionV2Host,
  ExtensionV2Registry,
  V2GrantStore,
  V2JobCancelledError,
  V2SourceGrantStore,
  validateV2Value,
  type ExtensionV2Definition,
  type IndexedAudioFile,
  type V2DirectoryEntry,
  type V2FileContentPorts,
  type V2FolderScanPorts,
  type V2HostServices,
  type V2JobReporter,
  type V2LibraryMutationPorts,
  type V2LibraryReadPorts,
  type V2PathIo,
  type V2ShelfPage,
} from "yard-core";

import {
  createLibraryGathererV2Definition,
  LIBRARY_GATHERER_V2_DISMISS_SOURCE,
  LIBRARY_GATHERER_V2_GATHER,
  LIBRARY_GATHERER_V2_ID,
  LIBRARY_GATHERER_V2_LIST_SHELF,
  LIBRARY_GATHERER_V2_PREVIEW,
  registerLibraryGathererV2Handlers,
  type LibraryGathererV2DismissSourceResult,
  type LibraryGathererV2GatherResult,
  type LibraryGathererV2PreviewResult,
} from "./index";

// Area: extension v2 G5 (#180). Library Gatherer v2 handlers through the
// real host: source-grant walk + audio filter (preview), source→dest
// copy with never-overwrite (skip vs fail per skip-duplicates), index
// insert, job cancellation with owned-only cleanup, permission denial,
// and the no-v1-imports boundary.

const FULL = [
  "library:read",
  "library:write",
  "files:read",
  "files:copy",
  "settings:read",
  "settings:write",
];

function fakePathIo(existing: Set<string>): V2PathIo {
  return {
    realpath: async (candidate) => {
      if (!existing.has(candidate)) {
        throw Object.assign(new Error(`ENOENT: ${candidate}`), { code: "ENOENT" });
      }
      return candidate;
    },
    lstat: async (candidate) => ({ exists: existing.has(candidate), isLink: false }),
  };
}

function entry(name: string, path: string, kind: "file" | "directory"): V2DirectoryEntry {
  return { name, path, kind, size: kind === "file" ? 64 : null };
}

type World = {
  host: ExtensionV2Host;
  bytes: Map<string, Uint8Array>;
  inserted: Array<{ path: string; filename: string }>;
  listRequests: Array<{ path: string; withSizes: boolean | undefined }>;
  sourceGrantId: string;
  packSourceGrantId: string;
  destGrantId: string;
  stateStore: Map<string, unknown>;
  definition: ExtensionV2Definition;
};

function world(overrides?: {
  granted?: string[];
  destSeed?: string[];
  failReporterAfter?: number | null;
}): World {
  const definition = createLibraryGathererV2Definition();
  const registry = new ExtensionV2Registry();
  registry.register(definition);
  const granted = overrides?.granted ?? FULL;

  const bytes = new Map<string, Uint8Array>([
    ["/media/inbox/kick.wav", new TextEncoder().encode("kick")],
    ["/media/inbox/sub/snare.wav", new TextEncoder().encode("snare")],
    ["/media/inbox/notes.txt", new TextEncoder().encode("notes")],
    ["/media/pack-b/boom.wav", new TextEncoder().encode("boom")],
    ["/media/pack-b/tap.flac", new TextEncoder().encode("tap")],
    ...(overrides?.destSeed ?? []).map(
      (path) => [path, new TextEncoder().encode("existing")] as [string, Uint8Array],
    ),
  ]);
  const existing = new Set<string>([
    "/media",
    "/media/inbox",
    "/media/inbox/sub",
    "/media/pack-b",
    "/lib",
    ...bytes.keys(),
  ]);

  const tree = new Map<string, V2DirectoryEntry[]>([
    [
      "/media/inbox",
      [
        entry("kick.wav", "/media/inbox/kick.wav", "file"),
        entry("notes.txt", "/media/inbox/notes.txt", "file"),
        entry("sub", "/media/inbox/sub", "directory"),
      ],
    ],
    ["/media/inbox/sub", [entry("snare.wav", "/media/inbox/sub/snare.wav", "file")]],
    [
      "/media/pack-b",
      [
        entry("boom.wav", "/media/pack-b/boom.wav", "file"),
        entry("tap.flac", "/media/pack-b/tap.flac", "file"),
      ],
    ],
  ]);

  const files: IndexedAudioFile[] = [];
  const library: V2LibraryReadPorts = {
    getFileById: () => null,
    getFilesByIds: () => [],
    listPage: () => ({ files, nextCursor: null }),
  };

  const filePorts: V2FileContentPorts = {
    readFileBytes: async (path) => bytes.get(path) ?? new Uint8Array(),
    copyFile: async (source, dest) => {
      const data = bytes.get(source);
      if (!data) throw new Error(`ENOENT: copy source missing: ${source}`);
      bytes.set(dest, data);
      existing.add(dest);
    },
    writeFileBytes: async (dest, data) => {
      bytes.set(dest, data);
      existing.add(dest);
    },
    deleteFile: async (path) => {
      bytes.delete(path);
      existing.delete(path);
    },
    exists: async (path) => bytes.has(path),
    libraryRoots: () => ["/lib"],
    pathIo: () => fakePathIo(existing),
  };

  const listRequests: Array<{ path: string; withSizes: boolean | undefined }> = [];
  const folderPorts: V2FolderScanPorts = {
    libraryRoots: () => ["/lib"],
    pathIo: () => fakePathIo(existing),
    listDirectory: async (canonical, options) => {
      listRequests.push({ path: canonical, withSizes: options?.withSizes });
      const found = tree.get(canonical);
      if (!found) throw Object.assign(new Error(`ENOENT: ${canonical}`), { code: "ENOENT" });
      return found.map((item) => ({ ...item }));
    },
    removeEmptyDirectory: async () => {},
  };

  const inserted: Array<{ path: string; filename: string }> = [];
  const mutationPorts: V2LibraryMutationPorts = {
    markRemovedByPaths: () => {},
    insertRecords: (records) => {
      for (const record of records) inserted.push({ path: record.path, filename: record.filename });
    },
  };

  const grants = new V2GrantStore();
  const destGrant = grants.issue(LIBRARY_GATHERER_V2_ID, "/lib");
  const sources = new V2SourceGrantStore();
  const sourceGrant = sources.issue(LIBRARY_GATHERER_V2_ID, "/media/inbox");
  const packSourceGrant = sources.issue(LIBRARY_GATHERER_V2_ID, "/media/pack-b");
  const stateStore = new Map<string, unknown>();

  const failAfter = overrides?.failReporterAfter ?? null;
  let reporterCalls = 0;

  const services: V2HostServices = {
    registry,
    isEnabled: () => true,
    capabilities: {},
    grantedPermissions: () => [...granted],
    ports: library,
    authorizeGrant: (grantId, extensionId) => {
      const authorized = grants.authorize(grantId, extensionId);
      return authorized.ok ? { ok: true } : { ok: false, message: authorized.message };
    },
    createOperations: (binding) => {
      const reporter: V2JobReporter | undefined = binding.reporter
        ? {
            reportProgress: (completed, total) => {
              reporterCalls += 1;
              if (failAfter !== null && reporterCalls > failAfter) {
                throw new V2JobCancelledError("cancelled for the test");
              }
              binding.reporter!.reportProgress(completed, total);
            },
            throwIfCancelled: () => binding.reporter!.throwIfCancelled(),
          }
        : undefined;
      return {
        ...createV2OperationServices({
          ...binding,
          grants,
          sources,
          library,
          files: filePorts,
          archive: { createZipArchive: async () => ({ bytesWritten: 0 }) },
          settings: { readRaw: () => undefined, writeRaw: () => {} },
          extensionState: {
            readAll: () => Object.fromEntries(stateStore),
            writeAll: (_extensionId, state) => {
              stateStore.clear();
              for (const [key, value] of Object.entries(state)) {
                stateStore.set(key, value);
              }
            },
          },
          settingsDeclarations: definition.settings,
          ...(reporter ? { jobs: reporter } : {}),
        }),
        ...createV2ExtendedOperations({
          extensionId: binding.extensionId,
          effectivePermissions: binding.effectivePermissions,
          library,
          mutations: mutationPorts,
          folders: folderPorts,
          sources,
        }),
      };
    },
  };
  const host = new ExtensionV2Host(services);
  registerLibraryGathererV2Handlers(host);
  return {
    host,
    bytes,
    inserted,
    listRequests,
    sourceGrantId: sourceGrant.grantId,
    packSourceGrantId: packSourceGrant.grantId,
    destGrantId: destGrant.grantId,
    stateStore,
    definition,
  };
}

function immediateValue<T>(result: unknown): T {
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
  const outcome = (result as { outcome: { kind: string; value: unknown } }).outcome;
  expect(outcome.kind).toBe("immediate");
  return outcome.value as T;
}

describe("library-gatherer-v2 preview-gather", () => {
  it("lists audio files under the source grant and plans output names", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_PREVIEW,
      input: { sourceGrantIds: [w.sourceGrantId], preserveFolderNames: true },
      selection: {},
    });
    const value = immediateValue<LibraryGathererV2PreviewResult>(result);
    expect(value.candidates).toBe(2);
    expect(value.outputNames.sort()).toEqual(["inbox - kick.wav", "inbox - snare.wav"]);
    expect(value.sourcePaths).not.toContain("/media/inbox/notes.txt");
    expect(value.truncated).toBe(false);
    const command = w.definition.commands.find((c) => c.id === LIBRARY_GATHERER_V2_PREVIEW)!;
    expect(validateV2Value(command.result!, value, "result")).toBeNull();
    // The preview reports byte sizes, so it is the caller that opts into
    // one stat per file; a names-only walk (Folder Janitor) does not.
    expect(w.listRequests.length).toBeGreaterThan(0);
    expect(w.listRequests.every((request) => request.withSizes === true)).toBe(true);
  });
});

describe("library-gatherer-v2 gather", () => {
  it("copies audio into the destination and indexes it", async () => {
    const w = world();
    const submitted = await w.host.submitJob({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_GATHER,
      input: { sourceGrantIds: [w.sourceGrantId], destGrantId: w.destGrantId, preserveFolderNames: false },
      selection: {},
    });
    if (!submitted.ok || submitted.outcome.kind !== "job") throw new Error("expected a job");
    const settled = await w.host.jobs.waitFor(submitted.outcome.jobId);
    expect(settled.state).toBe("succeeded");
    const value = settled.value as LibraryGathererV2GatherResult;
    expect(value.copied).toBe(2);
    expect(value.inserted).toBe(2);
    expect(w.bytes.has("/lib/kick.wav")).toBe(true);
    expect(w.bytes.has("/lib/snare.wav")).toBe(true);
    expect(w.inserted.map((r) => r.filename).sort()).toEqual(["kick.wav", "snare.wav"]);
  });

  it("skips a name that already exists in the destination when skip-duplicates is on", async () => {
    const w = world({ destSeed: ["/lib/kick.wav"] });
    const submitted = await w.host.submitJob({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_GATHER,
      input: {
        sourceGrantIds: [w.sourceGrantId],
        destGrantId: w.destGrantId,
        preserveFolderNames: false,
        skipDuplicates: true,
      },
      selection: {},
    });
    if (!submitted.ok || submitted.outcome.kind !== "job") throw new Error("expected a job");
    const settled = await w.host.jobs.waitFor(submitted.outcome.jobId);
    const value = settled.value as LibraryGathererV2GatherResult;
    expect(value.skipped).toBe(1);
    expect(value.skippedSources).toEqual(["/media/inbox/kick.wav"]);
    expect(value.copied).toBe(1);
    // The pre-existing file is never overwritten.
    expect(new TextDecoder().decode(w.bytes.get("/lib/kick.wav"))).toBe("existing");
  });

  it("fails a conflict with a reason when skip-duplicates is off, never overwriting", async () => {
    const w = world({ destSeed: ["/lib/kick.wav"] });
    const submitted = await w.host.submitJob({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_GATHER,
      input: {
        sourceGrantIds: [w.sourceGrantId],
        destGrantId: w.destGrantId,
        preserveFolderNames: false,
        skipDuplicates: false,
      },
      selection: {},
    });
    if (!submitted.ok || submitted.outcome.kind !== "job") throw new Error("expected a job");
    const settled = await w.host.jobs.waitFor(submitted.outcome.jobId);
    const value = settled.value as LibraryGathererV2GatherResult;
    expect(value.failedSources).toContain("/media/inbox/kick.wav");
    expect(value.failedReasons.some((r) => /already exists/i.test(r))).toBe(true);
    expect(new TextDecoder().decode(w.bytes.get("/lib/kick.wav"))).toBe("existing");
  });

  it("removes job-owned copies on cancellation and settles cancelled", async () => {
    const w = world({ failReporterAfter: 0 });
    const submitted = await w.host.submitJob({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_GATHER,
      input: { sourceGrantIds: [w.sourceGrantId], destGrantId: w.destGrantId, preserveFolderNames: false },
      selection: {},
    });
    if (!submitted.ok || submitted.outcome.kind !== "job") throw new Error("expected a job");
    const settled = await w.host.jobs.waitFor(submitted.outcome.jobId);
    expect(settled.state).toBe("cancelled");
    expect(w.bytes.has("/lib/kick.wav")).toBe(false);
    expect(w.bytes.has("/lib/snare.wav")).toBe(false);
  });

  it("requires a destination grant", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_GATHER,
      input: { sourceGrantIds: [w.sourceGrantId] },
      selection: {},
    });
    expect(result.ok).toBe(false);
  });

  it("denies gather without files:copy", async () => {
    const w = world({ granted: ["library:read", "library:write", "files:read", "settings:read"] });
    const result = await w.host.execute({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_GATHER,
      input: { sourceGrantIds: [w.sourceGrantId], destGrantId: w.destGrantId },
      selection: {},
    });
    expect(result.ok).toBe(false);
  });
});

describe("library-gatherer-v2 shelf", () => {
  async function listShelf(
    w: World,
    input: Record<string, unknown> = {},
  ): Promise<V2ShelfPage> {
    return immediateValue<V2ShelfPage>(
      await w.host.execute({
        extensionId: LIBRARY_GATHERER_V2_ID,
        commandId: LIBRARY_GATHERER_V2_LIST_SHELF,
        input,
        selection: {},
      }),
    );
  }

  async function preview(w: World) {
    return immediateValue<LibraryGathererV2PreviewResult>(
      await w.host.execute({
        extensionId: LIBRARY_GATHERER_V2_ID,
        commandId: LIBRARY_GATHERER_V2_PREVIEW,
        input: {
          sourceGrantIds: [w.sourceGrantId, w.packSourceGrantId],
          preserveFolderNames: true,
        },
        selection: {},
      }),
    );
  }

  it("starts empty until a preview or gather walk records real folders", async () => {
    const w = world();
    const page = await listShelf(w);
    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
  });

  it("lists the folders the latest preview saw with Gather and Dismiss verbs", async () => {
    const w = world();
    const scanned = await preview(w);
    expect(scanned.candidates).toBe(4);

    const page = await listShelf(w);
    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.label)).toEqual([
      "/media/inbox",
      "/media/pack-b",
    ]);
    const inbox = page.items[0]!;
    expect(inbox.id).toMatch(/^source-/);
    expect(inbox.status).toMatchObject({ tone: "info", label: "2 files" });
    expect(inbox.lines?.map((line) => line.id)).toEqual([
      "into",
      "names",
      "size",
      "duplicates",
      "scanned",
    ]);
    expect(inbox.lines?.find((line) => line.id === "names")?.value).toBe("kept");
    expect(inbox.lines?.find((line) => line.id === "size")?.value).toBe("128 B");
    expect(inbox.lines?.find((line) => line.id === "into")?.value).toBe(
      "Choose in Library Gatherer",
    );
    expect(inbox.verbs?.map((verb) => verb.commandId)).toEqual([
      LIBRARY_GATHERER_V2_GATHER,
      LIBRARY_GATHERER_V2_DISMISS_SOURCE,
    ]);
    expect(inbox.verbs?.find((verb) => verb.commandId === LIBRARY_GATHERER_V2_GATHER)?.input).toEqual({
      sourceGrantIds: [w.sourceGrantId],
    });
    // Listing the shelf writes no tags, files, or gather state.
    expect(w.bytes.has("/lib/kick.wav")).toBe(false);
  });

  it("caps the page while the badge total reports every scanned folder", async () => {
    const w = world();
    await preview(w);
    const page = await listShelf(w, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(2);
  });

  it("runs the row's Gather verb through gather with the last destination", async () => {
    const w = world();
    // A real gather in the dialog records the destination grant the shelf reuses.
    const firstGather = await w.host.execute({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_GATHER,
      input: {
        sourceGrantIds: [w.sourceGrantId, w.packSourceGrantId],
        destGrantId: w.destGrantId,
      },
      selection: {},
    });
    expect(immediateValue<LibraryGathererV2GatherResult>(firstGather).copied).toBe(4);
    // A later scan finds the same folders again (originals stay in place).
    await preview(w);
    const page = await listShelf(w);
    expect(page.total).toBe(2);
    expect(page.items[0]?.lines?.find((line) => line.id === "into")?.value).toBe("/lib");

    const inbox = page.items[0]!;
    const gather = inbox.verbs!.find(
      (verb) => verb.commandId === LIBRARY_GATHERER_V2_GATHER,
    )!;
    expect(gather.input).toEqual({
      sourceGrantIds: [w.sourceGrantId],
      destGrantId: w.destGrantId,
    });
    const gathered = immediateValue<LibraryGathererV2GatherResult>(
      await w.host.execute({
        extensionId: LIBRARY_GATHERER_V2_ID,
        commandId: gather.commandId,
        input: gather.input,
        selection: {},
      }),
    );
    // Both files already landed: duplicates skip, nothing new to copy,
    // and the finished folder leaves the shelf.
    expect(gathered.copied).toBe(0);
    expect(gathered.skipped).toBe(2);
    const after = await listShelf(w);
    expect(after.total).toBe(1);
    expect(after.items.map((item) => item.label)).toEqual(["/media/pack-b"]);
  });

  it("reports that a destination is still needed when no gather ran yet", async () => {
    const w = world();
    await preview(w);
    const page = await listShelf(w);
    const gather = page.items[0]!.verbs!.find(
      (verb) => verb.commandId === LIBRARY_GATHERER_V2_GATHER,
    )!;
    expect(gather.input).toEqual({ sourceGrantIds: [w.sourceGrantId] });
    const result = await w.host.execute({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: gather.commandId,
      input: gather.input,
      selection: {},
    });
    expect(result).toMatchObject({ ok: false, code: "input-invalid" });
    expect((result as { message: string }).message).toMatch(/destination/i);
  });

  it("dismisses one folder for its scan and brings it back on a newer scan", async () => {
    const w = world();
    await preview(w);
    const page = await listShelf(w);
    const inbox = page.items.find((item) => item.label === "/media/inbox")!;
    const dismiss = inbox.verbs!.find(
      (verb) => verb.commandId === LIBRARY_GATHERER_V2_DISMISS_SOURCE,
    )!;
    const dismissed = immediateValue<LibraryGathererV2DismissSourceResult>(
      await w.host.execute({
        extensionId: LIBRARY_GATHERER_V2_ID,
        commandId: dismiss.commandId,
        input: dismiss.input,
        selection: {},
      }),
    );
    expect(dismissed).toEqual({ path: "/media/inbox", dismissed: true });
    expect((await listShelf(w)).items.map((item) => item.label)).toEqual([
      "/media/pack-b",
    ]);

    // A new walk is a newer scan, so the folder is a candidate again.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await preview(w);
    expect((await listShelf(w)).items.map((item) => item.label)).toEqual([
      "/media/inbox",
      "/media/pack-b",
    ]);
  });

  it("rejects dismissing a folder that is not in the latest scan", async () => {
    const w = world();
    await preview(w);
    const result = await w.host.execute({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_DISMISS_SOURCE,
      input: { path: "/media/elsewhere" },
      selection: {},
    });
    expect(result).toMatchObject({ ok: false, code: "input-invalid" });
  });

  it("keeps the shelf behind the same permission preflight as any command", async () => {
    const w = world({ granted: ["library:read"] });
    const result = await w.host.execute({
      extensionId: LIBRARY_GATHERER_V2_ID,
      commandId: LIBRARY_GATHERER_V2_LIST_SHELF,
      input: {},
      selection: {},
    });
    expect(result).toMatchObject({ ok: false, code: "permission-denied" });
  });

  it("declares the shelf contribution for the sidebar", () => {
    const definition = createLibraryGathererV2Definition();
    const shelf = definition.contributions?.find(
      (contribution) => contribution.type === "shelf",
    );
    expect(shelf?.commandId).toBe(LIBRARY_GATHERER_V2_LIST_SHELF);
    expect(shelf?.shelf?.verbs?.map((verb) => verb.commandId)).toEqual([
      LIBRARY_GATHERER_V2_GATHER,
      LIBRARY_GATHERER_V2_DISMISS_SOURCE,
    ]);
    expect(
      shelf?.shelf?.verbs?.find(
        (verb) => verb.commandId === LIBRARY_GATHERER_V2_GATHER,
      )?.destructive,
    ).toBe(true);
    expect(shelf?.shelf?.visibleRows).toBe(3);
  });
});
