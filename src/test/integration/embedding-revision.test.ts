import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createV2EmbeddingOperations } from "@yard-core";
import { SqliteEmbeddingRepository } from "@/lib/database/embedding-repository";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { getLibraryRevision } from "@/lib/database/library-revision";
import { createV2EmbeddingPorts } from "@/lib/extensions-v2/embeddings";
import { audioFileRecord, createTestDatabase, type TestDatabase } from "@/test/fixtures";

// Area: embedding similarity cache invalidation. Vectors are cached per
// ports object; the app revision must change on embedding writes and on
// library writes that change liveness, so findSimilar never ranks a stale
// snapshot.

function bytes(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function repositoryPorts(repository: SqliteEmbeddingRepository) {
  return {
    upsert: (fileId: string, model: string, dim: number, vec: Uint8Array) =>
      repository.upsertEmbedding(fileId, model, dim, vec),
    get: (fileId: string, model: string) => {
      const row = repository.getEmbedding(fileId, model);
      return row ? { dim: row.dim, vec: bytes(row.vec) } : null;
    },
    listIds: (model: string) => repository.listEmbeddingIds(model),
    list: (model: string) =>
      repository.listEmbeddings(model).map((row) => ({
        fileId: row.fileId,
        dim: row.dim,
        vec: bytes(row.vec),
      })),
    removeFile: (fileId: string) => repository.deleteEmbeddingsForFile(fileId),
  };
}

describe("embedding similarity revision", () => {
  const model = "revision-test";
  let sqlite: TestDatabase;
  let files: SqliteAudioFileRepository;
  let embeddings: SqliteEmbeddingRepository;
  let fileA = "";
  let fileB = "";
  let fileC = "";
  let now = "";

  beforeEach(() => {
    sqlite = createTestDatabase();
    files = new SqliteAudioFileRepository(sqlite);
    embeddings = new SqliteEmbeddingRepository(sqlite);
    now = new Date().toISOString();
    files.batchUpsertFiles(
      [
        audioFileRecord({ path: "/lib/a.wav", filename: "a.wav" }),
        audioFileRecord({ path: "/lib/b.wav", filename: "b.wav" }),
        audioFileRecord({ path: "/lib/c.wav", filename: "c.wav" }),
      ],
      now,
    );
    const rows = files.getFiles({ limit: 10 });
    fileA = rows.find((row) => row.filename === "a.wav")!.id;
    fileB = rows.find((row) => row.filename === "b.wav")!.id;
    fileC = rows.find((row) => row.filename === "c.wav")!.id;
  });

  afterEach(() => {
    sqlite.close();
  });

  function operations() {
    const ports = createV2EmbeddingPorts({
      embeddings: repositoryPorts(embeddings),
      notify: () => {},
    });
    const isLiveFile = (fileId: string): boolean => {
      const record = files.getFileById(fileId);
      return record !== null && record.removedAt === null;
    };
    const ops = createV2EmbeddingOperations({
      extensionId: "ext",
      effectivePermissions: ["embeddings:read", "embeddings:write", "library:read"],
      embeddings: ports,
      isLiveFile,
      liveFileIds: (fileIds) =>
        files
          .getFilesByIds(fileIds)
          .filter((record) => record.removedAt === null)
          .map((record) => record.id),
    });
    return { ops, ports };
  }

  it("changes the revision after upsert/remove and reflects the new ranking", () => {
    const { ops, ports } = operations();
    ops.store(fileA, model, [1, 0]);
    ops.store(fileB, model, [0.9, 0.1]);
    ops.store(fileC, model, [0, 1]);

    const beforeUpsert = ports.revision!(model);
    expect(ops.findSimilar(fileA, { model, topN: 10 }).map((entry) => entry.fileId)).toEqual([
      fileB,
      fileC,
    ]);

    // Moving c onto a's axis makes it the nearest neighbour.
    ops.store(fileC, model, [1, 0]);
    const afterUpsert = ports.revision!(model);
    expect(afterUpsert).not.toBe(beforeUpsert);
    const reranked = ops.findSimilar(fileA, { model, topN: 10 });
    expect(reranked.map((entry) => entry.fileId)).toEqual([fileC, fileB]);
    expect(reranked[0]!.score).toBe(1);
    expect(reranked[1]!.score).toBeLessThan(1);

    // Removing a vector invalidates again: its file no longer has a row.
    const beforeRemove = ports.revision!(model);
    ports.removeFile(fileC);
    expect(ports.revision!(model)).not.toBe(beforeRemove);
    expect(ops.findSimilar(fileA, { model, topN: 10 }).map((entry) => entry.fileId)).toEqual([
      fileB,
    ]);
  });

  it("invalidates the cached live set after a file write", () => {
    const { ops, ports } = operations();
    ops.store(fileA, model, [1, 0]);
    ops.store(fileB, model, [0.9, 0.1]);
    ops.store(fileC, model, [0, 1]);
    expect(ops.findSimilar(fileA, { model, topN: 10 }).map((entry) => entry.fileId)).toEqual([
      fileB,
      fileC,
    ]);

    const beforeWrite = ports.revision!(model);
    files.markFileRemoved("/lib/b.wav", now);
    const afterWrite = ports.revision!(model);
    expect(afterWrite).not.toBe(beforeWrite);

    const liveRanking = ops.findSimilar(fileA, { model, topN: 10 }).map((entry) => entry.fileId);
    expect(liveRanking).toEqual([fileC]);

    // Restoring the row through a batch scan invalidates again and brings it back.
    files.batchUpsertFiles(
      [audioFileRecord({ path: "/lib/b.wav", filename: "b.wav" })],
      now,
    );
    expect(ports.revision!(model)).not.toBe(afterWrite);
    expect(ops.findSimilar(fileA, { model, topN: 10 }).map((entry) => entry.fileId)).toEqual([
      fileB,
      fileC,
    ]);
  });
});

describe("library revision writes", () => {
  it("bumps on liveness and embedding-ownership writes", () => {
    const sqlite = createTestDatabase();
    try {
      const files = new SqliteAudioFileRepository(sqlite);
      const now = new Date().toISOString();
      const expectBump = (write: () => void): void => {
        const before = getLibraryRevision();
        write();
        expect(getLibraryRevision()).toBeGreaterThan(before);
      };

      expectBump(() =>
        files.upsertFile(audioFileRecord({ path: "/lib/d.wav", filename: "d.wav" })),
      );
      expectBump(() => files.touchFileAsSeen("/lib/d.wav", now));
      expectBump(() => files.markFileRemoved("/lib/d.wav", now));
      expectBump(() =>
        files.batchUpsertFiles(
          [audioFileRecord({ path: "/lib/e.wav", filename: "e.wav" })],
          now,
        ),
      );
      expectBump(() => files.batchMarkRemoved(["/lib/e.wav"], now, now));
      expectBump(() => files.reconcileMovedFiles());
    } finally {
      sqlite.close();
    }
  });
});
