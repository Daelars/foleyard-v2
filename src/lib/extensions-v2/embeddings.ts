import {
  deleteEmbeddingsForFile,
  getFileEmbedding,
  listEmbeddingIds,
  listEmbeddings,
  upsertFileEmbedding,
} from "@/lib/db";
import { getLibraryRevision } from "@/lib/database/library-revision";
import type { V2EmbeddingPorts } from "@yard-core";

import { getV2Events } from "./events";

/**
 * Application embedding ports for v2 operations (#192).
 *
 * Narrow structural subset of the embedding repository contract over
 * SQLite — no new migration, no v1 extension modules. Vectors persist
 * as float-32 blobs keyed by file and model; all ranking math lives
 * in yard-core.
 *
 * Persist-before-notify: each mutation commits its repository write
 * first and emits `contributions-changed` afterwards, so subscribers
 * that re-read on receipt always observe the triggering change.
 */

export type V2EmbeddingsDeps = {
  embeddings?: {
    upsert: V2EmbeddingPorts["upsert"];
    get: V2EmbeddingPorts["get"];
    listIds: V2EmbeddingPorts["listIds"];
    list?: NonNullable<V2EmbeddingPorts["list"]>;
    removeFile: V2EmbeddingPorts["removeFile"];
  };
  notify?: () => void;
};

function defaultNotify(): void {
  getV2Events().emit("contributions-changed", "*");
}

/**
 * Embedding-table writes that do not pass through the library file writes
 * (extension stores and deletes) need their own invalidation token. It lives
 * on `globalThis` for the same reason the library revision does: Next can
 * compile separate route bundles, and a write in one bundle must invalidate a
 * similarity cache held in another.
 */
const EMBEDDING_REVISION_KEY = "__foleyardEmbeddingWriteRevision" as const;

type RevisionScope = Record<string, unknown>;

function embeddingWriteRevision(): number {
  const scope = globalThis as RevisionScope;
  const value = scope[EMBEDDING_REVISION_KEY];
  return typeof value === "number" ? value : 0;
}

function bumpEmbeddingWriteRevision(): void {
  const scope = globalThis as RevisionScope;
  scope[EMBEDDING_REVISION_KEY] = embeddingWriteRevision() + 1;
}

/** Repository-backed embedding ports; pass deps only in tests. */
export function createV2EmbeddingPorts(deps: V2EmbeddingsDeps = {}): V2EmbeddingPorts {
  const notify = deps.notify ?? defaultNotify;
  const ports = deps.embeddings;
  return {
    upsert: (fileId, model, dim, vec) => {
      if (ports) ports.upsert(fileId, model, dim, vec);
      else upsertFileEmbedding(fileId, model, dim, vec);
      bumpEmbeddingWriteRevision();
      notify();
    },
    get: (fileId, model) => {
      if (ports) return ports.get(fileId, model);
      const row = getFileEmbedding(fileId, model);
      return row ? { dim: row.dim, vec: new Uint8Array(row.vec.buffer, row.vec.byteOffset, row.vec.byteLength) } : null;
    },
    listIds: (model) => (ports ? ports.listIds(model) : listEmbeddingIds(model)),
    list: (model) => {
      if (ports?.list) {
        return ports.list(model).map((row) => ({
          ...row,
          vec: new Uint8Array(row.vec.buffer, row.vec.byteOffset, row.vec.byteLength),
        }));
      }
      return listEmbeddings(model).map((row: { fileId: string; dim: number; vec: Buffer }) => ({
        fileId: row.fileId,
        dim: row.dim,
        vec: new Uint8Array(row.vec.buffer, row.vec.byteOffset, row.vec.byteLength),
      }));
    },
    removeFile: (fileId) => {
      if (ports) ports.removeFile(fileId);
      else deleteEmbeddingsForFile(fileId);
      bumpEmbeddingWriteRevision();
      notify();
    },
    revision: () => `${embeddingWriteRevision()}:${getLibraryRevision()}`,
  };
}
