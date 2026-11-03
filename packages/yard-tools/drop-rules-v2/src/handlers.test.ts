import { describe, expect, it } from "vitest";

import {
  buildEffectiveV2Catalog,
  createV2OperationServices,
  ExtensionV2Host,
  ExtensionV2Registry,
  resolveV2PointContributions,
  validateV2Value,
  V2GrantStore,
  V2JobCancelledError,
  type ExtensionV2Definition,
  type IndexedAudioFile,
  type V2ArchiveEntry,
  type V2FileContentPorts,
  type V2HostServices,
  type V2JobReporter,
  type V2LibraryReadPorts,
  type V2PathIo,
  type V2ShelfPage,
} from "yard-core";

import {
  createDropRulesV2Definition,
  DROP_RULES_V2_APPLY,
  DROP_RULES_V2_ID,
  DROP_RULES_V2_LIST_SHELF,
  DROP_RULES_V2_PREPARE_DRAG,
  DROP_RULES_V2_PREVIEW,
  DROP_RULES_V2_UNDO_DROP,
  registerDropRulesV2Handlers,
  type DropRulesV2ApplyResult,
  type DropRulesV2PrepareDragResult,
  type DropRulesV2PreviewResult,
  type DropRulesV2UndoDropResult,
} from "./index";

// Area: extension v2 D6 (#181). Drop Rules v2 handlers through the real
// host preflight with fixture file ports: preview plans names without
// side effects, apply copies through the destination grant with a
// review plan in direct mode and job-mode export, prepare-drag stages
// into the staging grant, permission denial stays confined, the
// drop-menu point resolves through the generic adapter, and no v1
// modules are imported.

const FULL_PERMISSIONS = [
  "library:read",
  "files:read",
  "files:copy",
  "files:write",
  "files:delete",
  "drop:read",
  "drop:modify",
  "settings:read",
];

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

type World = {
  host: ExtensionV2Host;
  grants: V2GrantStore;
  grantId: string;
  stagingGrantId: string;
  bytes: Map<string, Uint8Array>;
  files: IndexedAudioFile[];
  reporter: { calls: number; failAfter: number | null };
  definition: ExtensionV2Definition;
};

function world(overrides?: {
  granted?: string[];
  files?: IndexedAudioFile[];
  bytes?: Array<[string, string]>;
  failReporterAfter?: number | null;
}): World {
  const definition = createDropRulesV2Definition();
  const registry = new ExtensionV2Registry();
  registry.register(definition);
  const granted = overrides?.granted ?? FULL_PERMISSIONS;
  const files = overrides?.files ?? [record("a"), record("b")];
  const bytes = new Map<string, Uint8Array>([
    ["/lib/a.mp3", new TextEncoder().encode("aaa")],
    ["/lib/b.mp3", new TextEncoder().encode("bbb")],
    ["/out/keep.txt", new TextEncoder().encode("unrelated")],
    ...(overrides?.bytes ?? []).map(
      ([path, text]) => [path, new TextEncoder().encode(text)] as [string, Uint8Array],
    ),
  ]);
  const existing = [
    "/lib",
    ...files.map((file) => file.path),
    "/out",
    "/out/keep.txt",
    "/stage",
    ...(overrides?.bytes ?? []).map(([path]) => path),
  ];
  const io = fakePathIo(existing);
  const filePorts: V2FileContentPorts = {
    readFileBytes: async (path) => {
      const data = bytes.get(path);
      if (!data) throw new Error(`missing ${path}`);
      return data;
    },
    copyFile: async (source, dest) => {
      const data = bytes.get(source);
      if (!data) throw new Error(`ENOENT: copy source missing: ${source}`);
      bytes.set(dest, data);
    },
    writeFileBytes: async (dest, data) => {
      bytes.set(dest, data);
    },
    deleteFile: async (path) => {
      bytes.delete(path);
    },
    exists: async (path) => bytes.has(path),
    libraryRoots: () => ["/lib"],
    pathIo: () => io,
  };
  const byId = new Map(files.map((file) => [file.id, file]));
  const library: V2LibraryReadPorts = {
    getFileById: (id) => byId.get(id) ?? null,
    getFilesByIds: (ids) => ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : [])),
    listPage: () => ({ files, nextCursor: null }),
  };
  const settingsRows = new Map<string, unknown>();
  const stateRows = new Map<string, Record<string, unknown>>();
  const reporter = { calls: 0, failAfter: overrides?.failReporterAfter ?? null };
  const failAfter = reporter.failAfter;
  const grants = new V2GrantStore();
  const grant = grants.issue(DROP_RULES_V2_ID, "/out");
  const staging = grants.issue(DROP_RULES_V2_ID, "/stage");
  const services: V2HostServices = {
    registry,
    isEnabled: () => true,
    capabilities: new Set(["desktop.native"]),
    grantedPermissions: () => [...granted],
    ports: library,
    authorizeGrant: (grantId, extensionId) => {
      const authorized = grants.authorize(grantId, extensionId);
      return authorized.ok ? { ok: true } : { ok: false, message: authorized.message };
    },
    createOperations: (binding) => {
      const jobReporter: V2JobReporter | undefined = binding.reporter
        ? {
            reportProgress: (completed, total) => {
              reporter.calls += 1;
              if (failAfter !== null && reporter.calls > failAfter) {
                throw new V2JobCancelledError("cancelled for the test");
              }
              binding.reporter!.reportProgress(completed, total);
            },
            throwIfCancelled: () => {
              binding.reporter!.throwIfCancelled();
            },
          }
        : undefined;
      return createV2OperationServices({
        ...binding,
        grants,
        library,
        files: filePorts,
        archive: {
          createZipArchive: async (entries: V2ArchiveEntry[], dest: string) => {
            void entries;
            bytes.set(dest, new TextEncoder().encode("zip-bytes"));
            return { bytesWritten: 9 };
          },
        },
        settings: {
          readRaw: (key) => settingsRows.get(key),
          writeRaw: (key, value) => {
            settingsRows.set(key, value);
          },
        },
        extensionState: {
          readAll: (extensionId) => stateRows.get(extensionId) ?? {},
          writeAll: (extensionId, state) => {
            stateRows.set(extensionId, state);
          },
        },
        ...(jobReporter ? { jobs: jobReporter } : {}),
      });
    },
  };
  const host = new ExtensionV2Host(services);
  registerDropRulesV2Handlers(host);
  return {
    host,
    grants,
    grantId: grant.grantId,
    stagingGrantId: staging.grantId,
    bytes,
    files,
    reporter,
    definition,
  };
}

function immediateValue<T>(result: unknown): T {
  expect(result).toMatchObject({ ok: true });
  const outcome = (result as { outcome: { kind: string; value: unknown } }).outcome;
  expect(outcome.kind).toBe("immediate");
  return outcome.value as T;
}

function dropSelection(fileIds: string[]) {
  return { fileIds, dropFileCount: fileIds.length };
}

/** Job-mode apply: submit with a destination grant and settle. */
async function applyViaJob(
  w: World,
  commandInput: Record<string, unknown>,
  fileIds: string[],
): Promise<DropRulesV2ApplyResult> {
  const submitted = await w.host.submitJob({
    extensionId: DROP_RULES_V2_ID,
    commandId: DROP_RULES_V2_APPLY,
    input: commandInput,
    selection: dropSelection(fileIds),
  });
  expect(submitted.ok).toBe(true);
  if (!submitted.ok || submitted.outcome.kind !== "job") {
    throw new Error("expected a job outcome");
  }
  const settled = await w.host.jobs.waitFor(submitted.outcome.jobId);
  expect(settled.state).toBe("succeeded");
  return settled.value as DropRulesV2ApplyResult;
}

describe("drop-rules-v2 preview", () => {
  it("plans renamed names with no side effects", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREVIEW,
      input: { fileIds: ["a", "b"], destGrantId: w.grantId },
      selection: dropSelection(["a", "b"]),
    });
    const value = immediateValue<DropRulesV2PreviewResult>(result);
    expect(value.outputNames).toEqual(["001-a.mp3", "002-b.mp3"]);
    expect(value.fileIds).toEqual(["a", "b"]);
    expect(value.missing).toEqual([]);
    // Preview writes nothing: no copies, no used report.
    expect(w.bytes.has("/out/001-a.mp3")).toBe(false);
    expect(w.bytes.has("/out/foleyard-used.json")).toBe(false);
    const command = w.definition.commands.find((entry) => entry.id === DROP_RULES_V2_PREVIEW)!;
    expect(validateV2Value(command.result!, value, "result")).toBeNull();
  });

  it("reports unknown IDs instead of failing silently", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREVIEW,
      input: { fileIds: ["a", "gone"], destGrantId: w.grantId },
      selection: dropSelection(["a", "gone"]),
    });
    const value = immediateValue<DropRulesV2PreviewResult>(result);
    expect(value.missing).toEqual(["gone"]);
    expect(value.warnings).toHaveLength(1);
    expect(value.fileIds).toEqual(["a"]);
  });

  it("rejects drops over the bound with a reason", async () => {
    const w = world();
    const ids = Array.from({ length: 101 }, (_, index) => `f${index}`);
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREVIEW,
      input: { fileIds: ids, destGrantId: w.grantId },
      selection: { fileIds: [], dropFileCount: ids.length },
    });
    expect((result as { ok: boolean }).ok).toBe(false);
  });
});

describe("drop-rules-v2 apply", () => {
  it("previews a review plan in direct mode", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_APPLY,
      input: { fileIds: ["a", "b"], destGrantId: w.grantId },
      selection: dropSelection(["a", "b"]),
    });
    expect(result).toMatchObject({ ok: true });
    const outcome = (result as { outcome: { kind: string } }).outcome;
    expect(outcome.kind).toBe("review-required");
    expect(w.bytes.has("/out/001-a.mp3")).toBe(false);
  });

  it("copies through the destination grant with a used report in job mode", async () => {
    const w = world();
    const value = await applyViaJob(
      w,
      { fileIds: ["a", "b"], destGrantId: w.grantId },
      ["a", "b"],
    );
    expect(value.copied).toBe(2);
    expect(value.missing).toEqual([]);
    expect(value.failedFiles).toEqual([]);
    expect(value.usedReportWritten).toBe(true);
    expect(new TextDecoder().decode(w.bytes.get("/out/001-a.mp3"))).toBe("aaa");
    const report = JSON.parse(
      new TextDecoder().decode(w.bytes.get("/out/foleyard-used.json")!),
    ) as { files: Array<{ fileId: string }> };
    expect(report.files.map((file) => file.fileId).sort()).toEqual(["a", "b"]);
    expect(new TextDecoder().decode(w.bytes.get("/out/keep.txt"))).toBe("unrelated");
    const command = w.definition.commands.find((entry) => entry.id === DROP_RULES_V2_APPLY)!;
    expect(validateV2Value(command.result!, value, "result")).toBeNull();
  });

  it("fails colliding destination names without overwriting", async () => {
    const w = world({ bytes: [["/out/001-a.mp3", "ORIGINAL"]] });
    const value = await applyViaJob(
      w,
      { fileIds: ["a", "b"], destGrantId: w.grantId },
      ["a", "b"],
    );
    expect(value.copied).toBe(1);
    expect(value.failedFiles).toEqual(["a.mp3"]);
    expect(new TextDecoder().decode(w.bytes.get("/out/001-a.mp3"))).toBe("ORIGINAL");
  });

  it("requires a destination grant", async () => {
    const w = world();
    const submitted = await w.host.submitJob({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_APPLY,
      input: { fileIds: ["a"] },
      selection: dropSelection(["a"]),
    });
    if (submitted.ok && submitted.outcome.kind === "job") {
      const settled = await w.host.jobs.waitFor(submitted.outcome.jobId);
      expect(settled.state).toBe("failed");
    } else {
      expect(submitted.ok).toBe(false);
    }
  });
});

describe("drop-rules-v2 prepare-drag", () => {
  it("stages a whole drag of renamed copies into the staging grant in order", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: { fileIds: ["a", "b"], stagingGrantId: w.stagingGrantId },
      selection: dropSelection(["a", "b"]),
    });
    const value = immediateValue<DropRulesV2PrepareDragResult>(result);
    expect(value.staged).toBe(2);
    expect(value.fileIds).toEqual(["a", "b"]);
    expect(value.outputNames).toEqual(["001-a.mp3", "002-b.mp3"]);
    expect(value.dragPaths).toEqual(["/stage/001-a.mp3", "/stage/002-b.mp3"]);
    expect(value.missing).toEqual([]);
    expect(value.failed).toEqual([]);
    expect(new TextDecoder().decode(w.bytes.get("/stage/001-a.mp3"))).toBe("aaa");
    expect(new TextDecoder().decode(w.bytes.get("/stage/002-b.mp3"))).toBe("bbb");
    const command = w.definition.commands.find(
      (entry) => entry.id === DROP_RULES_V2_PREPARE_DRAG,
    )!;
    expect(validateV2Value(command.result!, value, "result")).toBeNull();
  });

  it("still prepares one file for the single-sound palette entry", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: { fileId: "a", stagingGrantId: w.stagingGrantId },
      selection: dropSelection(["a"]),
    });
    const value = immediateValue<DropRulesV2PrepareDragResult>(result);
    expect(value).toMatchObject({
      staged: 1,
      fileIds: ["a"],
      outputNames: ["001-a.mp3"],
      dragPaths: ["/stage/001-a.mp3"],
    });
  });

  it("hands back the Library path unstaged when no copy or rename is needed", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: {
        fileIds: ["a"],
        stagingGrantId: w.stagingGrantId,
        copyOnDrop: false,
        renameOnDrop: false,
      },
      selection: dropSelection(["a"]),
    });
    const value = immediateValue<DropRulesV2PrepareDragResult>(result);
    expect(value).toMatchObject({
      staged: 0,
      fileIds: ["a"],
      outputNames: ["a.mp3"],
      dragPaths: ["/lib/a.mp3"],
    });
  });

  it("needs no staging grant when nothing would be copied", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: { fileIds: ["a"], copyOnDrop: false, renameOnDrop: false },
      selection: dropSelection(["a"]),
    });
    expect(immediateValue<DropRulesV2PrepareDragResult>(result).dragPaths).toEqual([
      "/lib/a.mp3",
    ]);
  });

  it("reports that staging is needed instead of failing when no grant was supplied", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: { fileIds: ["a"] },
      selection: dropSelection(["a"]),
    });
    const value = immediateValue<DropRulesV2PrepareDragResult>(result);
    expect(value).toMatchObject({
      needsStaging: true,
      staged: 0,
      fileIds: [],
      dragPaths: [],
    });
    // Nothing was copied, and no id is reported as missing or failed.
    expect(w.bytes.has("/stage/001-a.mp3")).toBe(false);
    expect(value.missing).toEqual([]);
    expect(value.failed).toEqual([]);
  });

  it("stages into one subfolder of the granted root so one grant serves many drags", async () => {
    const w = world();
    const first = immediateValue<DropRulesV2PrepareDragResult>(
      await w.host.execute({
        extensionId: DROP_RULES_V2_ID,
        commandId: DROP_RULES_V2_PREPARE_DRAG,
        input: { fileIds: ["a"], stagingGrantId: w.stagingGrantId, stagingSubdirectory: "drag-1" },
        selection: dropSelection(["a"]),
      }),
    );
    const second = immediateValue<DropRulesV2PrepareDragResult>(
      await w.host.execute({
        extensionId: DROP_RULES_V2_ID,
        commandId: DROP_RULES_V2_PREPARE_DRAG,
        input: { fileIds: ["a"], stagingGrantId: w.stagingGrantId, stagingSubdirectory: "drag-2" },
        selection: dropSelection(["a"]),
      }),
    );
    expect(first.dragPaths).toEqual(["/stage/drag-1/001-a.mp3"]);
    expect(second.dragPaths).toEqual(["/stage/drag-2/001-a.mp3"]);
    expect(first.needsStaging).toBe(false);
    expect(new TextDecoder().decode(w.bytes.get("/stage/drag-2/001-a.mp3"))).toBe("aaa");
  });

  it("rejects a subdirectory that tries to escape the staging grant", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: {
        fileIds: ["a"],
        stagingGrantId: w.stagingGrantId,
        stagingSubdirectory: "../escape",
      },
      selection: dropSelection(["a"]),
    });
    const value = immediateValue<DropRulesV2PrepareDragResult>(result);
    expect(value.failed).toEqual(["a"]);
    expect(value.failedReasons[0]).toMatch(/single folder name/);
    expect(value.staged).toBe(0);
  });

  it("reports a failed stage without stranding the rest of the drag", async () => {
    const w = world({ bytes: [["/stage/001-a.mp3", "TAKEN"]] });
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: { fileIds: ["a", "b"], stagingGrantId: w.stagingGrantId },
      selection: dropSelection(["a", "b"]),
    });
    const value = immediateValue<DropRulesV2PrepareDragResult>(result);
    expect(value.fileIds).toEqual(["b"]);
    expect(value.dragPaths).toEqual(["/stage/002-b.mp3"]);
    expect(value.staged).toBe(1);
    expect(value.failed).toEqual(["a"]);
    expect(value.failedReasons).toHaveLength(1);
    expect(new TextDecoder().decode(w.bytes.get("/stage/001-a.mp3"))).toBe("TAKEN");
  });

  it("reports unknown ids as missing and keeps the rest", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: { fileIds: ["a", "gone"], stagingGrantId: w.stagingGrantId },
      selection: dropSelection(["a", "gone"]),
    });
    const value = immediateValue<DropRulesV2PrepareDragResult>(result);
    expect(value.fileIds).toEqual(["a"]);
    expect(value.missing).toEqual(["gone"]);
  });

  it("rejects a drag over the drop bound with a reason", async () => {
    const w = world();
    const ids = Array.from({ length: 101 }, (_, index) => `f${index}`);
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREPARE_DRAG,
      input: { fileIds: ids, stagingGrantId: w.stagingGrantId },
      selection: { fileIds: [], dropFileCount: ids.length },
    });
    expect(result).toMatchObject({ ok: false, code: "input-invalid" });
  });
});

describe("drop-rules-v2 shelf", () => {
  async function listShelf(w: World, input: Record<string, unknown> = {}) {
    return immediateValue<V2ShelfPage>(
      await w.host.execute({
        extensionId: DROP_RULES_V2_ID,
        commandId: DROP_RULES_V2_LIST_SHELF,
        input,
        selection: { fileIds: [] },
      }),
    );
  }

  it("starts empty and writes no history for a direct-mode review", async () => {
    const w = world();
    expect(await listShelf(w)).toEqual({ items: [], total: 0 });
    const reviewed = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_APPLY,
      input: { fileIds: ["a"], destGrantId: w.grantId },
      selection: dropSelection(["a"]),
    });
    expect((reviewed as { outcome: { kind: string } }).outcome.kind).toBe("review-required");
    expect(await listShelf(w)).toEqual({ items: [], total: 0 });
  });

  it("lists each completed copy with its real status, lines and undo input", async () => {
    const w = world();
    await applyViaJob(
      w,
      { fileIds: ["a", "b"], destGrantId: w.grantId },
      ["a", "b"],
    );
    const page = await listShelf(w);
    expect(page.total).toBe(2);
    const [first, second] = page.items;
    // Rename pattern 001-a.mp3 changes the name; 002-b.mp3 changes b too.
    expect(first?.label).toBe("a.mp3");
    expect(first?.status).toEqual({ tone: "muted", label: "Renamed" });
    expect(first?.lines?.map((line) => line.id)).toEqual(["as", "at", "used"]);
    expect(first?.lines?.find((line) => line.id === "as")?.value).toBe("001-a.mp3");
    expect(first?.lines?.find((line) => line.id === "used")?.value).toBe("yes");
    expect(first?.verbs).toEqual([
      {
        commandId: DROP_RULES_V2_UNDO_DROP,
        input: { dropId: first?.id, destGrantId: w.grantId },
      },
    ]);
    expect(second?.label).toBe("b.mp3");
  });

  it("marks a same-name copy as Copied and a renamed copy as Renamed", async () => {
    const w = world();
    await applyViaJob(
      w,
      { fileIds: ["a"], destGrantId: w.grantId, renameOnDrop: false },
      ["a"],
    );
    const page = await listShelf(w);
    expect(page.items[0]?.status).toEqual({ tone: "success", label: "Copied" });
    expect(page.items[0]?.lines?.find((line) => line.id === "as")?.value).toBe("a.mp3");
  });

  it("caps the page while the badge total reports the whole history", async () => {
    const w = world();
    await applyViaJob(
      w,
      { fileIds: ["a", "b"], destGrantId: w.grantId },
      ["a", "b"],
    );
    const page = await listShelf(w, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(2);
  });

  it("runs the row's undo input through the authorized output delete", async () => {
    const w = world();
    await applyViaJob(w, { fileIds: ["a"], destGrantId: w.grantId }, ["a"]);
    const row = (await listShelf(w)).items[0]!;
    const undo = row.verbs!.find((verb) => verb.commandId === DROP_RULES_V2_UNDO_DROP)!;
    const value = immediateValue<DropRulesV2UndoDropResult>(
      await w.host.execute({
        extensionId: DROP_RULES_V2_ID,
        commandId: undo.commandId,
        input: undo.input,
        selection: { fileIds: [] },
      }),
    );
    expect(value).toEqual({ removed: 1, outputName: "001-a.mp3" });
    expect(w.bytes.has("/out/001-a.mp3")).toBe(false);
    expect(w.bytes.has("/out/keep.txt")).toBe(true);
    expect((await listShelf(w)).items).toEqual([]);
  });

  it("keeps the row and reports the live-grant reason when undo cannot delete", async () => {
    const w = world();
    await applyViaJob(w, { fileIds: ["a"], destGrantId: w.grantId }, ["a"]);
    const row = (await listShelf(w)).items[0]!;
    w.grants.revoke(w.grantId);
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_UNDO_DROP,
      input: row.verbs![0]!.input,
      selection: { fileIds: [] },
    });
    expect(result).toMatchObject({ ok: false, code: "permission-denied" });
    expect((await listShelf(w)).items).toHaveLength(1);
    expect(w.bytes.has("/out/001-a.mp3")).toBe(true);
  });

  it("keeps the shelf behind the same permission preflight as any command", async () => {
    const w = world({ granted: FULL_PERMISSIONS.filter((entry) => entry !== "files:delete") });
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_LIST_SHELF,
      input: {},
      selection: { fileIds: [] },
    });
    expect(result).toMatchObject({ ok: false, code: "permission-denied" });
  });

  it("declares the shelf contribution with real verbs and the preview tail", () => {
    const definition = createDropRulesV2Definition();
    const shelf = definition.contributions?.find(
      (contribution) => contribution.type === "shelf",
    );
    expect(shelf?.commandId).toBe(DROP_RULES_V2_LIST_SHELF);
    expect(shelf?.shelf?.verbs?.map((verb) => verb.commandId)).toEqual([
      DROP_RULES_V2_UNDO_DROP,
    ]);
    expect(shelf?.shelf?.verbs?.[0]).toMatchObject({
      label: "Delete copy",
      destructive: true,
    });
    expect(shelf?.shelf?.tail?.commandId).toBe(DROP_RULES_V2_PREVIEW);
    expect(shelf?.shelf?.visibleRows).toBe(3);
    const undo = definition.commands.find(
      (command) => command.id === DROP_RULES_V2_UNDO_DROP,
    );
    expect(undo?.destructive).toBe(true);
  });
});

describe("drop-rules-v2 boundaries", () => {
  it("denies execution when drop:modify is not approved", async () => {
    const w = world({ granted: ["library:read", "files:read", "drop:read"] });
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_APPLY,
      input: { fileIds: ["a"], destGrantId: w.grantId },
      selection: dropSelection(["a"]),
    });
    expect((result as { ok: boolean }).ok).toBe(false);
    expect(w.bytes.has("/out/001-a.mp3")).toBe(false);
  });

  it("needs a validated drop context for drop-scope commands", async () => {
    const w = world();
    const result = await w.host.execute({
      extensionId: DROP_RULES_V2_ID,
      commandId: DROP_RULES_V2_PREVIEW,
      input: { fileIds: ["a"], destGrantId: w.grantId },
      selection: { fileIds: ["a"] },
    });
    expect((result as { ok: boolean }).ok).toBe(false);
  });

  it("resolves drop-menu offers through the generic adapter", () => {
    const registry = new ExtensionV2Registry();
    registry.register(createDropRulesV2Definition());
    const catalog = buildEffectiveV2Catalog(registry, () => [...FULL_PERMISSIONS]);
    const ui = {
      isEnabled: () => true,
      capabilities: new Set(["desktop.native"]),
      grantedPermissions: () => [...FULL_PERMISSIONS],
    };
    const items = resolveV2PointContributions(
      catalog.entries,
      "drop-menu",
      { fileIds: [], dropFileCount: 2 },
      ui,
    );
    expect(items.map((item) => item.commandId).sort()).toEqual(
      [DROP_RULES_V2_PREVIEW, DROP_RULES_V2_APPLY, DROP_RULES_V2_PREPARE_DRAG].sort(),
    );
  });
});
