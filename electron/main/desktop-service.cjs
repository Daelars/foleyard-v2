const { app, clipboard, nativeImage, shell } = require("electron");

const { CHANNELS } = require("./ipc-channels.cjs");

const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { getDesktopServerUrl } = require("./server-url.cjs");

process.env.FOLEYARD_GRANT_SECRET ||= randomBytes(32).toString("hex");

const DROP_RULES_EXTENSION_ID = "drop-rules-v2";
const DROP_RULES_PREPARE_DRAG = "drop-rules-v2.prepare-drag";
/** Name of the app-owned staging folder grants cover for drag-out copies. */
const DRAG_STAGING_DIRECTORY = "foleyard-drag-staging";
/** Per-drag subfolder prefix; only these are swept. */
const DRAG_STAGING_PREFIX = "drag-";
const DRAG_STAGING_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** `/api/files?ids=` accepts at most this many ids per request. */
const MAX_FALLBACK_IDS = 1000;

async function grantDirectoryPath(directoryPath) {
  const response = await fetch(`${getDesktopServerUrl()}/api/desktop/grants`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-foleyard-grant-secret": process.env.FOLEYARD_GRANT_SECRET },
    body: JSON.stringify({ path: directoryPath }),
  });
  const result = await response.json();
  return response.ok ? result : { ok: false, error: result.error ?? "Could not grant folder access" };
}

async function resolveIndexedFile(fileId) {
  try {
    const response = await fetch(
      `${getDesktopServerUrl()}/api/desktop/file?id=${encodeURIComponent(fileId)}`,
    );
    const data = await response.json();

    if (!response.ok || !data.file) {
      return { ok: false, error: data.error ?? "File is not indexed" };
    }

    return { ok: true, file: data.file };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to resolve file",
    };
  }
}

/** Folder that receives staged drag-out copies; inside the app's temp dir. */
function dragStagingRoot() {
  return path.join(app.getPath("temp"), DRAG_STAGING_DIRECTORY);
}

/**
 * Remove whole per-drag staging folders older than a day. Only entries with
 * our own prefix that are real directories are touched: a link or a user's
 * folder dropped in the temp root is left alone.
 */
async function sweepDragStagingRoot(root) {
  let entries = [];
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  const cutoff = Date.now() - DRAG_STAGING_MAX_AGE_MS;
  await Promise.all(
    entries
      .filter(
        (entry) => entry.isDirectory() && entry.name.startsWith(DRAG_STAGING_PREFIX),
      )
      .map(async (entry) => {
        const target = path.join(root, entry.name);
        try {
          const stat = await fs.promises.stat(target);
          if (stat.mtimeMs < cutoff) {
            await fs.promises.rm(target, { recursive: true, force: true });
          }
        } catch {
          // A folder another drag already cleaned up is already gone.
        }
      }),
  );
}

/**
 * Grant Drop Rules a fresh per-drag staging folder. Each drag gets its own
 * directory, so rename-pattern names never collide with an earlier drag, and
 * the grant is the same mechanism the desktop folder picker uses.
 */
async function createDragStagingGrant() {
  const root = dragStagingRoot();
  await fs.promises.mkdir(root, { recursive: true });
  // Sweep in the background: a drag must not wait on old staging cleanup.
  void sweepDragStagingRoot(root);
  const directory = path.join(
    root,
    `${DRAG_STAGING_PREFIX}${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`,
  );
  await fs.promises.mkdir(directory, { recursive: true });
  const response = await fetch(
    `${getDesktopServerUrl()}/api/extensions-v2/grants`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        extensionId: DROP_RULES_EXTENSION_ID,
        directoryPath: directory,
      }),
    },
  );
  const data = await response.json();
  if (!response.ok || !data?.ok || typeof data.grantId !== "string") {
    throw new Error(
      data?.error?.message ?? "Could not grant the drag staging folder",
    );
  }
  return data.grantId;
}

/**
 * One execute prepares the whole drag. Drop Rules stages copies for the
 * configured rules and returns one drag path per file; a disabled or
 * unapproved extension fails the preflight and the caller falls back to the
 * raw indexed paths.
 */
async function prepareDropRulesDrag(fileIds) {
  try {
    let stagingGrantId = null;
    try {
      stagingGrantId = await createDragStagingGrant();
    } catch {
      // Without a grant the prepare-drag call still reports the typed reason;
      // the drag falls back to indexed paths.
    }

    const response = await fetch(
      `${getDesktopServerUrl()}/api/extensions-v2/execute`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extensionId: DROP_RULES_EXTENSION_ID,
          commandId: DROP_RULES_PREPARE_DRAG,
          selection: { fileIds, dropFileCount: fileIds.length },
          input: { fileIds, ...(stagingGrantId ? { stagingGrantId } : {}) },
        }),
      },
    );
    const data = await response.json();
    const value = data?.outcome?.value;
    const paths = new Map();

    if (
      response.ok &&
      data?.ok &&
      Array.isArray(value?.fileIds) &&
      Array.isArray(value?.dragPaths)
    ) {
      value.fileIds.forEach((fileId, index) => {
        const dragPath = value.dragPaths[index];
        if (typeof fileId === "string" && typeof dragPath === "string") {
          paths.set(fileId, dragPath);
        }
      });
      return { ok: true, paths };
    }

    const message = data?.error?.message;
    return {
      ok: false,
      error: message ?? "Drop Rules did not prepare the drag",
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to prepare the Drop Rules drag",
    };
  }
}

/**
 * Batched fallback: resolve all remaining ids through the existing
 * ids-hydration route instead of one desktop-file request per file.
 */
async function resolveIndexedFiles(fileIds) {
  const paths = [];
  for (let start = 0; start < fileIds.length; start += MAX_FALLBACK_IDS) {
    const batch = fileIds.slice(start, start + MAX_FALLBACK_IDS);
    try {
      const response = await fetch(
        `${getDesktopServerUrl()}/api/files?ids=${batch
          .map((id) => encodeURIComponent(id))
          .join(",")}`,
      );
      const data = await response.json();
      if (!response.ok || !Array.isArray(data?.files)) {
        return {
          ok: false,
          error: data?.error ?? "Failed to resolve files",
        };
      }
      const byId = new Map(data.files.map((file) => [file.id, file.path]));
      for (const fileId of batch) {
        const resolved = byId.get(fileId);
        if (typeof resolved !== "string" || resolved.length === 0) {
          return { ok: false, error: "File is not indexed" };
        }
        paths.push(resolved);
      }
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to resolve files",
      };
    }
  }
  return { ok: true, paths };
}

/** True when every drag path still exists on disk. */
async function allPathsExist(paths) {
  const checks = await Promise.all(
    paths.map(async (candidate) => {
      try {
        await fs.promises.access(candidate);
        return true;
      } catch {
        return false;
      }
    }),
  );
  return checks.every(Boolean);
}

function createDragIcon() {
  const size = 32;
  const canvas = Buffer.alloc(size * size * 4);

  for (let index = 0; index < size * size; index += 1) {
    canvas[index * 4 + 0] = 255;
    canvas[index * 4 + 1] = 255;
    canvas[index * 4 + 2] = 255;
    canvas[index * 4 + 3] = 255;
  }

  return nativeImage.createFromBuffer(canvas, { width: size, height: size });
}

async function startDragFile(event, payload) {
  const fileIds = Array.isArray(payload?.fileIds)
    ? [...new Set(payload.fileIds.filter((id) => typeof id === "string" && id))]
    : [];

  if (fileIds.length === 0) {
    event.sender.send(CHANNELS["desktop:action-error"], "Missing file ids");
    return;
  }

  const files = [];
  const prepared = await prepareDropRulesDrag(fileIds);
  const pathsById = prepared.ok ? prepared.paths : new Map();
  const remaining = fileIds.filter((fileId) => !pathsById.has(fileId));

  if (remaining.length > 0) {
    const resolved = await resolveIndexedFiles(remaining);
    if (!resolved.ok) {
      event.sender.send(CHANNELS["desktop:action-error"], resolved.error);
      return;
    }
    remaining.forEach((fileId, index) => {
      pathsById.set(fileId, resolved.paths[index]);
    });
  }

  for (const fileId of fileIds) {
    const dragPath = pathsById.get(fileId);
    if (typeof dragPath !== "string") {
      event.sender.send(CHANNELS["desktop:action-error"], "File is not indexed");
      return;
    }
    files.push(dragPath);
  }

  if (!(await allPathsExist(files))) {
    event.sender.send(
      CHANNELS["desktop:action-error"],
      "File no longer exists on disk",
    );
    return;
  }

  event.sender.startDrag({
    files,
    icon: createDragIcon(),
  });
}

const DESKTOP_TRASH_KEY = "__foleyardDesktopTrashItem";

/**
 * Hand the bundled Next server — same main process in packaged builds — the
 * OS Recycle Bin / Trash action for permanent library deletion. The server
 * cannot reach Electron itself, so the capability crosses as a single global
 * that `src/lib/files/disposal.ts` reads; without it the server falls back to
 * unlinking and reports that the file was not recoverable.
 */
function installDesktopTrashItem() {
  globalThis[DESKTOP_TRASH_KEY] = async (target) => {
    if (typeof target !== "string" || target.length === 0) {
      throw new Error("A path is required to trash a file");
    }
    await shell.trashItem(target);
  };
}

async function copyFilePath(fileId) {
  const resolved = await resolveIndexedFile(fileId);
  if (!resolved.ok) {
    return resolved;
  }

  clipboard.writeText(resolved.file.path);
  return { ok: true, path: resolved.file.path };
}

async function revealInExplorer(fileId) {
  const resolved = await resolveIndexedFile(fileId);
  if (!resolved.ok) {
    return resolved;
  }

  shell.showItemInFolder(resolved.file.path);
  return { ok: true, path: resolved.file.path };
}

async function openFileExternally(fileId) {
  const resolved = await resolveIndexedFile(fileId);
  if (!resolved.ok) {
    return resolved;
  }

  const error = await shell.openPath(resolved.file.path);
  if (error) {
    return { ok: false, error };
  }

  return { ok: true, path: resolved.file.path };
}

async function revealPath(candidatePath) {
  let resolvedPath = null;

  if (!resolvedPath) {
    try {
      const response = await fetch(`${getDesktopServerUrl()}/api/desktop/path`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: candidatePath }),
      });
      const data = await response.json();
      if (response.ok && typeof data.path === "string") {
        resolvedPath = data.path;
      }
    } catch {}
  }

  if (!resolvedPath) {
    return { ok: false, error: "Path is outside the Library or chosen folders" };
  }

  shell.showItemInFolder(resolvedPath);
  return { ok: true, path: resolvedPath };
}

module.exports = {
  copyFilePath,
  grantDirectoryPath,
  installDesktopTrashItem,
  openFileExternally,
  revealPath,
  revealInExplorer,
  startDragFile,
};
