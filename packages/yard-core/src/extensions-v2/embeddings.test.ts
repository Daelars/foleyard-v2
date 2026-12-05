import { describe, expect, it } from "vitest";

import {
  cosineSimilarity,
  createV2EmbeddingOperations,
  denyV2EmbeddingOperations,
  STUB_EMBEDDING_MODEL,
  type V2EmbeddingPorts,
} from "./embeddings";

// Area: auto-tag v2 (#192). Embedding store plus cosine ranking through
// the real permission checks: storing needs embeddings:write, reading
// needs embeddings:read, removed sounds never rank.

function portsDouble(): V2EmbeddingPorts & { rows: Map<string, { dim: number; vec: Uint8Array }> } {
  const rows = new Map<string, { dim: number; vec: Uint8Array }>();
  const key = (fileId: string, model: string) => `${model}:${fileId}`;
  return {
    rows,
    upsert: (fileId, model, dim, vec) => {
      rows.set(key(fileId, model), { dim, vec });
    },
    get: (fileId, model) => rows.get(key(fileId, model)) ?? null,
    listIds: (model) =>
      [...rows.keys()].filter((entry) => entry.startsWith(`${model}:`)).map((entry) => entry.slice(model.length + 1)),
    removeFile: (fileId) => {
      for (const entry of [...rows.keys()]) {
        if (entry.endsWith(`:${fileId}`)) rows.delete(entry);
      }
    },
  };
}

const FULL = ["embeddings:read", "embeddings:write", "library:read"];

type MemoryRow = { dim: number; vec: Uint8Array };

function f32(values: number[]): Uint8Array {
  const buffer = new ArrayBuffer(values.length * 4);
  const view = new DataView(buffer);
  values.forEach((value, index) => view.setFloat32(index * 4, value, true));
  return new Uint8Array(buffer);
}

function memoryPorts(
  rows: Map<string, MemoryRow>,
  options: { revision?: () => string } = {},
): {
  ports: V2EmbeddingPorts;
  calls: { list: number };
} {
  const calls = { list: 0 };
  const ports: V2EmbeddingPorts = {
    upsert: (fileId, _model, dim, vec) => {
      rows.set(fileId, { dim, vec });
    },
    get: (fileId) => rows.get(fileId) ?? null,
    listIds: () => [...rows.keys()],
    list: () => {
      calls.list += 1;
      return [...rows.entries()].map(([fileId, row]) => ({ fileId, ...row }));
    },
    removeFile: (fileId) => {
      rows.delete(fileId);
    },
    ...(options.revision ? { revision: options.revision } : {}),
  };
  return { ports, calls };
}

function liveIdsFrom(live: () => ReadonlySet<string>) {
  return (fileIds: string[]): string[] => {
    const set = live();
    return fileIds.filter((fileId) => set.has(fileId));
  };
}

const CACHED_ROWS = (): Map<string, MemoryRow> =>
  new Map<string, MemoryRow>([
    ["a", { dim: 2, vec: f32([1, 0]) }],
    ["b", { dim: 2, vec: f32([0.9, 0.1]) }],
    ["c", { dim: 2, vec: f32([0, 1]) }],
    ["d", { dim: 2, vec: f32([0.9, 0.1]) }],
    ["zero", { dim: 2, vec: f32([0, 0]) }],
    ["z", { dim: 3, vec: f32([1, 0, 0]) }],
    ["y", { dim: 3, vec: f32([0.6, 0.8, 0]) }],
    ["gone", { dim: 2, vec: f32([1, 0]) }],
  ]);

function operationsFor(
  embeddings: V2EmbeddingPorts,
  live: () => ReadonlySet<string>,
) {
  return createV2EmbeddingOperations({
    extensionId: "ext",
    effectivePermissions: ["embeddings:read", "embeddings:write"],
    embeddings,
    liveFileIds: liveIdsFrom(live),
  });
}

describe("cached matrix similarity", () => {
  it("matches the uncached ranking and scores across dimensions and ties", () => {
    const rows = CACHED_ROWS();
    const live = (): ReadonlySet<string> =>
      new Set(["a", "b", "c", "d", "zero", "z", "y"]);
    const cached = memoryPorts(rows, { revision: () => "r1" });
    const uncached = memoryPorts(rows);

    const cachedOps = operationsFor(cached.ports, live);
    const uncachedOps = operationsFor(uncached.ports, live);

    for (const target of ["a", "z"]) {
      const warm = cachedOps.findSimilar(target, { topN: 10 });
      const shipped = uncachedOps.findSimilar(target, { topN: 10 });
      // Exact array equality: ids, order (ties) and double scores.
      expect(warm).toEqual(shipped);
    }

    expect(cachedOps.findSimilar("a", { topN: 10 }).map((entry) => entry.fileId)).toEqual([
      "b",
      "d",
      "c",
      "zero",
    ]);
    expect(cachedOps.findSimilar("z", { topN: 10 }).map((entry) => entry.fileId)).toEqual(["y"]);
  });

  it("reuses one snapshot until the revision changes", () => {
    const rows = CACHED_ROWS();
    let liveCalls = 0;
    const live = (): ReadonlySet<string> => {
      liveCalls += 1;
      return new Set(["a", "b", "c", "d", "zero", "z", "y"]);
    };
    let revision = "r1";
    const cached = memoryPorts(rows, { revision: () => revision });
    const ops = operationsFor(cached.ports, live);

    ops.findSimilar("a");
    ops.findSimilar("a");
    expect(cached.calls.list).toBe(1);
    expect(liveCalls).toBe(1);

    revision = "r2";
    ops.findSimilar("a");
    expect(cached.calls.list).toBe(2);
    expect(liveCalls).toBe(2);
  });

  it("keeps the uncached per-call path when no revision is published", () => {
    const rows = CACHED_ROWS();
    const live = (): ReadonlySet<string> => new Set(["a", "b", "c", "d", "zero", "z", "y"]);
    const uncached = memoryPorts(rows);
    const ops = operationsFor(uncached.ports, live);

    ops.findSimilar("a");
    ops.findSimilar("a");
    expect(uncached.calls.list).toBe(2);
  });

  it("rebuilds after a revision change and reflects new vectors and liveness", () => {
    const rows = CACHED_ROWS();
    const liveSet = new Set(["a", "b", "c", "d", "zero", "z", "y"]);
    const live = (): ReadonlySet<string> => liveSet;
    let revision = "r1";
    const cached = memoryPorts(rows, { revision: () => revision });
    const uncached = memoryPorts(rows);
    const ops = operationsFor(cached.ports, live);
    const shippedOps = operationsFor(uncached.ports, live);

    expect(ops.findSimilar("a", { topN: 10 }).map((entry) => entry.fileId)).toEqual([
      "b",
      "d",
      "c",
      "zero",
    ]);

    // Replace b's vector so the ranking changes and ties keep list order.
    rows.set("b", { dim: 2, vec: f32([0, 1]) });
    revision = "r2";
    const afterVector = ops.findSimilar("a", { topN: 10 });
    expect(afterVector).toEqual(shippedOps.findSimilar("a", { topN: 10 }));
    expect(afterVector.map((entry) => entry.fileId)).toEqual(["d", "b", "c", "zero"]);

    // Liveness changes alone also invalidate the cached live bit set.
    liveSet.delete("c");
    revision = "r3";
    const afterLive = ops.findSimilar("a", { topN: 10 });
    expect(afterLive).toEqual(shippedOps.findSimilar("a", { topN: 10 }));
    expect(afterLive.map((entry) => entry.fileId)).not.toContain("c");
  });
});

describe("cosineSimilarity", () => {
  it("ranks identical vectors first and silence last", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });
});

describe("createV2EmbeddingOperations", () => {
  it("stores and ranks by cosine, skipping self and removed sounds", () => {
    const ports = portsDouble();
    const ops = createV2EmbeddingOperations({
      extensionId: "ext",
      effectivePermissions: FULL,
      embeddings: ports,
      isLiveFile: (fileId) => fileId !== "gone",
    });
    expect(ops.store("a", STUB_EMBEDDING_MODEL, [1, 0])).toEqual({ dim: 2 });
    ops.store("b", STUB_EMBEDDING_MODEL, [0.9, 0.1]);
    ops.store("c", STUB_EMBEDDING_MODEL, [0, 1]);
    // A vector whose sound left the index after it was stored.
    ports.upsert("gone", STUB_EMBEDDING_MODEL, 2, new Uint8Array(new Float32Array([1, 0]).buffer));
    expect(ops.get("a", STUB_EMBEDDING_MODEL)?.dim).toBe(2);
    const similar = ops.findSimilar("a", { topN: 10 });
    expect(similar.map((entry) => entry.fileId)).toEqual(["b", "c"]);
    expect(similar[0]!.score).toBeGreaterThan(similar[1]!.score);
    expect(ops.findSimilar("missing")).toEqual([]);
  });

  it("ranks from one batched read and one liveness check (#233)", () => {
    const f32 = (values: number[]) => new Uint8Array(new Float32Array(values).buffer);
    const rows = new Map<string, { dim: number; vec: Uint8Array }>([
      ["a", { dim: 2, vec: f32([1, 0]) }],
      ["b", { dim: 2, vec: f32([0.9, 0.1]) }],
      ["c", { dim: 2, vec: f32([0, 1]) }],
      ["gone", { dim: 2, vec: f32([1, 0]) }],
    ]);
    const calls = { list: 0, listIds: 0, get: 0, live: 0 };
    const ops = createV2EmbeddingOperations({
      extensionId: "ext",
      effectivePermissions: ["embeddings:read"],
      embeddings: {
        upsert: () => {},
        get: (fileId) => {
          calls.get += 1;
          return rows.get(fileId) ?? null;
        },
        listIds: () => {
          calls.listIds += 1;
          return [...rows.keys()];
        },
        list: () => {
          calls.list += 1;
          return [...rows.entries()].map(([fileId, row]) => ({ fileId, ...row }));
        },
        removeFile: () => {},
      },
      liveFileIds: (fileIds) => {
        calls.live += 1;
        return fileIds.filter((fileId) => fileId !== "gone");
      },
    });

    const similar = ops.findSimilar("a", { topN: 2 });
    expect(similar.map((entry) => entry.fileId)).toEqual(["b", "c"]);
    expect(calls).toEqual({ list: 1, listIds: 0, get: 1, live: 1 });
  });

  it("denies reads and writes outside the effective set", () => {
    const ports = portsDouble();
    const reader = createV2EmbeddingOperations({
      extensionId: "ext",
      effectivePermissions: ["embeddings:read", "library:read"],
      embeddings: ports,
    });
    expect(() => reader.store("a", STUB_EMBEDDING_MODEL, [1])).toThrowError(/"embeddings:write"/);
    const denied = denyV2EmbeddingOperations("ext");
    expect(() => denied.findSimilar("a")).toThrowError(/"embeddings:read"/);
  });
});
