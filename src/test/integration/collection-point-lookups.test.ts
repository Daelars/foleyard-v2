import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { audioFileRecord, createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { SqliteCollectionRepository } from "@/lib/database/collection-repository";

// Area: #252. Collection existence, fetch and name uniqueness are point
// lookups against the collections table; membership is only counted for the
// single collection being fetched, and storage enforces uniqueness.

describe("collection point lookups", () => {
  let sqlite: TestDatabase;
  let collections: SqliteCollectionRepository;
  let files: SqliteAudioFileRepository;

  beforeEach(() => {
    sqlite = createTestDatabase();
    collections = new SqliteCollectionRepository(sqlite);
    files = new SqliteAudioFileRepository(sqlite);
    files.batchUpsertFiles(
      [
        audioFileRecord({ path: "/lib/kick.wav", filename: "kick.wav" }),
        audioFileRecord({ path: "/lib/snare.wav", filename: "snare.wav" }),
        audioFileRecord({
          path: "/lib/hat.wav",
          filename: "hat.wav",
          removedAt: "2026-01-01T00:00:00.000Z",
        }),
      ],
      new Date().toISOString(),
    );
  });

  afterEach(() => {
    sqlite.close();
  });

  it("answers existence and name checks without reading membership", () => {
    const id = collections.createCollection("Impacts");
    expect(collections.collectionExists(id)).toBe(true);
    expect(collections.collectionExists("missing")).toBe(false);
    expect(collections.collectionNameExists("Impacts")).toBe(true);
    expect(collections.collectionNameExists("Impacts", id)).toBe(false);
    expect(collections.collectionNameExists("Other")).toBe(false);

    const byId = sqlite
      .prepare("EXPLAIN QUERY PLAN SELECT id FROM collections WHERE id = 'anything'")
      .all() as Array<{ detail: string }>;
    expect(byId.map((row) => row.detail).join(" | ")).toMatch(/collections/);
    expect(byId.map((row) => row.detail).join(" | ")).not.toContain("file_collections");

    const byName = sqlite
      .prepare("EXPLAIN QUERY PLAN SELECT id FROM collections WHERE name = 'Impacts'")
      .all() as Array<{ detail: string }>;
    expect(byName.map((row) => row.detail).join(" | ")).toContain("idx_collections_name");
  });

  it("fetches one collection with a bounded active-member count", () => {
    const id = collections.createCollection("Impacts");
    const kick = files.getFileByPath("/lib/kick.wav")!;
    const snare = files.getFileByPath("/lib/snare.wav")!;
    const hat = files.getFileByPath("/lib/hat.wav")!;
    collections.attachFileToCollection(kick.id, id);
    collections.attachFileToCollection(snare.id, id);
    collections.attachFileToCollection(hat.id, id);

    const fetched = collections.getCollectionById(id);
    expect(fetched).toMatchObject({ id, name: "Impacts", fileCount: 2 });
    expect(collections.getCollectionById("missing")).toBeNull();

    // Listing computes the same counts as the point fetch.
    const listed = collections.getAllCollections().find((entry) => entry.id === id);
    expect(listed?.fileCount).toBe(fetched?.fileCount);
  });

  it("groups collection membership by file for a page of rows", () => {
    const kick = files.getFileByPath("/lib/kick.wav")!;
    const snare = files.getFileByPath("/lib/snare.wav")!;
    const impacts = collections.createCollection("Impacts");
    const tails = collections.createCollection("Tails");
    collections.attachFileToCollection(kick.id, impacts);
    collections.attachFileToCollection(kick.id, tails);
    collections.attachFileToCollection(snare.id, tails);

    const byFile = collections.getCollectionsForFiles([
      kick.id,
      snare.id,
      "unfiled",
    ]);
    expect(byFile.get(kick.id)).toEqual([
      { id: impacts, name: "Impacts" },
      { id: tails, name: "Tails" },
    ]);
    expect(byFile.get(snare.id)).toEqual([{ id: tails, name: "Tails" }]);
    expect(byFile.has("unfiled")).toBe(false);
    expect(collections.getCollectionsForFiles([]).size).toBe(0);
  });

  it("batches smart counts per distinct query and matches the single-collection path", () => {
    const kickOnly = collections.createSmartCollection("Kick", JSON.stringify({ q: "kick" }));
    const kickAgain = collections.createSmartCollection("Kick again", JSON.stringify({ q: "kick" }));
    const snare = collections.createSmartCollection("Snare", JSON.stringify({ q: "snar" }));
    const short = collections.createSmartCollection("Short", JSON.stringify({ q: "ha" }));
    const nothing = collections.createSmartCollection("Nothing", JSON.stringify({ q: "zzzz" }));
    const invalid = collections.createSmartCollection("Broken", "{not json");
    const regular = collections.createCollection("Regular");

    const ids = [kickOnly, kickAgain, snare, short, nothing, invalid, regular, "missing"];
    const batch = collections.countSmartMany(ids);

    expect([...batch.keys()]).toEqual(ids);
    expect(batch.get(kickOnly)).toBe(1);
    expect(batch.get(kickAgain)).toBe(1);
    expect(batch.get(snare)).toBe(1);
    // `hat.wav` matches but is removed; the short query takes the LIKE path.
    expect(batch.get(short)).toBe(0);
    expect(batch.get(nothing)).toBe(0);
    expect(batch.get(invalid)).toBeNull();
    expect(batch.get(regular)).toBeNull();
    expect(batch.get("missing")).toBeNull();
    for (const id of ids) {
      expect(batch.get(id)).toBe(collections.getSmartCollectionCount(id));
    }
    expect(collections.countSmartMany([]).size).toBe(0);
  });

  it("rejects duplicate names at the storage layer", () => {
    collections.createCollection("Impacts");
    expect(() => collections.createCollection("Impacts")).toThrowError(
      /UNIQUE constraint failed: collections.name/i,
    );

    const id = collections.createCollection("Other");
    expect(() => collections.renameCollection(id, "Impacts")).toThrowError(
      /UNIQUE constraint failed: collections.name/i,
    );
  });
});
