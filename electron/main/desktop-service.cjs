const { app, clipboard, nativeImage, shell } = require("electron");

const { CHANNELS } = require("./ipc-channels.cjs");
const { DRAG_STAGING_DIRECTORY, createDragStaging } = require("./drag-staging.cjs");

const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { getDesktopServerUrl } = require("./server-url.cjs");

process.env.FOLEYARD_GRANT_SECRET ||= randomBytes(32).toString("hex");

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

/**
 * Drag-out staging state for this app session. Created on first use so a
 * build without the desktop runtime never touches the temp directory.
 */
let dragStaging = null;

function getDragStaging() {
  dragStaging ??= createDragStaging({
    baseUrl: getDesktopServerUrl,
    stagingRoot: path.join(app.getPath("temp"), DRAG_STAGING_DIRECTORY),
  });
  return dragStaging;
}

/**
 * One execute prepares the whole drag. Drop Rules stages copies for the
 * configured rules and returns one drag path per file; a disabled,
 * unapproved, or unconfigured extension hands back what it can and the
 * caller resolves the rest through the batched fallback.
 */
async function prepareDropRulesDrag(fileIds) {
  return getDragStaging().prepareDrag(fileIds);
}

/** Batched fallback for ids Drop Rules did not prepare. */
async function resolveIndexedFiles(fileIds) {
  return getDragStaging().resolveIndexedFiles(fileIds);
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
