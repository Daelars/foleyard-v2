import type { Collection } from "../domain/collection";
import type { FileTagAttachment, Tag, TagOrigin } from "../domain/tag";

import type { ExtensionV2Permission } from "./definition";
import { V2OperationError } from "./operations";

/**
 * Collection and tag operations for v2 handlers (Yard Core context, E1 #176).
 *
 * Smart Collections v2 `save-search` and future organization workflows
 * run through these services instead of repository proxies. Reads sit
 * behind `collections:read` / `tags:read`; every mutation sits behind
 * `collections:write` / `tags:write`. Membership changes additionally
 * require `library:read` and resolve the target against the Library
 * index first: attaching a removed or unknown sound fails with a
 * reason instead of writing a dangling membership row.
 *
 * Smart-collection filters are stored as text. This module checks the
 * shape (a non-empty string); the application adapter validates the
 * query against its filter service and rejects invalid queries with
 * reasons, never a silent empty Collection.
 *
 * Every method checks the invocation's effective permissions first.
 * Framework-free: no database handles, no v1 imports.
 */

export const V2_MAX_COLLECTION_NAME_LENGTH = 120;
export const V2_MAX_TAG_NAME_LENGTH = 80;

/** Narrow repository surface behind the Collection services. */
export type V2CollectionPorts = {
  list(): Collection[];
  get(id: string): Collection | null;
  /**
   * Matching-file count for one smart Collection, resolved by the app's
   * filter service. `null` when the Collection is regular, missing, or
   * has no valid query. Hosts without a count port fall back to the
   * Collection's `fileCount`.
   */
  countSmart?(id: string): number | null;
  /**
   * Matching-file counts for smart Collections, resolved in one batch by
   * the app's filter service. Missing, regular, and unmeasurable ids map
   * to `null`. Hosts with only a per-id count port fall back to one call
   * per id. Every requested id is present in the result.
   */
  countSmartMany?(ids: string[]): Map<string, number | null>;
  createSmart(name: string, filter: string): string;
  updateSmartFilter(id: string, filter: string): void;
  attachFile(fileId: string, collectionId: string): void;
  detachFile(fileId: string, collectionId: string): void;
  deleteCollection(id: string): void;
};

/** Narrow repository surface behind the tag services. */
export type V2TagPorts = {
  list(): Tag[];
  tagsForFile(fileId: string): Tag[];
  attachmentsForFiles?(fileIds: string[]): V2TagAttachment[];
  create(name: string): string;
  attach(fileId: string, tagId: string, origin?: TagOrigin, confidence?: number | null): void;
  /** Optional single-transaction batch attach (#258). */
  attachMany?(entries: ReadonlyArray<{
    fileId: string;
    tagId: string;
    origin?: TagOrigin;
    confidence?: number | null;
  }>): void;
  /** SQL-backed coverage aggregate over active files (#257). */
  coverage?(): V2CoverageAggregate;
  /** One page of coverage members plus the full match count (#257). */
  memberPage?(input: {
    tag?: string;
    origin?: "manual" | "deterministic" | "semantic_ai";
    skip: number;
    limit: number;
  }): { members: V2CoverageMember[]; matched: number };
  detach(fileId: string, tagId: string): void;
  detachByOrigin?(origin: Exclude<TagOrigin, "manual">): number;
  resolveAlias?(alias: string): string | null;
  renamePreservingAlias?(tagId: string, name: string): void;
  merge?(sourceTagId: string, targetTagId: string): { moved: number };
};

export type V2TagAttachment = FileTagAttachment & { tagName: string };

/**
 * Caller-supplied liveness for a batch attach. A handler that just resolved
 * these ids through `library.getFiles` already knows they are live; passing
 * the set skips one index lookup per attachment while the permission check
 * and the per-entry id validation still run. Ids outside the set keep the
 * normal lookup, so a partial or stale set never bypasses the check.
 */
export type V2TagAttachOptions = {
  liveFileIds?: ReadonlySet<string>;
};

/** One active file with its attachments, for coverage member pages. */
export type V2CoverageMember = {
  fileId: string;
  filename: string;
  tags: Array<{
    id: string;
    name: string;
    origin: TagOrigin;
    confidence: number | null;
  }>;
};

/** Coverage counts over active files, computed in SQL by capable hosts. */
export type V2CoverageAggregate = {
  total: number;
  tagged: number;
  tags: Record<string, number>;
  origins: Record<"manual" | "deterministic" | "semantic_ai", number>;
  allTags: string[];
};

export type V2CollectionOperations = {
  list(): Collection[];
  get(id: string): Collection | null;
  /** Matching-file count for a smart Collection, or null when not measurable. */
  countSmart(id: string): number | null;
  /**
   * Batched smart counts: one read for the whole set instead of one
   * round-trip per Collection. Missing, regular, and unmeasurable ids
   * map to `null`, exactly like `countSmart`. Every requested id is
   * present in the result. Hosts without a batch port fall back to the
   * per-id path under the same permission check.
   */
  countSmartMany(ids: string[]): Map<string, number | null>;
  createSmart(name: string, filter: string): { id: string };
  updateSmartFilter(id: string, filter: string): void;
  attachFile(fileId: string, collectionId: string): void;
  detachFile(fileId: string, collectionId: string): void;
  deleteCollection(id: string): void;
};

export type V2TagOperations = {
  list(): Tag[];
  tagsForFile(fileId: string): Tag[];
  attachmentsForFiles(fileIds: string[]): V2TagAttachment[];
  create(name: string): { id: string };
  attach(fileId: string, tagId: string, origin?: TagOrigin, confidence?: number | null): void;
  /**
   * Batch attach (#258): one transaction for many attachments when the host
   * supports it. Optional so fixture hosts keep the per-attach shape.
   * `options.liveFileIds` carries liveness the caller already resolved.
   */
  attachMany?(entries: ReadonlyArray<{
    fileId: string;
    tagId: string;
    origin?: TagOrigin;
    confidence?: number | null;
  }>, options?: V2TagAttachOptions): void;
  /** SQL-backed coverage aggregate over active files (#257). */
  coverage?(): V2CoverageAggregate;
  /** One page of coverage members plus the full match count (#257). */
  memberPage?(input: {
    tag?: string;
    origin?: "manual" | "deterministic" | "semantic_ai";
    skip: number;
    limit: number;
  }): { members: V2CoverageMember[]; matched: number };
  detach(fileId: string, tagId: string): void;
  detachByOrigin(origin: Exclude<TagOrigin, "manual">): number;
  resolveAlias(alias: string): string | null;
  renamePreservingAlias(tagId: string, name: string): void;
  merge(sourceTagId: string, targetTagId: string): { moved: number };
};

export type V2OrganizationFactoryArgs = {
  extensionId: string;
  effectivePermissions: readonly string[];
  collections?: V2CollectionPorts;
  tags?: V2TagPorts;
  /** Live index lookup for membership targets. */
  isLiveFile?(fileId: string): boolean;
  /** Called after each mutation persists, never before. */
  notify?: (scope: "collections" | "tags") => void;
};

function denied(permission: string, extensionId: string): V2OperationError {
  return new V2OperationError(
    "permission-denied",
    `Extension "${extensionId}" lacks the "${permission}" permission for this operation; grant it to use this command.`,
  );
}

function unsupported(scope: string, extensionId: string): V2OperationError {
  return new V2OperationError(
    "input-invalid",
    `${scope} are not supported by this host binding; extension "${extensionId}" cannot reach them here.`,
  );
}

function checkName(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new V2OperationError("input-invalid", `${label} must be a non-empty string.`);
  }
  const clean = value.trim();
  if (clean.length > maxLength) {
    throw new V2OperationError(
      "input-invalid",
      `${label} is ${clean.length} characters; the limit is ${maxLength}.`,
    );
  }
  return clean;
}

function checkId(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new V2OperationError("input-invalid", `${label} must be a non-empty string.`);
  }
  return value;
}

function checkFilter(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new V2OperationError(
      "input-invalid",
      "Smart Collection filter must be a non-empty query; empty filters would match nothing silently.",
    );
  }
  return value;
}

/** Collection services bound to one invocation. See the module docblock for the permission map. */
export function createV2CollectionOperations(args: V2OrganizationFactoryArgs): V2CollectionOperations {
  const effective = new Set(args.effectivePermissions);

  const require = (permission: ExtensionV2Permission): void => {
    if (!effective.has(permission)) throw denied(permission, args.extensionId);
  };

  const ports = (): V2CollectionPorts => {
    if (!args.collections) throw unsupported("Collections", args.extensionId);
    return args.collections;
  };

  const liveTarget = (fileId: string): void => {
    require("library:read");
    if (args.isLiveFile && !args.isLiveFile(checkId(fileId, "Sound ID"))) {
      throw new V2OperationError(
        "input-invalid",
        `Sound ${JSON.stringify(fileId)} is not in the Library index; refresh the selection and retry.`,
      );
    }
  };

  const countOne = (cleanId: string): number | null => {
    const collection = ports().get(cleanId);
    if (!collection?.isSmart) return null;
    if (ports().countSmart) return ports().countSmart!(cleanId);
    return collection.fileCount ?? null;
  };

  return {
    list(): Collection[] {
      require("collections:read");
      return ports().list();
    },
    get(id: string): Collection | null {
      require("collections:read");
      return ports().get(checkId(id, "Collection ID"));
    },
    countSmart(id: string): number | null {
      require("collections:read");
      return countOne(checkId(id, "Collection ID"));
    },
    countSmartMany(ids: string[]): Map<string, number | null> {
      require("collections:read");
      const cleanIds = [...new Set(ids.map((id) => checkId(id, "Collection ID")))];
      if (cleanIds.length === 0) return new Map();
      if (ports().countSmartMany) return ports().countSmartMany!(cleanIds);
      const counts = new Map<string, number | null>();
      for (const id of cleanIds) counts.set(id, countOne(id));
      return counts;
    },
    createSmart(name: string, filter: string): { id: string } {
      require("collections:write");
      const cleanName = checkName(name, "Collection name", V2_MAX_COLLECTION_NAME_LENGTH);
      const cleanFilter = checkFilter(filter);
      // Persist first; only notify after the write lands.
      const id = ports().createSmart(cleanName, cleanFilter);
      args.notify?.("collections");
      return { id };
    },
    updateSmartFilter(id: string, filter: string): void {
      require("collections:write");
      const cleanId = checkId(id, "Collection ID");
      const cleanFilter = checkFilter(filter);
      if (!ports().get(cleanId)) {
        throw new V2OperationError(
          "input-invalid",
          `Collection ${JSON.stringify(cleanId)} does not exist; refresh and retry.`,
        );
      }
      ports().updateSmartFilter(cleanId, cleanFilter);
      args.notify?.("collections");
    },
    attachFile(fileId: string, collectionId: string): void {
      require("collections:write");
      liveTarget(fileId);
      const cleanCollection = checkId(collectionId, "Collection ID");
      if (!ports().get(cleanCollection)) {
        throw new V2OperationError(
          "input-invalid",
          `Collection ${JSON.stringify(cleanCollection)} does not exist; refresh and retry.`,
        );
      }
      ports().attachFile(fileId, cleanCollection);
      args.notify?.("collections");
    },
    detachFile(fileId: string, collectionId: string): void {
      require("collections:write");
      liveTarget(fileId);
      const cleanCollection = checkId(collectionId, "Collection ID");
      if (!ports().get(cleanCollection)) {
        throw new V2OperationError(
          "input-invalid",
          `Collection ${JSON.stringify(cleanCollection)} does not exist; refresh and retry.`,
        );
      }
      ports().detachFile(fileId, cleanCollection);
      args.notify?.("collections");
    },
    deleteCollection(id: string): void {
      require("collections:write");
      const cleanId = checkId(id, "Collection ID");
      if (!ports().get(cleanId)) {
        throw new V2OperationError(
          "input-invalid",
          `Collection ${JSON.stringify(cleanId)} does not exist; refresh and retry.`,
        );
      }
      ports().deleteCollection(cleanId);
      args.notify?.("collections");
    },
  };
}

/** Tag services bound to one invocation. See the module docblock for the permission map. */
export function createV2TagOperations(args: V2OrganizationFactoryArgs): V2TagOperations {
  const effective = new Set(args.effectivePermissions);

  const require = (permission: ExtensionV2Permission): void => {
    if (!effective.has(permission)) throw denied(permission, args.extensionId);
  };

  const ports = (): V2TagPorts => {
    if (!args.tags) throw unsupported("Tags", args.extensionId);
    return args.tags;
  };

  const liveTarget = (fileId: string, knownLive?: ReadonlySet<string>): void => {
    require("library:read");
    if (knownLive?.has(fileId)) return;
    if (args.isLiveFile && !args.isLiveFile(checkId(fileId, "Sound ID"))) {
      throw new V2OperationError(
        "input-invalid",
        `Sound ${JSON.stringify(fileId)} is not in the Library index; refresh the selection and retry.`,
      );
    }
  };

  return {
    list(): Tag[] {
      require("tags:read");
      return ports().list();
    },
    tagsForFile(fileId: string): Tag[] {
      require("tags:read");
      return ports().tagsForFile(checkId(fileId, "Sound ID"));
    },
    attachmentsForFiles(fileIds: string[]): V2TagAttachment[] {
      require("tags:read");
      if (!ports().attachmentsForFiles) throw unsupported("Tag attachment reads", args.extensionId);
      return ports().attachmentsForFiles!(fileIds.map((id) => checkId(id, "Sound ID")));
    },
    create(name: string): { id: string } {
      require("tags:write");
      const cleanName = checkName(name, "Tag name", V2_MAX_TAG_NAME_LENGTH);
      // Persist first; only notify after the write lands.
      const id = ports().create(cleanName);
      args.notify?.("tags");
      return { id };
    },
    attach(
      fileId: string,
      tagId: string,
      origin?: TagOrigin,
      confidence?: number | null,
    ): void {
      require("tags:write");
      liveTarget(fileId);
      ports().attach(checkId(fileId, "Sound ID"), checkId(tagId, "Tag ID"), origin, confidence ?? null);
      args.notify?.("tags");
    },
    attachMany(entries, options): void {
      require("tags:write");
      const clean = entries.map((entry) => ({
        fileId: checkId(entry.fileId, "Sound ID"),
        tagId: checkId(entry.tagId, "Tag ID"),
        origin: entry.origin,
        confidence: entry.confidence ?? null,
      }));
      for (const entry of clean) liveTarget(entry.fileId, options?.liveFileIds);
      if (clean.length === 0) return;
      const portsValue = ports();
      if (portsValue.attachMany) {
        portsValue.attachMany(clean);
      } else {
        for (const entry of clean) {
          portsValue.attach(entry.fileId, entry.tagId, entry.origin, entry.confidence);
        }
      }
      args.notify?.("tags");
    },
    // The SQL aggregate ports only exist when the host provides them, so a
    // fixture host falls through to the handler's one-pass fallback.
    ...(args.tags?.coverage
      ? {
          coverage(): V2CoverageAggregate {
            require("tags:read");
            return args.tags!.coverage!();
          },
        }
      : {}),
    ...(args.tags?.memberPage
      ? {
          memberPage(input: {
            tag?: string;
            origin?: "manual" | "deterministic" | "semantic_ai";
            skip: number;
            limit: number;
          }): { members: V2CoverageMember[]; matched: number } {
            require("tags:read");
            return args.tags!.memberPage!({
              ...(input.tag !== undefined
                ? { tag: checkName(input.tag, "Tag name", V2_MAX_TAG_NAME_LENGTH) }
                : {}),
              ...(input.origin !== undefined ? { origin: input.origin } : {}),
              skip: Math.max(0, Math.floor(input.skip)),
              limit: Math.max(1, Math.min(100, Math.floor(input.limit))),
            });
          },
        }
      : {}),
    detach(fileId: string, tagId: string): void {
      require("tags:write");
      liveTarget(fileId);
      ports().detach(checkId(fileId, "Sound ID"), checkId(tagId, "Tag ID"));
      args.notify?.("tags");
    },
    detachByOrigin(origin: Exclude<TagOrigin, "manual">): number {
      require("tags:write");
      if (origin !== "deterministic" && origin !== "semantic_ai") {
        throw new V2OperationError("input-invalid", "Only deterministic or semantic AI attachments can be removed here.");
      }
      if (!ports().detachByOrigin) throw unsupported("Origin rollback", args.extensionId);
      const removed = ports().detachByOrigin!(origin);
      args.notify?.("tags");
      return removed;
    },
    resolveAlias(alias: string): string | null {
      require("tags:read");
      if (!ports().resolveAlias) throw unsupported("Tag aliases", args.extensionId);
      return ports().resolveAlias!(checkName(alias, "Tag alias", V2_MAX_TAG_NAME_LENGTH));
    },
    renamePreservingAlias(tagId: string, name: string): void {
      require("tags:write");
      if (!ports().renamePreservingAlias) throw unsupported("Tag rename", args.extensionId);
      ports().renamePreservingAlias!(checkId(tagId, "Tag ID"), checkName(name, "Tag name", V2_MAX_TAG_NAME_LENGTH));
      args.notify?.("tags");
    },
    merge(sourceTagId: string, targetTagId: string): { moved: number } {
      require("tags:write");
      if (!ports().merge) throw unsupported("Tag merge", args.extensionId);
      const result = ports().merge!(checkId(sourceTagId, "Source tag ID"), checkId(targetTagId, "Target tag ID"));
      args.notify?.("tags");
      return result;
    },
  };
}

/** Deny-closed organization services for hosts without organization ports. */
export function denyV2OrganizationOperations(extensionId: string): {
  collections: V2CollectionOperations;
  tags: V2TagOperations;
} {
  // Closed hosts still report the permission the operation actually
  // requires, so approval and diagnostics key on the declared vocabulary.
  const deny = (permission: ExtensionV2Permission): never => {
    throw denied(permission, extensionId);
  };
  const collections: V2CollectionOperations = {
    list: () => deny("collections:read"),
    get: () => deny("collections:read"),
    countSmart: () => deny("collections:read"),
    countSmartMany: () => deny("collections:read"),
    createSmart: () => deny("collections:write"),
    updateSmartFilter: () => deny("collections:write"),
    attachFile: () => deny("collections:write"),
    detachFile: () => deny("collections:write"),
    deleteCollection: () => deny("collections:write"),
  };
  const tags: V2TagOperations = {
    list: () => deny("tags:read"),
    tagsForFile: () => deny("tags:read"),
    attachmentsForFiles: () => deny("tags:read"),
    create: () => deny("tags:write"),
    attach: () => deny("tags:write"),
    attachMany: () => deny("tags:write"),
    detach: () => deny("tags:write"),
    detachByOrigin: () => deny("tags:write"),
    resolveAlias: () => deny("tags:write"),
    renamePreservingAlias: () => deny("tags:write"),
    merge: () => deny("tags:write"),
  };
  return { collections, tags };
}
