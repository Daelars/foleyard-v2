// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ScanFileRecord } from "@yard-core";

import {
  NativeDiscoverError,
  createNativeDiscoverController,
  createNativeDiscoverSource,
} from "./native-discover";
import type {
  NativeDiscoverBatch,
  NativeDiscoverController,
  NativeDiscoverRecord,
  NativeDiscoverSummary,
  NativeWalkError,
} from "./native-discover-contract";
import type { ScanPhaseContext } from "./types";
import type { FileSystemSeam } from "./types";
import { createScanStatus } from "./progress";
import { discoverRoots } from "./discovery";
import type { SidecarHandle } from "../native/sidecar";
import { SidecarProcess, resolveSidecarBinary } from "../native/sidecar";

const ROOT = path.resolve("native-discover-test-root");

const HEADER = JSON.stringify({
  kind: "header",
  protocol: 1,
  program: "foleyard-discover",
  version: "0.1.0",
  buildId: "test-build",
  root: ROOT,
  order: "walk",
  maxDepth: 128,
});

type FakeHandleOptions = {
  exitCode?: number | null;
  hang?: boolean;
  stderr?: string;
};

class FakeHandle implements SidecarHandle {
  readonly exit: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  killed = false;
  stdinClosed = false;
  written: string[] = [];

  private readonly script: string[];
  private readonly options: FakeHandleOptions;

  constructor(script: string[], options: FakeHandleOptions = {}) {
    this.script = script;
    this.options = options;
    this.exit = new Promise((resolve) => {
      if (!options.hang) {
        resolve({ code: options.exitCode ?? 0, signal: null });
      }
    });
  }

  async *lines(): AsyncGenerator<string, void, void> {
    if (this.options.hang) {
      await new Promise<never>(() => {});
      return;
    }
    for (const line of this.script) {
      yield line;
    }
  }

  stderrTail(maxBytes = 8192): string {
    return (this.options.stderr ?? "").slice(-maxBytes);
  }

  writeLine(line: string): void {
    this.written.push(line);
  }

  closeStdin(): void {
    this.stdinClosed = true;
  }

  kill(): void {
    this.killed = true;
  }
}

function sourceWith(handle: SidecarHandle) {
  const spawn = vi.fn((): SidecarHandle => handle);
  const log = vi.fn();
  const source = createNativeDiscoverSource({
    resolveBinary: () => ({
      path: "C:\\fake\\foleyard-discover.exe",
      source: "env",
    }),
    spawn,
    log,
  });
  return { source, spawn, log };
}

async function collect(
  source: ReturnType<typeof createNativeDiscoverSource>,
  options?: { batchSize?: number; headerTimeoutMs?: number },
) {
  const batches: NativeDiscoverBatch[] = [];
  const walkErrors: NativeWalkError[] = [];
  const iterator = source
    .stream(ROOT, {
      extensions: ["mp3", "wav", "flac"],
      batchSize: options?.batchSize ?? 500,
      headerTimeoutMs: options?.headerTimeoutMs,
      onWalkError: (error) => walkErrors.push(error),
    })
    [Symbol.asyncIterator]();

  for (;;) {
    const step = await iterator.next();
    if (step.done) {
      return { batches, walkErrors, summary: step.value };
    }
    batches.push(step.value);
  }
}

describe("sidecar transport", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("only resolves on Windows x64", () => {
    expect(
      resolveSidecarBinary(
        { overrideEnvVar: "TEST_SIDECAR", fileName: "x.exe", devRelativeDir: "nope" },
        {} as NodeJS.ProcessEnv,
        "linux",
        "x64",
      ),
    ).toBeNull();
    expect(
      resolveSidecarBinary(
        { overrideEnvVar: "TEST_SIDECAR", fileName: "x.exe", devRelativeDir: "nope" },
        {} as NodeJS.ProcessEnv,
        "win32",
        "arm64",
      ),
    ).toBeNull();
  });

  it("prefers the explicit env override", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "foleyard-sidecar-"));
    tempDirs.push(dir);
    const binaryPath = path.join(dir, "foleyard-discover.exe");
    writeFileSync(binaryPath, "");

    expect(
      resolveSidecarBinary(
        { overrideEnvVar: "TEST_SIDECAR", fileName: "x.exe", devRelativeDir: "nope" },
        { NODE_ENV: "test", TEST_SIDECAR: binaryPath } as NodeJS.ProcessEnv,
        "win32",
        "x64",
      ),
    ).toEqual({ path: binaryPath, source: "env" });
  });

  it("streams stdout lines and captures stderr from a real child process", async () => {
    const handle = await SidecarProcess.spawn({
      binaryPath: process.execPath,
      args: [
        "-e",
        "process.stdout.write('one\\ntwo\\n'); process.stderr.write('diag');",
      ],
    });

    const lines: string[] = [];
    for await (const line of handle.lines()) {
      lines.push(line);
    }
    const exit = await handle.exit;

    expect(lines).toEqual(["one", "two"]);
    expect(handle.stderrTail()).toContain("diag");
    expect(exit.code).toBe(0);
  });
});

describe("createNativeDiscoverSource", () => {
  it("parses header, R/S/E/Z lines, unescapes fields and batches records", async () => {
    const handle = new FakeHandle([
      HEADER,
      "R\tA%09B.mp3\t10\t1000",
      "R\tsub/C.wav\t20\t2000",
      "S\td.mp3\tEACCES",
      "E\tentry\tEPERM\tbad.mp3\tcannot read",
      "Z\tpartial\t2\t1\t1\t0\t0",
    ]);
    const { source } = sourceWith(handle);

    const result = await collect(source, { batchSize: 1 });

    expect(result.batches.map((batch) => batch.records)).toEqual([
      [{ kind: "file", relPath: "A\tB.mp3", size: 10, mtimeMs: 1000 }],
      [{ kind: "file", relPath: "sub/C.wav", size: 20, mtimeMs: 2000 }],
      [{ kind: "seen", relPath: "d.mp3" }],
    ]);
    expect(result.walkErrors).toEqual([
      {
        scope: "entry",
        relPath: "bad.mp3",
        code: "EPERM",
        message: "cannot read",
      },
    ]);
    expect(result.summary).toMatchObject({
      status: "partial",
      records: 2,
      statErrors: 1,
      walkErrors: 1,
      dirErrors: 0,
      truncated: false,
    });
    expect(handle.killed).toBe(true);
    expect(handle.stdinClosed).toBe(true);
  });

  it("rejects a malformed protocol line", async () => {
    const { source } = sourceWith(
      new FakeHandle([HEADER, "X\tunexpected", "Z\tok\t0\t0\t0\t0\t0"]),
    );

    await expect(collect(source)).rejects.toMatchObject({
      name: "NativeDiscoverError",
      phase: "startup",
      code: "line_invalid",
    });
  });

  it("rejects a Z count mismatch", async () => {
    const { source } = sourceWith(
      new FakeHandle([
        HEADER,
        "R\ta.mp3\t1\t1",
        "Z\tok\t2\t0\t0\t0\t0",
      ]),
    );

    await expect(collect(source)).rejects.toMatchObject({
      name: "NativeDiscoverError",
      phase: "protocol",
      code: "count_mismatch",
    });
  });

  it.each([
    ["parent segment", "R\t../evil.mp3\t1\t1"],
    ["absolute drive path", "R\tC:/evil.mp3\t1\t1"],
    ["backslash", "R\tsub\\evil.mp3\t1\t1"],
    ["NUL", `R\tbad${String.fromCharCode(0)}name.mp3\t1\t1`],
  ])("rejects a path escape (%s)", async (_label, line) => {
    const { source } = sourceWith(
      new FakeHandle([HEADER, line, "Z\tok\t1\t0\t0\t0\t0"]),
    );

    await expect(collect(source)).rejects.toMatchObject({
      name: "NativeDiscoverError",
      code: "line_invalid",
    });
  });

  it("throws a crash error when the stream ends without Z after a batch", async () => {
    const { source } = sourceWith(
      new FakeHandle([HEADER, "R\ta.mp3\t1\t1"], { exitCode: 0 }),
    );
    const iterator = source
      .stream(ROOT, { extensions: ["mp3"], batchSize: 1 })
      [Symbol.asyncIterator]();

    const first = await iterator.next();
    expect(first.done).toBe(false);
    await expect(iterator.next()).rejects.toMatchObject({
      phase: "crash",
      code: "missing_z",
    });
  });

  it("throws a startup error when the process dies before the header", async () => {
    const { source } = sourceWith(
      new FakeHandle([], { exitCode: 1, stderr: "boom" }),
    );

    await expect(collect(source)).rejects.toMatchObject({
      phase: "startup",
      code: "no_header",
    });
  });

  it("times out waiting for the header", async () => {
    const { source } = sourceWith(new FakeHandle([], { hang: true }));

    await expect(
      collect(source, { headerTimeoutMs: 10 }),
    ).rejects.toMatchObject({
      phase: "startup",
      code: "header_timeout",
    });
  });

  it("rejects an unsupported protocol version", async () => {
    const { source } = sourceWith(
      new FakeHandle([
        JSON.stringify({ kind: "header", protocol: 2 }),
        "Z\tok\t0\t0\t0\t0\t0",
      ]),
    );

    await expect(collect(source)).rejects.toMatchObject({
      phase: "startup",
      code: "protocol_mismatch",
    });
  });
});

function controllerFor(
  value: string | undefined,
  options: {
    resolveBinary?: () => { path: string; source: "env" } | null;
    log?: (line: string) => void;
  } = {},
) {
  return createNativeDiscoverController({
    env: {
      NODE_ENV: "test",
      FOLEYARD_NATIVE_DISCOVER: value,
    } as NodeJS.ProcessEnv,
    resolveBinary:
      options.resolveBinary ??
      (() => ({ path: "C:\\fake\\foleyard-discover.exe", source: "env" as const })),
    spawn: () => new FakeHandle([HEADER, "Z\tok\t0\t0\t0\t0\t0"]),
    log: options.log ?? vi.fn(),
    platform: "win32",
    arch: "x64",
  });
}

describe("createNativeDiscoverController", () => {
  it.each([
    ["1", "on"],
    ["on", "on"],
    ["true", "on"],
    ["shadow", "shadow"],
    ["0", "off"],
    ["", "off"],
    ["nonsense", "off"],
  ] as const)("parses FOLEYARD_NATIVE_DISCOVER=%s", (value, mode) => {
    expect(controllerFor(value).mode).toBe(mode);
  });

  it("refuses UNC roots even when enabled", () => {
    const controller = controllerFor("1");
    expect(controller.enabledFor("C:\\Music")).toBe(true);
    expect(controller.enabledFor("\\\\server\\share\\music")).toBe(false);
  });

  it("is unavailable when the binary does not resolve", () => {
    const controller = controllerFor("1", { resolveBinary: () => null });
    expect(controller.available).toBe(false);
    expect(controller.enabledFor("C:\\Music")).toBe(false);
  });

  it("disables for the process and logs once", () => {
    const log = vi.fn();
    const controller = controllerFor("1", { log });
    expect(controller.enabledFor("C:\\Music")).toBe(true);
    controller.disable("crash:missing_z");
    controller.disable("second-call");
    expect(controller.enabledFor("C:\\Music")).toBe(false);
    expect(controller.disabledReason).toBe("crash:missing_z");
    expect(
      log.mock.calls.filter(([line]) =>
        String(line).includes("native_discover disabled reason="),
      ),
    ).toHaveLength(1);
  });
});

type FakeExistingFile = {
  id: string;
  path: string;
  filename: string;
  libraryRoot: string | null;
  directory: string | null;
  format: string | null;
  duration: number | null;
  fileSize: number | null;
  mtimeMs: number | null;
  removedAt: string | null;
};

class FakeRepo {
  upserts: ScanFileRecord[] = [];
  touched: string[][] = [];
  readonly files = new Map<string, FakeExistingFile>();
  private nextId = 1;

  getFilesByPaths(paths: string[]) {
    return paths
      .map((filePath) => this.files.get(filePath))
      .filter((file): file is FakeExistingFile => file !== undefined);
  }

  getScanExistingRows(paths: string[]) {
    return paths
      .map((filePath) => this.files.get(filePath))
      .filter((file): file is FakeExistingFile => file !== undefined)
      .map((file) => ({
        id: file.id,
        path: file.path,
        libraryRoot: file.libraryRoot,
        directory: file.directory,
        duration: file.duration,
        fileSize: file.fileSize,
        mtimeMs: file.mtimeMs,
        removedAt: file.removedAt,
        metadataOutcomeSize: null,
        metadataOutcomeMtimeMs: null,
        metadataOutcomeVersion: null,
      }));
  }

  batchTouchActiveFiles(paths: string[]) {
    this.touched.push(paths);
  }

  batchUpsertFiles(records: ScanFileRecord[]) {
    this.upserts.push(...records);
    for (const record of records) {
      this.files.set(record.path, {
        id: `id-${this.nextId++}`,
        path: record.path,
        filename: record.filename,
        libraryRoot: record.libraryRoot ?? null,
        directory: record.directory,
        format: record.format,
        duration: record.duration,
        fileSize: record.fileSize,
        mtimeMs: record.mtimeMs,
        removedAt: null,
      });
    }
  }
}

class FakeSeam implements FileSystemSeam {
  walks = 0;
  batches: string[][] = [];
  readonly stats = new Map<string, { size: number; mtimeMs: number }>();

  async stat(filePath: string) {
    const stats = this.stats.get(filePath);
    if (!stats) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return stats;
  }

  async existsReadableDirectory() {}

  async findFirstAudioFile() {
    return null;
  }

  async *streamAudioFileBatches(
    _rootPath: string,
    options?: {
      onDiscover?: (filePath: string) => void;
      onError?: (directory: string, error: unknown) => void;
    },
  ) {
    this.walks += 1;
    for (const batch of this.batches) {
      for (const filePath of batch) options?.onDiscover?.(filePath);
      yield batch;
    }
  }
}

function emptyNativeStream() {
  return async function* (): AsyncGenerator<
    NativeDiscoverBatch,
    NativeDiscoverSummary,
    void
  > {
    return {
      status: "ok",
      records: 0,
      statErrors: 0,
      walkErrors: 0,
      dirErrors: 0,
      truncated: false,
    };
  };
}

function fakeController(
  mode: "on" | "shadow" | "off",
  stream: (
    root: string,
    options: { onWalkError?: (error: NativeWalkError) => void },
  ) => AsyncGenerator<NativeDiscoverBatch, NativeDiscoverSummary, void>,
) {
  const log = vi.fn<(line: string) => void>();
  let disabledReason: string | null = null;
  const controller: NativeDiscoverController & {
    available: boolean;
    disabledReason: string | null;
    log: typeof log;
  } = {
    mode,
    available: true,
    get disabledReason() {
      return disabledReason;
    },
    enabledFor: () => mode !== "off" && disabledReason === null,
    disable(reason: string) {
      disabledReason = reason;
    },
    stream,
    log,
  };
  return controller;
}

function makeContext(
  controller: NativeDiscoverController,
  seam: FileSystemSeam,
  repo: FakeRepo,
) {
  const status = createScanStatus();
  status.running = true;
  const context: ScanPhaseContext = {
    fileRepo: repo as unknown as ScanPhaseContext["fileRepo"],
    fs: seam,
    status,
    nativeDiscover: controller,
    refreshAllMetadata: false,
    metadataExtractionVersion: 1,
    pendingRows: new Map(),
    emitProgress: () => {},
    incrementScanErrors: () => {
      status.errors += 1;
      status.failed = status.errors;
    },
  };
  return context;
}

function metadataQueue() {
  return {
    enqueue: vi.fn(async () => {}),
  } as unknown as Parameters<typeof discoverRoots>[4];
}

const fileRecord: NativeDiscoverRecord = {
  kind: "file",
  relPath: "a.mp3",
  size: 10,
  mtimeMs: 1000,
};

const seenRecord: NativeDiscoverRecord = {
  kind: "seen",
  relPath: "bad.mp3",
};

async function run(
  controller: NativeDiscoverController,
  seam: FakeSeam,
  repo: FakeRepo,
  queue: ReturnType<typeof metadataQueue> = metadataQueue(),
) {
  const context = makeContext(controller, seam, repo);
  const seenPaths = new Set<string>();
  const arrivals: string[] = [];
  const healthy = await discoverRoots(
    context,
    [ROOT],
    new Date().toISOString(),
    seenPaths,
    queue,
    arrivals,
  );
  return { context, seenPaths, arrivals, healthy, queue };
}

describe("discoverRoots native fallback", () => {
  it("re-walks Node exactly once when native fails before the first batch", async () => {
    const seam = new FakeSeam();
    const filePath = path.join(ROOT, "a.mp3");
    seam.batches = [[filePath]];
    seam.stats.set(filePath, { size: 10, mtimeMs: 1000 });
    const repo = new FakeRepo();
    const controller = fakeController("on", async function* () {
      throw new NativeDiscoverError("startup", "spawn_failed", "no sidecar");
    });

    const result = await run(controller, seam, repo);

    expect(seam.walks).toBe(1);
    expect(result.healthy.has(ROOT)).toBe(true);
    expect(result.context.status.indexed).toBe(1);
    expect(result.context.status.discovered).toBe(1);
    expect(result.context.status.errors).toBe(0);
    expect(result.seenPaths.has(filePath)).toBe(true);
    expect(controller.disabledReason).toBe("startup:spawn_failed");
    expect(
      controller.log.mock.calls.some(([line]) =>
        String(line).includes("outcome=fallback"),
      ),
    ).toBe(true);
  });

  it("keeps applied batches, marks the root unhealthy and never re-walks after a crash", async () => {
    const seam = new FakeSeam();
    const repo = new FakeRepo();
    const controller = fakeController("on", async function* () {
      yield { records: [fileRecord] };
      throw new NativeDiscoverError("crash", "missing_z", "truncated");
    });

    const result = await run(controller, seam, repo);

    expect(seam.walks).toBe(0);
    expect(result.healthy.has(ROOT)).toBe(false);
    expect(result.context.status.indexed).toBe(1);
    expect(result.context.status.discovered).toBe(1);
    expect(result.context.status.errors).toBe(1);
    expect(result.seenPaths.has(path.join(ROOT, "a.mp3"))).toBe(true);
    expect(repo.upserts).toHaveLength(1);
    expect(controller.disabledReason).toBe("crash:missing_z");
    expect(
      controller.log.mock.calls.some(([line]) =>
        String(line).includes("outcome=aborted"),
      ),
    ).toBe(true);
  });

  it("counts an S record as seen and error but keeps the root healthy", async () => {
    const seam = new FakeSeam();
    const repo = new FakeRepo();
    const seenSummary: NativeDiscoverSummary = {
      status: "partial",
      records: 0,
      statErrors: 1,
      walkErrors: 0,
      dirErrors: 0,
      truncated: false,
    };
    const controller = fakeController("on", async function* () {
      yield { records: [seenRecord] };
      return seenSummary;
    });

    const result = await run(controller, seam, repo);

    const seenPath = path.join(ROOT, "bad.mp3");
    expect(result.healthy.has(ROOT)).toBe(true);
    expect(result.context.status.discovered).toBe(1);
    expect(result.context.status.indexed).toBe(0);
    expect(result.context.status.errors).toBe(1);
    expect(result.seenPaths.has(seenPath)).toBe(true);
    expect(repo.upserts).toHaveLength(0);
    expect(repo.touched.flat()).toHaveLength(0);
  });

  it("suppresses removals for a dir error but not for an entry error", async () => {
    const filePath = path.join(ROOT, "a.mp3");

    const runWithScope = async (scope: "dir" | "entry") => {
      const seam = new FakeSeam();
      const repo = new FakeRepo();
      const summary: NativeDiscoverSummary = {
        status: "partial",
        records: 1,
        statErrors: 0,
        walkErrors: 1,
        dirErrors: scope === "dir" ? 1 : 0,
        truncated: false,
      };
      const controller = fakeController("on", async function* (
        _root,
        options,
      ) {
        options.onWalkError?.({
          scope,
          relPath: scope === "dir" ? "locked" : "a.mp3",
          code: "EACCES",
          message: "denied",
        });
        yield { records: [fileRecord] };
        return summary;
      });
      const result = await run(controller, seam, repo);
      return { result, filePath };
    };

    const dir = await runWithScope("dir");
    expect(dir.result.healthy.has(ROOT)).toBe(false);
    expect(dir.result.context.status.errors).toBe(1);
    expect(dir.result.seenPaths.has(dir.filePath)).toBe(true);

    const entry = await runWithScope("entry");
    expect(entry.result.healthy.has(ROOT)).toBe(true);
    expect(entry.result.context.status.errors).toBe(1);
  });

  it("uses the untouched Node path with identical batches when the flag is off", async () => {
    const seam = new FakeSeam();
    const first = path.join(ROOT, "a.mp3");
    const second = path.join(ROOT, "sub", "b.wav");
    seam.batches = [[first], [second]];
    seam.stats.set(first, { size: 10, mtimeMs: 1000 });
    seam.stats.set(second, { size: 20, mtimeMs: 2000 });
    const repo = new FakeRepo();
    const stream = vi.fn(emptyNativeStream());
    const controller = fakeController("off", stream);

    const result = await run(controller, seam, repo);

    expect(stream).not.toHaveBeenCalled();
    expect(seam.walks).toBe(1);
    expect(result.context.status.discovered).toBe(2);
    expect(result.context.status.indexed).toBe(2);
    expect(result.context.status.added).toBe(2);
    expect(result.healthy.has(ROOT)).toBe(true);
    // The merged write policy is dotlight's: discovery admits a row to the
    // metadata queue and writes it once after extraction, so the same rule
    // holds for the Node walker and the native sidecar. Nothing is upserted
    // during discovery.
    expect(repo.upserts).toEqual([]);
    const queued = (result.queue.enqueue as unknown as { mock: { calls: Array<[{ filePath: string; fileSize: number }]> } })
      .mock.calls.map(([task]) => ({ filePath: task.filePath, fileSize: task.fileSize }));
    expect(queued).toEqual([
      { filePath: first, fileSize: 10 },
      { filePath: second, fileSize: 20 },
    ]);
    expect(result.context.pendingRows.size).toBe(0);
    expect(controller.log).not.toHaveBeenCalled();
  });
});
