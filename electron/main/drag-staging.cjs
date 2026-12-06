const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");

/**
 * Drag-out staging for `desktop:start-drag-file`.
 *
 * One drag is prepared by a single `drop-rules-v2.prepare-drag` execute; the
 * desktop app only falls back to the batched `/api/files?ids=` read when Drop
 * Rules did not produce a path for a file (disabled, unapproved, unconfigured,
 * or a failed stage).
 *
 * Staging is app-owned and grant-scoped:
 * - The staging root (`<temp>/foleyard-drag-staging`) is the grant root. Its
 *   grant is minted once per app session, the first time a drag actually needs
 *   staged copies, so the grant store and its token map do not grow per drag.
 * - Each drag stages into its own `drag-*` subfolder under that root, so
 *   rename-pattern names never collide with an earlier drag. The app creates
 *   the folder; the handler writes inside it through the granted root, and the
 *   containment check still authorizes against the grant root.
 * - The first execute runs without staging. Drop Rules reports
 *   `needsStaging: true` when the configured rules would copy/rename, and only
 *   then does the app create a directory and mint the session grant. A drag
 *   that cannot run Drop Rules (disabled, unapproved) therefore creates
 *   neither, and costs one execute plus one batched fallback read.
 * - Subfolders older than a day are swept, never one a drag in progress is
 *   using, and only real directories below the app-owned root.
 *
 * No `electron` import: the host passes the server origin and the staging root
 * so this module is testable against a fake server and a throwaway directory.
 */

const DROP_RULES_EXTENSION_ID = "drop-rules-v2";
const DROP_RULES_PREPARE_DRAG = "drop-rules-v2.prepare-drag";
/** Name of the app-owned staging folder the session grant covers. */
const DRAG_STAGING_DIRECTORY = "foleyard-drag-staging";
/** Per-drag subfolder prefix; only these are swept. */
const DRAG_STAGING_PREFIX = "drag-";
const DRAG_STAGING_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/**
 * Ids per `/api/files?ids=` request. 200 UUIDs are ~7 KB of query string,
 * well under Node's 16 KB default request-header limit, so a batch of any
 * size stays safe on its own.
 */
const MAX_FALLBACK_IDS = 200;

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   baseUrl: string | (() => string),
 *   stagingRoot: string,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 * }} options
 */
function createDragStaging(options) {
  const fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  const now = options.now ?? (() => Date.now());
  const stagingRoot = options.stagingRoot;
  const serverUrl = () => (typeof options.baseUrl === "function" ? options.baseUrl() : options.baseUrl);

  /** One grant per app session, minted when a drag first needs staging. */
  let stagingGrantId = null;
  /** Whether the last prepared drag actually staged copies. */
  let stagingNeeded = false;
  /** Subfolders a drag is writing into right now; the sweep never touches them. */
  const activeDirectories = new Set();

  async function executePrepareDrag(fileIds, staging) {
    let response;
    try {
      response = await fetchImpl(`${serverUrl()}/api/extensions-v2/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extensionId: DROP_RULES_EXTENSION_ID,
          commandId: DROP_RULES_PREPARE_DRAG,
          selection: { fileIds, dropFileCount: fileIds.length },
          input: {
            fileIds,
            ...(staging
              ? {
                  stagingGrantId: staging.grantId,
                  stagingSubdirectory: staging.directoryName,
                }
              : {}),
          },
        }),
      });
    } catch (error) {
      return {
        kind: "failed",
        error: error instanceof Error ? error.message : String(error),
      };
    }

    const data = await readJson(response);
    if (!response.ok || !data?.ok) {
      const code = data?.error?.code;
      return {
        // A staging write rejected after the grant was minted most likely
        // means the server's grant store went away (dev server restart). Drop
        // the cached grant and let the caller mint a fresh one.
        kind: staging && code === "permission-denied" ? "grant-rejected" : "failed",
        error: data?.error?.message ?? "Drop Rules did not prepare the drag",
      };
    }

    const value = data?.outcome?.value;
    if (value?.needsStaging === true) {
      return { kind: "needs-staging" };
    }
    if (!Array.isArray(value?.fileIds) || !Array.isArray(value?.dragPaths)) {
      return { kind: "failed", error: "Drop Rules returned no drag paths" };
    }

    const paths = new Map();
    value.fileIds.forEach((fileId, index) => {
      const dragPath = value.dragPaths[index];
      if (typeof fileId === "string" && typeof dragPath === "string") {
        paths.set(fileId, dragPath);
      }
    });
    return {
      kind: "ok",
      paths,
      staged: typeof value.staged === "number" ? value.staged : 0,
    };
  }

  /** Mint the one grant this app session needs for its staging root. */
  async function ensureStagingGrant() {
    if (stagingGrantId) {
      return { ok: true, grantId: stagingGrantId };
    }
    try {
      await fs.promises.mkdir(stagingRoot, { recursive: true });
      const response = await fetchImpl(`${serverUrl()}/api/extensions-v2/grants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extensionId: DROP_RULES_EXTENSION_ID,
          directoryPath: stagingRoot,
        }),
      });
      const data = await readJson(response);
      if (!response.ok || !data?.ok || typeof data.grantId !== "string") {
        return {
          ok: false,
          error: data?.error?.message ?? "Could not grant the drag staging folder",
        };
      }
      stagingGrantId = data.grantId;
      return { ok: true, grantId: stagingGrantId };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not grant the drag staging folder",
      };
    }
  }

  async function removeDragDirectory(directoryName) {
    activeDirectories.delete(directoryName);
    try {
      await fs.promises.rm(path.join(stagingRoot, directoryName), {
        recursive: true,
        force: true,
      });
    } catch {
      // The sweep retries anything this drag left behind.
    }
  }

  /**
   * Sweep whole per-drag subfolders older than a day. Only real directories
   * with our own prefix, directly under the app-owned root, and not in use by
   * a drag in progress are removed: a link or another program's folder in the
   * temp root is left alone.
   */
  async function sweepStagingRoot() {
    let entries = [];
    try {
      entries = await fs.promises.readdir(stagingRoot, { withFileTypes: true });
    } catch {
      return 0;
    }
    const root = path.resolve(stagingRoot);
    const cutoff = now() - DRAG_STAGING_MAX_AGE_MS;
    let removed = 0;
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith(DRAG_STAGING_PREFIX)) {
        continue;
      }
      // A folder a drag is staging into is never swept, however old it looks.
      if (activeDirectories.has(entry.name)) {
        continue;
      }
      const target = path.resolve(stagingRoot, entry.name);
      if (path.dirname(target) !== root) {
        continue;
      }
      try {
        const stat = await fs.promises.lstat(target);
        if (!stat.isDirectory() || stat.isSymbolicLink() || stat.mtimeMs >= cutoff) {
          continue;
        }
        await fs.promises.rm(target, { recursive: true, force: true });
        removed += 1;
      } catch {
        // Another drag already removed it, or it is not ours to remove.
      }
    }
    return removed;
  }

  /**
   * Create this drag's staging subfolder and run the execute against it.
   * An empty folder is removed again when nothing was staged.
   */
  async function executeStaged(fileIds) {
    const granted = await ensureStagingGrant();
    if (!granted.ok) {
      return { kind: "failed", error: granted.error };
    }
    // Sweep before adding a folder: old folders go, the new one stays.
    void sweepStagingRoot();

    const directoryName = `${DRAG_STAGING_PREFIX}${now().toString(36)}-${randomBytes(4).toString("hex")}`;
    try {
      await fs.promises.mkdir(path.join(stagingRoot, directoryName), {
        recursive: true,
      });
    } catch (error) {
      return {
        kind: "failed",
        error:
          error instanceof Error
            ? error.message
            : "Could not create the drag staging folder",
      };
    }

    activeDirectories.add(directoryName);
    const attempt = await executePrepareDrag(fileIds, {
      grantId: granted.grantId,
      directoryName,
    });
    if (attempt.kind !== "ok" || attempt.staged === 0) {
      await removeDragDirectory(directoryName);
    } else {
      activeDirectories.delete(directoryName);
    }
    return attempt;
  }

  /**
   * Resolve ids through the existing ids-hydration route in bounded batches,
   * instead of one desktop-file request per file.
   */
  async function resolveIndexedFiles(fileIds) {
    const paths = [];
    for (let start = 0; start < fileIds.length; start += MAX_FALLBACK_IDS) {
      const batch = fileIds.slice(start, start + MAX_FALLBACK_IDS);
      try {
        const response = await fetchImpl(
          `${serverUrl()}/api/files?ids=${batch
            .map((id) => encodeURIComponent(id))
            .join(",")}`,
        );
        const data = await readJson(response);
        if (!response.ok || !Array.isArray(data?.files)) {
          return { ok: false, error: data?.error ?? "Failed to resolve files" };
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

  /**
   * Prepare one drag. Returns a path per file Drop Rules prepared; the caller
   * resolves anything else through `resolveIndexedFiles`.
   */
  async function prepareDrag(fileIds) {
    let attempt = null;
    if (stagingGrantId && stagingNeeded) {
      // Staging proved useful last time, so skip the extra probe execute.
      attempt = await executeStaged(fileIds);
      if (attempt.kind === "grant-rejected") {
        stagingGrantId = null;
        stagingNeeded = false;
        attempt = null;
      }
    }
    if (!attempt) {
      attempt = await executePrepareDrag(fileIds, null);
    }
    if (attempt.kind === "needs-staging") {
      attempt = await executeStaged(fileIds);
      if (attempt.kind === "grant-rejected") {
        // The fresh grant was rejected too; fall back rather than loop.
        stagingGrantId = null;
        stagingNeeded = false;
        attempt = { kind: "failed", error: "Drop Rules rejected the staging grant" };
      }
    }

    if (attempt.kind === "ok") {
      stagingNeeded = attempt.staged > 0;
      return { ok: true, paths: attempt.paths, staged: attempt.staged };
    }
    stagingNeeded = false;
    return {
      ok: false,
      error:
        attempt.error ??
        (attempt.kind === "needs-staging"
          ? "Drop Rules needs a staging folder for this drag"
          : "Drop Rules did not prepare the drag"),
    };
  }

  return {
    prepareDrag,
    resolveIndexedFiles,
    sweepStagingRoot,
    /** Session grant ID, if one was minted; null means none was needed. */
    get stagingGrantId() {
      return stagingGrantId;
    },
  };
}

module.exports = {
  DRAG_STAGING_DIRECTORY,
  DRAG_STAGING_MAX_AGE_MS,
  DRAG_STAGING_PREFIX,
  MAX_FALLBACK_IDS,
  createDragStaging,
};
