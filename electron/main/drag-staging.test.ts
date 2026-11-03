import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  DRAG_STAGING_DIRECTORY,
  MAX_FALLBACK_IDS,
  createDragStaging,
} from "./drag-staging.cjs";

/**
 * Drag-out staging against a fake server and a throwaway staging root. The
 * assertions are about the desktop app's own bookkeeping: how many grants it
 * mints, which requests it sends, and which folders it creates or sweeps, not
 * about Drop Rules (covered in the tool's own tests).
 */

type RecordedRequest = {
  method: string;
  path: string;
  search: string;
  body?: Record<string, unknown>;
};

type FakeDropRules = {
  origin: string;
  requests: RecordedRequest[];
  grantsIssued: number;
  /** Drop Rules is enabled and its rules stage copies. */
  enabled: boolean;
  /** The configured rules copy/rename, so a drag needs staging. */
  stagesCopies: boolean;
  forgetGrants: () => void;
  holdStagedExecute: () => { release: () => void; started: Promise<void> };
};

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

function immediate(values: Record<string, unknown>) {
  return { ok: true, outcome: { kind: "immediate", value: values } };
}

function prepareDragResult(fileIds: string[], dragPaths: string[], staged: number) {
  return immediate({
    fileIds,
    outputNames: fileIds.map((id) => `${id}.mp3`),
    dragPaths,
    staged,
    needsStaging: false,
    missing: [],
    failed: [],
    failedReasons: [],
  });
}

async function startFakeDropRules(): Promise<FakeDropRules> {
  const state: FakeDropRules = {
    origin: "",
    requests: [],
    grantsIssued: 0,
    enabled: true,
    stagesCopies: true,
    forgetGrants: () => grantedRoots.clear(),
    holdStagedExecute: () => {
      let release!: () => void;
      let started!: () => void;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const startedPromise = new Promise<void>((resolve) => {
        started = resolve;
      });
      hold = { release, started, released };
      return { release: () => release(), started: startedPromise };
    },
  };
  const grantedRoots = new Map<string, string>();
  let hold: {
    release: () => void;
    started: () => void;
    released: Promise<void>;
  } | null = null;

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const body = request.method === "POST" ? await readBody(request) : undefined;
    state.requests.push({
      method: request.method ?? "GET",
      path: url.pathname,
      search: url.search,
      ...(body ? { body } : {}),
    });

    if (url.pathname === "/api/extensions-v2/execute") {
      const input = (body?.input ?? {}) as {
        fileIds?: string[];
        stagingGrantId?: string;
        stagingSubdirectory?: string;
      };
      const fileIds = input.fileIds ?? [];
      if (!state.enabled) {
        send(response, 403, {
          ok: false,
          error: { code: "extension-disabled", message: "Drop Rules is disabled." },
        });
        return;
      }
      if (input.stagingGrantId) {
        const root = grantedRoots.get(input.stagingGrantId);
        if (!root) {
          send(response, 403, {
            ok: false,
            error: {
              code: "permission-denied",
              message: `Destination grant "${input.stagingGrantId}" is unknown or was revoked.`,
            },
          });
          return;
        }
        if (hold) {
          const current = hold;
          hold = null;
          current.started();
          await current.released;
        }
        const directory = path.join(root, input.stagingSubdirectory ?? "");
        await fs.promises.mkdir(directory, { recursive: true });
        const dragPaths: string[] = [];
        for (const id of fileIds) {
          const file = path.join(directory, `${id}.mp3`);
          await fs.promises.writeFile(file, "staged");
          dragPaths.push(file);
        }
        send(response, 200, prepareDragResult(fileIds, dragPaths, fileIds.length));
        return;
      }
      if (state.stagesCopies) {
        send(
          response,
          200,
          immediate({
            fileIds: [],
            outputNames: [],
            dragPaths: [],
            staged: 0,
            needsStaging: true,
            missing: [],
            failed: [],
            failedReasons: [],
          }),
        );
        return;
      }
      send(
        response,
        200,
        prepareDragResult(
          fileIds,
          fileIds.map((id) => `/library/${id}.mp3`),
          0,
        ),
      );
      return;
    }

    if (url.pathname === "/api/extensions-v2/grants") {
      state.grantsIssued += 1;
      const grantId = `grant-${state.grantsIssued}`;
      grantedRoots.set(grantId, String(body?.directoryPath ?? ""));
      send(response, 200, {
        ok: true,
        grantId,
        path: String(body?.directoryPath ?? ""),
      });
      return;
    }

    if (url.pathname === "/api/files") {
      const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean);
      send(response, 200, {
        files: ids.map((id) => ({ id, path: `/library/${id}.mp3` })),
      });
      return;
    }

    send(response, 404, { ok: false, error: "unexpected request" });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no server port");
  state.origin = `http://127.0.0.1:${address.port}`;
  servers.add(server);
  return state;
}

const servers = new Set<ReturnType<typeof createServer>>();
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    [...servers].map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections?.();
        }),
    ),
  );
  servers.clear();
  for (const root of roots.splice(0)) {
    await fs.promises.rm(root, { recursive: true, force: true });
  }
});

function stagingRoot(): string {
  const root = path.join(
    os.tmpdir(),
    `${DRAG_STAGING_DIRECTORY}-test-${process.pid}-${Math.random().toString(36).slice(2)}`,
  );
  roots.push(root);
  return root;
}

function staging(state: FakeDropRules, root: string) {
  return createDragStaging({ baseUrl: state.origin, stagingRoot: root }) as {
    prepareDrag: (fileIds: string[]) => Promise<
      | { ok: true; paths: Map<string, string>; staged: number }
      | { ok: false; error: string }
    >;
    resolveIndexedFiles: (
      fileIds: string[],
    ) => Promise<{ ok: true; paths: string[] } | { ok: false; error: string }>;
    sweepStagingRoot: () => Promise<number>;
    stagingGrantId: string | null;
  };
}

/** What `startDragFile` does with the module. */
async function drag(
  app: ReturnType<typeof staging>,
  fileIds: string[],
): Promise<Map<string, string>> {
  const paths = new Map<string, string>();
  const prepared = await app.prepareDrag(fileIds);
  if (prepared.ok) {
    for (const [fileId, dragPath] of prepared.paths) paths.set(fileId, dragPath);
  }
  const remaining = fileIds.filter((fileId) => !paths.has(fileId));
  if (remaining.length > 0) {
    const resolved = await app.resolveIndexedFiles(remaining);
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      remaining.forEach((fileId, index) => paths.set(fileId, resolved.paths[index]!));
    }
  }
  return paths;
}

function countRequests(state: FakeDropRules, path: string): number {
  return state.requests.filter((request) => request.path === path).length;
}

const ids = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `file-${index}`);

describe("drag staging grants", () => {
  it("mints one grant per session and one folder per drag", async () => {
    const state = await startFakeDropRules();
    const root = stagingRoot();
    const app = staging(state, root);

    for (let dragIndex = 0; dragIndex < 10; dragIndex += 1) {
      const paths = await drag(app, ["a", "b", "c"]);
      expect(paths.size).toBe(3);
      for (const dragPath of paths.values()) {
        expect(dragPath.startsWith(root)).toBe(true);
        expect(fs.existsSync(dragPath)).toBe(true);
      }
    }

    expect(state.grantsIssued).toBe(1);
    expect(app.stagingGrantId).toBe("grant-1");
    expect(countRequests(state, "/api/extensions-v2/grants")).toBe(1);
    // One probe execute for the first drag, then one staged execute per drag.
    expect(countRequests(state, "/api/extensions-v2/execute")).toBe(11);
    expect(countRequests(state, "/api/files")).toBe(0);
    const folders = (await fs.promises.readdir(root, { withFileTypes: true })).filter(
      (entry) => entry.isDirectory(),
    );
    expect(folders).toHaveLength(10);
    expect(new Set(folders.map((entry) => entry.name)).size).toBe(10);
  });

  it("creates no grant and no folder when Drop Rules is disabled", async () => {
    const state = await startFakeDropRules();
    state.enabled = false;
    const root = stagingRoot();
    const app = staging(state, root);

    for (let dragIndex = 0; dragIndex < 10; dragIndex += 1) {
      const paths = await drag(app, ["a", "b"]);
      expect([...paths.values()].sort()).toEqual(["/library/a.mp3", "/library/b.mp3"]);
    }

    expect(state.grantsIssued).toBe(0);
    expect(app.stagingGrantId).toBeNull();
    expect(countRequests(state, "/api/extensions-v2/grants")).toBe(0);
    // A disabled drag is one execute plus one batched fallback read.
    expect(countRequests(state, "/api/extensions-v2/execute")).toBe(10);
    expect(countRequests(state, "/api/files")).toBe(10);
    expect(fs.existsSync(root)).toBe(false);
  });

  it("probes once and never mints a grant when no drag needs staging", async () => {
    const state = await startFakeDropRules();
    state.stagesCopies = false;
    const root = stagingRoot();
    const app = staging(state, root);

    for (let dragIndex = 0; dragIndex < 5; dragIndex += 1) {
      const paths = await drag(app, ["a"]);
      expect([...paths.values()]).toEqual(["/library/a.mp3"]);
    }

    expect(state.grantsIssued).toBe(0);
    expect(countRequests(state, "/api/extensions-v2/execute")).toBe(5);
    expect(countRequests(state, "/api/files")).toBe(0);
    expect(fs.existsSync(root)).toBe(false);
  });

  it("remints once when the server forgot the session grant", async () => {
    const state = await startFakeDropRules();
    const root = stagingRoot();
    const app = staging(state, root);

    expect((await app.prepareDrag(["a"])).ok).toBe(true);
    expect(state.grantsIssued).toBe(1);

    // A dev server restart clears the in-memory grant store.
    state.forgetGrants();
    const paths = await drag(app, ["a"]);

    expect([...paths.values()][0]?.startsWith(root)).toBe(true);
    expect(state.grantsIssued).toBe(2);
    expect(countRequests(state, "/api/files")).toBe(0);
  });
});

describe("drag staging sweep", () => {
  it("removes only old app-owned folders and leaves the rest alone", async () => {
    const state = await startFakeDropRules();
    const root = stagingRoot();
    const app = staging(state, root);
    await fs.promises.mkdir(root, { recursive: true });

    const old = path.join(root, "drag-old");
    const fresh = path.join(root, "drag-fresh");
    const foreign = path.join(root, "user-folder");
    const outside = stagingRoot();
    await fs.promises.mkdir(path.join(outside, "drag-elsewhere"), { recursive: true });
    for (const directory of [old, fresh, foreign]) {
      await fs.promises.mkdir(directory, { recursive: true });
      await fs.promises.writeFile(path.join(directory, "kept.mp3"), "x");
    }
    const ancient = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await fs.promises.utimes(old, ancient, ancient);
    await fs.promises.utimes(foreign, ancient, ancient);

    // A directory link in the root is not a folder we created.
    let linked = false;
    try {
      await fs.promises.symlink(outside, path.join(root, "drag-link"), "junction");
      linked = true;
    } catch {
      // Creating links needs privileges on some Windows setups.
    }

    const removed = await app.sweepStagingRoot();

    expect(removed).toBe(1);
    expect(fs.existsSync(old)).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
    expect(fs.existsSync(foreign)).toBe(true);
    expect(fs.existsSync(path.join(outside, "drag-elsewhere"))).toBe(true);
    if (linked) {
      expect(fs.existsSync(path.join(root, "drag-link"))).toBe(true);
      expect(fs.existsSync(path.join(outside, "kept.mp3"))).toBe(false);
    }
  });

  it("never sweeps the folder a drag is staging into", async () => {
    const state = await startFakeDropRules();
    const root = stagingRoot();
    const app = staging(state, root);
    const held = state.holdStagedExecute();

    const pending = app.prepareDrag(["a"]);
    await held.started;
    const folder = (await fs.promises.readdir(root, { withFileTypes: true })).find((entry) =>
      entry.isDirectory(),
    );
    expect(folder).toBeDefined();
    const target = path.join(root, folder!.name);
    const ancient = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await fs.promises.utimes(target, ancient, ancient);

    expect(await app.sweepStagingRoot()).toBe(0);
    expect(fs.existsSync(target)).toBe(true);

    held.release();
    expect((await pending).ok).toBe(true);
    expect(fs.existsSync(target)).toBe(true);
  });
});

describe("drag staging fallback batches", () => {
  it("keeps every fallback request short", async () => {
    const state = await startFakeDropRules();
    state.enabled = false;
    const root = stagingRoot();
    const app = staging(state, root);

    const fileIds = ids(MAX_FALLBACK_IDS * 2 + 5);
    const resolved = await app.resolveIndexedFiles(fileIds);

    expect(resolved.ok).toBe(true);
    expect(countRequests(state, "/api/files")).toBe(3);
    for (const request of state.requests.filter((entry) => entry.path === "/api/files")) {
      // Ids stay in the query string: keep every request far below the
      // 16 KB default request-header limit.
      expect(request.body).toBeUndefined();
      expect(request.search.length).toBeLessThan(8 * 1024);
    }
  });

  it("sends uuid-sized ids in batches that stay under a header limit", async () => {
    const state = await startFakeDropRules();
    state.enabled = false;
    const root = stagingRoot();
    const app = staging(state, root);
    const fileIds = Array.from(
      { length: MAX_FALLBACK_IDS + 1 },
      (_, index) => `6f1a4c2e-8a0b-4c3d-9e5f-${String(index).padStart(12, "0")}`,
    );

    const resolved = await app.resolveIndexedFiles(fileIds);

    expect(resolved.ok).toBe(true);
    expect(countRequests(state, "/api/files")).toBe(2);
    for (const request of state.requests.filter((entry) => entry.path === "/api/files")) {
      expect(request.search.length).toBeLessThan(8 * 1024);
    }
  });
});
