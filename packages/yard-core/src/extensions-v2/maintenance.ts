import type { ExtensionV2Permission } from "./definition";
import {
  authorizeV2CanonicalPath,
  type V2PathIo,
} from "./filesystem";
import { V2OperationError } from "./operations";
import type { V2SourceGrantStore } from "./source-grants";

/**
 * Folder listing and authorized deletion for v2 handlers (Yard Core
 * context, E1 #176).
 *
 * Folder Janitor v2 scans folders the user picks at runtime and Library
 * Gatherer v2 previews external source folders; both need a bounded
 * directory listing that never walks the whole disk in one call.
 * Empty-folder cleanup (janitor `delete-folders`) goes through the
 * authorized delete here instead of a recursive remove: the folder
 * must still be contained in a Library root and still be empty when it
 * is deleted, and anything else fails with a reason.
 *
 * Permission map (checked first on every call):
 * - `listFolder` → `files:read` plus a readable check: the folder must
 *   sit under a Library root, or under a live readable source grant
 *   issued to the calling extension (missing/expired/foreign grants
 *   deny, exactly like destination grants).
 * - `deleteEmptyFolder` → `files:delete` plus containment rechecked at
 *   delete time against the Library roots. Source-grant roots never
 *   authorize deletion: cleanup stays inside the Library.
 *
 * Bounds: each listing returns at most `V2_FOLDER_LIST_LIMIT` entries
 * with cursor paging, sorted by name so pages are stable. Deletion
 * removes one empty directory only — never files, never non-empty
 * folders, never a Library root itself.
 *
 * Cost model: names and kinds come from the directory read itself, so
 * `size` is null unless the caller asks for byte sizes with
 * `withSizes: true` (the Library Gatherer's preview does; walks that
 * only need names — the Janitor's — do not, which avoids one stat per
 * file). One listing is cached per canonical folder per invocation:
 * paging calls back into the same folder, and re-reading a 10k-file
 * folder once per page re-statted every file 20 times. The cache is
 * per operations instance (a fresh one per execute), is never used by
 * deletion, and serves only entries already observed through an
 * authorized read, so it opens no new path.
 *
 * Authorization: every folder is still canonicalized with `realpath`
 * immediately before it is read, so a directory swapped for a link
 * between the parent's listing and this call is denied. That check is
 * deliberately not skipped for children "already seen" during a walk:
 * the only evidence is the parent's listing, and the child can be
 * replaced by a junction after it. Only the root side is memoized per
 * invocation (`canonicalRootsOf`), which can narrow the check but
 * never widen it.
 *
 * Validation-to-use limits, stated honestly: containment and
 * emptiness are authorized at check time. Another local process can
 * change the folder between validation and use; the guards do not
 * provide atomic protection against that race.
 *
 * Framework-free: no database handles, no filesystem imports, no v1 imports.
 */

/** Largest directory page one listing call returns. */
export const V2_FOLDER_LIST_LIMIT = 500;

export type V2DirectoryEntryKind = "file" | "directory";

export type V2DirectoryEntry = {
  name: string;
  /** Canonical absolute path of the entry. */
  path: string;
  kind: V2DirectoryEntryKind;
  /** Byte size for files; null for directories and unknown sizes. */
  size: number | null;
};

/** Narrow filesystem surface behind the folder services. */
export type V2DirectoryListingOptions = {
  /**
   * Fill `size` for regular files. Off by default because it costs one
   * filesystem stat per file; only callers that display or sum bytes
   * (Library Gatherer's preview) need it.
   */
  withSizes?: boolean;
};

export type V2FolderScanPorts = {
  /** Configured readable Library roots. */
  libraryRoots(): readonly string[] | Promise<readonly string[]>;
  pathIo(): V2PathIo;
  /** Entries of one canonical directory, unsorted. */
  listDirectory(
    canonicalPath: string,
    options?: V2DirectoryListingOptions,
  ): Promise<V2DirectoryEntry[]>;
  /** Remove one canonical directory that the caller verified empty. */
  removeEmptyDirectory(canonicalPath: string): Promise<void>;
};

export type V2ListFolderInput = {
  /** Absolute folder path under a Library root. */
  path?: string;
  /** Readable source grant covering a folder outside the Library roots. */
  grantId?: string;
  limit?: number;
  /** Entry offset for paging; defaults to 0. */
  cursor?: number;
  /**
   * Fill byte sizes for the listed files. Defaults to false: a walk
   * that only needs names and kinds should not pay one stat per file.
   */
  withSizes?: boolean;
};

export type V2ListFolderResult = {
  /** Canonical folder that was listed. */
  root: string;
  entries: V2DirectoryEntry[];
  /** Next offset, or null when the listing is complete. */
  nextCursor: number | null;
  total: number;
};

export type V2FolderOperations = {
  listFolder(input: V2ListFolderInput): Promise<V2ListFolderResult>;
  deleteEmptyFolder(input: { path: string }): Promise<{ removed: string }>;
};

export type V2FolderFactoryArgs = {
  extensionId: string;
  effectivePermissions: readonly string[];
  folders?: V2FolderScanPorts;
  /** Readable grants for folders outside the Library roots. */
  sources?: V2SourceGrantStore;
  now?: string;
};

function denied(permission: string, extensionId: string): V2OperationError {
  return new V2OperationError(
    "permission-denied",
    `Extension "${extensionId}" lacks the "${permission}" permission for this operation; grant it to use this command.`,
  );
}

function unsupported(extensionId: string): V2OperationError {
  return new V2OperationError(
    "input-invalid",
    `Folder operations are not supported by this host binding; extension "${extensionId}" cannot reach them here.`,
  );
}

/** Folder services bound to one invocation. See the module docblock for the permission map. */
export function createV2FolderOperations(args: V2FolderFactoryArgs): V2FolderOperations {
  const effective = new Set(args.effectivePermissions);

  const require = (permission: ExtensionV2Permission): void => {
    if (!effective.has(permission)) throw denied(permission, args.extensionId);
  };

  const ports = (): V2FolderScanPorts => {
    if (!args.folders) throw unsupported(args.extensionId);
    return args.folders;
  };

  // One sorted listing per canonical folder per invocation (module
  // docblock): paging returns to the same folder, and a re-read per page
  // re-stat'ed every file and re-sorted every name. Failed listings are
  // evicted so a retry can hit the disk.
  const listingCache = new Map<string, Promise<V2DirectoryEntry[]>>();
  const sortedListing = (
    canonical: string,
    options: V2DirectoryListingOptions,
  ): Promise<V2DirectoryEntry[]> => {
    const key = `${options.withSizes === true ? "size" : "kind"}\u0000${canonical}`;
    const cached = listingCache.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const entries = await ports().listDirectory(canonical, options);
      return [...entries].sort((left, right) =>
        left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
      );
    })();
    listingCache.set(key, pending);
    pending.catch(() => {
      if (listingCache.get(key) === pending) listingCache.delete(key);
    });
    return pending;
  };

  // Canonical root paths memoized per operations instance. The
  // configured root list is still read on every authorization, so a
  // root removed mid-walk stops authorizing immediately; only the
  // `realpath` of an unchanged root is reused, and a root that moved
  // since it was resolved can only deny a candidate, never widen the
  // check (see authorizeV2CanonicalPath).
  const canonicalRootCache = new Map<string, string | null>();
  const canonicalRootsOf = async (roots: readonly string[]): Promise<string[]> => {
    const io = ports().pathIo();
    const canonicalRoots: string[] = [];
    for (const root of roots) {
      let canonical = canonicalRootCache.get(root);
      if (canonical === undefined) {
        try {
          canonical = await io.realpath(root);
        } catch {
          canonical = null;
        }
        canonicalRootCache.set(root, canonical);
      }
      if (canonical) canonicalRoots.push(canonical);
    }
    return canonicalRoots;
  };

  const readableFolder = async (candidate: string): Promise<string> => {
    const io = ports().pathIo();
    const roots = await canonicalRootsOf(await ports().libraryRoots());
    const authorized = await authorizeV2CanonicalPath(candidate, roots, io);
    if (!authorized.ok) {
      throw new V2OperationError("permission-denied", `Folder is not readable: ${authorized.message}`);
    }
    return authorized.canonicalPath;
  };

  return {
    async listFolder(input: V2ListFolderInput): Promise<V2ListFolderResult> {
      require("files:read");
      let canonical: string;
      if (input.grantId !== undefined) {
        if (!args.sources) throw unsupported(args.extensionId);
        const authorized = args.sources.authorize(input.grantId, args.extensionId, args.now);
        if (!authorized.ok) {
          throw new V2OperationError("permission-denied", authorized.message);
        }
        // The granted root itself is the listing scope: containment
        // runs against the grant root so the grant cannot be widened
        // into a sibling directory.
        const grantRoot = authorized.grant.rootPath;
        const listed = await authorizeV2CanonicalPath(
          input.path ?? grantRoot,
          await canonicalRootsOf([grantRoot]),
          ports().pathIo(),
        );
        if (!listed.ok) {
          throw new V2OperationError("permission-denied", `Folder is not readable: ${listed.message}`);
        }
        canonical = listed.canonicalPath;
      } else if (input.path !== undefined) {
        if (typeof input.path !== "string" || !input.path.trim()) {
          throw new V2OperationError("input-invalid", "Folder path must be a non-empty string.");
        }
        canonical = await readableFolder(input.path);
      } else {
        throw new V2OperationError(
          "input-invalid",
          "List a folder with its path or a readable source grant; neither was provided.",
        );
      }
      const limit = input.limit === undefined
        ? V2_FOLDER_LIST_LIMIT
        : Math.max(1, Math.min(V2_FOLDER_LIST_LIMIT, Math.floor(input.limit)));
      const cursor = input.cursor === undefined
        ? 0
        : Math.max(0, Math.floor(input.cursor));
      let sorted: V2DirectoryEntry[];
      try {
        sorted = await sortedListing(canonical, { withSizes: input.withSizes === true });
      } catch (error) {
        throw new V2OperationError(
          "input-invalid",
          `Folder ${JSON.stringify(input.path ?? canonical)} cannot be listed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const page = sorted.slice(cursor, cursor + limit);
      const next = cursor + page.length;
      return {
        root: canonical,
        entries: page,
        nextCursor: next < sorted.length ? next : null,
        total: sorted.length,
      };
    },
    async deleteEmptyFolder(input: { path: string }): Promise<{ removed: string }> {
      require("files:delete");
      if (typeof input.path !== "string" || !input.path.trim()) {
        throw new V2OperationError("input-invalid", "Folder path must be a non-empty string.");
      }
      // Containment recheck at delete time: the canonical folder must
      // sit strictly inside a Library root (never a root itself), and
      // the listing must still be empty when the removal runs.
      const canonical = await readableFolder(input.path);
      const canonicalRoots = await canonicalRootsOf(await ports().libraryRoots());
      if (canonicalRoots.includes(canonical)) {
        throw new V2OperationError(
          "input-invalid",
          "A Library root itself is never deleted; remove it from settings instead.",
        );
      }
      let entries: V2DirectoryEntry[];
      try {
        // Fresh, uncached, sizes off: the emptiness check must read the
        // folder as it is now, and the count never needs byte sizes.
        entries = await ports().listDirectory(canonical, { withSizes: false });
      } catch (error) {
        throw new V2OperationError(
          "input-invalid",
          `Folder ${JSON.stringify(input.path)} cannot be removed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (entries.length > 0) {
        throw new V2OperationError(
          "input-invalid",
          `Folder ${JSON.stringify(input.path)} is no longer empty; only empty folders are deleted.`,
        );
      }
      try {
        await ports().removeEmptyDirectory(canonical);
      } catch (error) {
        throw new V2OperationError(
          "handler-failed",
          `Folder ${JSON.stringify(input.path)} could not be removed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return { removed: canonical };
    },
  };
}

/** Deny-closed folder services for hosts without folder ports. */
export function denyV2FolderOperations(extensionId: string): V2FolderOperations {
  const deny = async (permission: ExtensionV2Permission): Promise<never> => {
    throw denied(permission, extensionId);
  };
  return {
    listFolder: () => deny("files:read"),
    deleteEmptyFolder: () => deny("files:delete"),
  };
}
