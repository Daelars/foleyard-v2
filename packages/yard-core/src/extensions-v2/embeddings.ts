import type { V2LibraryReadPorts } from "./operations";
import { V2OperationError } from "./operations";

/**
 * Embedding vectors and similarity search for v2 handlers (#192).
 *
 * The store is model-keyed: one row per file per model, so a later
 * model (CLAP in #195) lands beside the stub vectors instead of
 * replacing them. Vectors are unit-agnostic float sequences; the app
 * adapter persists them as blobs and this module only does math.
 * Framework-free: no database handles, no v1 imports.
 */

/** Placeholder model until the CLAP job (#195) registers its own. */
export const STUB_EMBEDDING_MODEL = "audio-stub-v1";

/** Narrow repository surface behind the embedding services. */
export type V2EmbeddingPorts = {
  upsert(fileId: string, model: string, dim: number, vec: Uint8Array): void;
  get(fileId: string, model: string): { dim: number; vec: Uint8Array } | null;
  listIds(model: string): string[];
  /** One batched read of every vector for a model (#233). */
  list?(model: string): Array<{ fileId: string; dim: number; vec: Uint8Array }>;
  /**
   * Monotonic token for the model's vector/liveness snapshot. When present
   * alongside `list`, similarity search caches one contiguous matrix and a
   * live set, rebuilding only when this changes. Omit it (fixtures, tests)
   * to keep the uncached per-call path.
   */
  revision?(model: string): string;
  removeFile(fileId: string): void;
};

export type V2SimilarFile = { fileId: string; score: number };

export type V2EmbeddingOperations = {
  store(fileId: string, model: string, vec: ArrayLike<number>): { dim: number };
  get(fileId: string, model: string): { dim: number; vec: number[] } | null;
  findSimilar(
    fileId: string,
    options?: { model?: string; topN?: number },
  ): V2SimilarFile[];
};

export type V2EmbeddingFactoryArgs = {
  extensionId: string;
  effectivePermissions: readonly string[];
  embeddings?: V2EmbeddingPorts;
  /** Live index lookup so removed sounds never rank. */
  isLiveFile?(fileId: string): boolean;
  /** One batched liveness check for candidate ids (#233). */
  liveFileIds?(fileIds: string[]): string[];
};

function denied(permission: string, extensionId: string): V2OperationError {
  return new V2OperationError(
    "permission-denied",
    `Extension "${extensionId}" lacks the "${permission}" permission for this operation; grant it to use the command.`,
  );
}

/** Cosine similarity in [-1, 1]; zero when either side is silent. */
export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < length; index += 1) {
    const x = a[index]!;
    const y = b[index]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function floatBytes(vec: ArrayLike<number>): Uint8Array {
  const buffer = new ArrayBuffer(vec.length * 4);
  const view = new DataView(buffer);
  for (let index = 0; index < vec.length; index += 1) {
    view.setFloat32(index * 4, vec[index]!, true);
  }
  return new Uint8Array(buffer);
}

function bytesToFloats(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let offset = 0; offset + 4 <= bytes.byteLength; offset += 4) {
    out.push(view.getFloat32(offset, true));
  }
  return out;
}

/** Float-32 view over the blob without boxing per element (#233). */
function bytesToFloat32(bytes: Uint8Array): Float32Array {
  const length = Math.floor(bytes.byteLength / 4);
  return new Float32Array(bytes.buffer, bytes.byteOffset, length);
}

/** Cosine similarity over typed arrays; same math as `cosineSimilarity`. */
function cosineSimilarityTyped(a: Float32Array, b: Float32Array): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < length; index += 1) {
    const x = a[index]!;
    const y = b[index]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * One model's materialized vectors. Rows keep `port.list` order so ranking
 * iterates and ties exactly like the uncached path. Vectors are grouped into
 * one contiguous `Float32Array` per distinct dimension; norms stay float-64
 * so precomputation reproduces the shipped double-precision accumulation.
 */
type CachedEmbeddingMatrix = {
  revision: string;
  fileIds: string[];
  indexById: Map<string, number>;
  dims: Int32Array;
  rowOffsets: Int32Array;
  norms: Float64Array;
  matrices: Map<number, Float32Array>;
  live: Uint8Array;
};

/**
 * Cache keyed by the ports object (module-level in production hosts, so it
 * survives per-invocation operation creation) and then by model. A revision
 * change replaces the snapshot; reassigning `list`/vectors does not require
 * clearing the WeakMap entry.
 */
const embeddingMatrixCache = new WeakMap<
  V2EmbeddingPorts,
  Map<string, CachedEmbeddingMatrix>
>();

function cachedMatrixFor(port: V2EmbeddingPorts): Map<string, CachedEmbeddingMatrix> {
  let byModel = embeddingMatrixCache.get(port);
  if (!byModel) {
    byModel = new Map<string, CachedEmbeddingMatrix>();
    embeddingMatrixCache.set(port, byModel);
  }
  return byModel;
}

/**
 * Materialize one model: copy every blob into its dimension's contiguous
 * matrix, accumulate squared norms in source element order, and resolve
 * liveness once. Returns null for malformed rows so callers fall back to the
 * uncached path rather than rank different bytes.
 */
function buildCachedMatrix(
  port: V2EmbeddingPorts,
  model: string,
  revision: string,
  liveIds: (fileIds: string[]) => string[],
): CachedEmbeddingMatrix | null {
  const rows = port.list!(model);
  const count = rows.length;
  const fileIds = new Array<string>(count);
  const indexById = new Map<string, number>();
  const dims = new Int32Array(count);
  const rowOffsets = new Int32Array(count);
  const norms = new Float64Array(count);
  const counts = new Map<number, number>();

  for (let index = 0; index < count; index += 1) {
    const row = rows[index]!;
    const dim = row.dim;
    // The shipped path derives length from bytes; cache only exact shapes.
    if (!Number.isInteger(dim) || dim <= 0 || row.vec.byteLength !== dim * 4) return null;
    dims[index] = dim;
    fileIds[index] = row.fileId;
    indexById.set(row.fileId, index);
    counts.set(dim, (counts.get(dim) ?? 0) + 1);
  }

  const matrices = new Map<number, Float32Array>();
  const cursors = new Map<number, number>();
  for (const [dim, size] of counts) {
    matrices.set(dim, new Float32Array(size * dim));
    cursors.set(dim, 0);
  }

  for (let index = 0; index < count; index += 1) {
    const row = rows[index]!;
    const dim = dims[index]!;
    const matrix = matrices.get(dim)!;
    const offset = cursors.get(dim)!;
    rowOffsets[index] = offset;
    const source = bytesToFloat32(row.vec);
    let norm = 0;
    for (let element = 0; element < dim; element += 1) {
      const value = source[element]!;
      matrix[offset + element] = value;
      norm += value * value;
    }
    norms[index] = norm;
    cursors.set(dim, offset + dim);
  }

  const liveSet = new Set(liveIds(fileIds));
  const live = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) {
    live[index] = liveSet.has(fileIds[index]!) ? 1 : 0;
  }

  return { revision, fileIds, indexById, dims, rowOffsets, norms, matrices, live };
}

/**
 * Warm ranking over the cached matrix. Same skip order, cosine expression,
 * and stable sort as the shipped path; `targetVec` still comes from
 * `port.get`, so a missing target returns no results exactly as before.
 */
function rankCachedMatrix(
  cache: CachedEmbeddingMatrix,
  targetFileId: string,
  targetDim: number,
  targetVec: Float32Array,
  topN: number,
): V2SimilarFile[] {
  let targetNorm = 0;
  for (let element = 0; element < targetVec.length; element += 1) {
    const value = targetVec[element]!;
    targetNorm += value * value;
  }

  const matrix = cache.matrices.get(targetDim);
  const scored: V2SimilarFile[] = [];
  if (matrix) {
    for (let index = 0; index < cache.fileIds.length; index += 1) {
      if (cache.fileIds[index] === targetFileId || cache.live[index] !== 1) continue;
      if (cache.dims[index] !== targetDim) continue;
      const offset = cache.rowOffsets[index]!;
      let dot = 0;
      for (let element = 0; element < targetDim; element += 1) {
        dot += targetVec[element]! * matrix[offset + element]!;
      }
      const normB = cache.norms[index]!;
      scored.push({
        fileId: cache.fileIds[index]!,
        score:
          targetNorm === 0 || normB === 0
            ? 0
            : dot / (Math.sqrt(targetNorm) * Math.sqrt(normB)),
      });
    }
  }
  scored.sort((left, right) => right.score - left.score);
  return scored.slice(0, topN);
}

export function createV2EmbeddingOperations(args: V2EmbeddingFactoryArgs): V2EmbeddingOperations {
  const extensionId = args.extensionId;
  const granted = new Set(args.effectivePermissions);
  const require = (permission: "embeddings:read" | "embeddings:write"): void => {
    if (!granted.has(permission)) throw denied(permission, extensionId);
  };
  const ports = (): V2EmbeddingPorts => {
    if (!args.embeddings) {
      throw new V2OperationError(
        "input-invalid",
        `Embeddings are not supported by this host binding; extension "${extensionId}" cannot reach them here.`,
      );
    }
    return args.embeddings;
  };
  const live = (fileId: string): boolean => (args.isLiveFile ? args.isLiveFile(fileId) : true);
  const liveIds = (fileIds: string[]): string[] =>
    args.liveFileIds ? args.liveFileIds(fileIds) : fileIds.filter(live);

  return {
    store(fileId: string, model: string, vec: ArrayLike<number>): { dim: number } {
      require("embeddings:write");
      if (!live(fileId)) {
        throw new V2OperationError(
          "input-invalid",
          `Sound ${JSON.stringify(fileId)} is not in the Library index; refresh the selection and retry.`,
        );
      }
      if (vec.length === 0) {
        throw new V2OperationError("input-invalid", "Cannot store an empty embedding vector.");
      }
      ports().upsert(fileId, model, vec.length, floatBytes(vec));
      return { dim: vec.length };
    },
    get(fileId: string, model: string): { dim: number; vec: number[] } | null {
      require("embeddings:read");
      const row = ports().get(fileId, model);
      if (!row) return null;
      return { dim: row.dim, vec: bytesToFloats(row.vec) };
    },
    findSimilar(fileId: string, options?: { model?: string; topN?: number }): V2SimilarFile[] {
      require("embeddings:read");
      const model = options?.model ?? STUB_EMBEDDING_MODEL;
      const topN = Math.max(1, Math.min(50, Math.floor(options?.topN ?? 10)));
      const port = ports();
      const target = port.get(fileId, model);
      if (!target) return [];
      const targetVec = bytesToFloat32(target.vec);

      // Hosts that publish a revision get a materialized matrix per model.
      // The target still comes from `get` (missing target means no results)
      // and must be a well-formed vector for the cached norms to match.
      if (port.revision && port.list) {
        const revision = port.revision(model);
        const byModel = cachedMatrixFor(port);
        let cache = byModel.get(model);
        if (!cache || cache.revision !== revision) {
          const built = buildCachedMatrix(port, model, revision, liveIds);
          if (built) {
            byModel.set(model, built);
            cache = built;
          } else {
            cache = undefined;
          }
        }
        if (cache && targetVec.length === target.dim) {
          return rankCachedMatrix(cache, fileId, target.dim, targetVec, topN);
        }
      }

      // One batched read of every vector for the model (#233): the model-first
      // index serves `list`, and the fallback keeps fixture hosts working.
      const candidates = port.list
        ? port.list(model)
        : port.listIds(model).flatMap((candidateId) => {
            const row = port.get(candidateId, model);
            return row ? [{ fileId: candidateId, ...row }] : [];
          });

      // One batched liveness check instead of a point lookup per candidate.
      const liveSet =
        args.liveFileIds !== undefined
          ? new Set(args.liveFileIds(candidates.map((candidate) => candidate.fileId)))
          : null;
      const isLiveCandidate = (candidateId: string): boolean =>
        liveSet ? liveSet.has(candidateId) : live(candidateId);

      const scored: V2SimilarFile[] = [];
      for (const candidate of candidates) {
        if (candidate.fileId === fileId || !isLiveCandidate(candidate.fileId)) continue;
        if (candidate.dim !== target.dim) continue;
        scored.push({
          fileId: candidate.fileId,
          score: cosineSimilarityTyped(targetVec, bytesToFloat32(candidate.vec)),
        });
      }
      scored.sort((left, right) => right.score - left.score);
      return scored.slice(0, topN);
    },
  };
}

/** Deny-closed embedding services for hosts without embedding ports. */
export function denyV2EmbeddingOperations(extensionId: string): V2EmbeddingOperations {
  const deny = (): never => {
    throw denied("embeddings:read", extensionId);
  };
  return {
    store: () => deny(),
    get: () => deny(),
    findSimilar: () => deny(),
  };
}

/** Live-file check over library read ports, shared with the organization factory. */
export function liveFileViaLibrary(library: V2LibraryReadPorts): (fileId: string) => boolean {
  return (fileId) => {
    const record = library.getFileById(fileId);
    return record !== null && record.removedAt === null;
  };
}
