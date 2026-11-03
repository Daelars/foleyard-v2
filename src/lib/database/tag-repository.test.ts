import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { audioFileRecord, createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { SqliteTagRepository } from "@/lib/database/tag-repository";

// Area: Organize tag counts (#257). Counts come from `file_tags` alone and
// subtract removed files afterwards, so these tests pin the behaviour the
// join-based aggregate used to provide.
describe("tag file counts", () => {
  let sqlite: TestDatabase;
  let tags: SqliteTagRepository;
  let files: SqliteAudioFileRepository;

  beforeEach(() => {
    sqlite = createTestDatabase();
    tags = new SqliteTagRepository(sqlite);
    files = new SqliteAudioFileRepository(sqlite);
  });

  afterEach(() => {
    sqlite.close();
  });

  function seedFile(filename: string, removedAt: string | null = null): string {
    const path = `/lib/${filename}`;
    files.batchUpsertFiles(
      [audioFileRecord({ path, filename, removedAt })],
      new Date().toISOString(),
    );
    return (sqlite.prepare("SELECT id FROM files WHERE path = ?").get(path) as { id: string })
      .id;
  }

  /** The pre-change aggregate, kept as the oracle for equivalence. */
  function legacyCounts(): Record<string, number> {
    const rows = sqlite
      .prepare(
        "SELECT ft.tag_id AS tagId, COUNT(*) AS n FROM file_tags ft JOIN files f ON f.id = ft.file_id WHERE f.removed_at IS NULL GROUP BY ft.tag_id",
      )
      .all() as Array<{ tagId: string; n: number }>;
    const counts: Record<string, number> = {};
    for (const row of rows) counts[row.tagId] = row.n;
    return counts;
  }

  it("counts active attachments per tag and skips removed files", () => {
    const active = seedFile("active.wav");
    const removed = seedFile("removed.wav", new Date().toISOString());
    const library = tags.createTag("library");
    const gone = tags.createTag("gone");
    const empty = tags.createTag("empty");

    tags.attachTagToFile(active, library);
    tags.attachTagToFile(removed, library);
    tags.attachTagToFile(removed, gone);

    const counts = tags.getTagFileCounts();
    expect(counts).toEqual({ [library]: 1 });
    // A tag whose only attachments are on removed files is absent, not zero:
    // the route defaults missing ids with `?? 0`.
    expect(counts[gone]).toBeUndefined();
    expect(counts[empty]).toBeUndefined();
  });

  it("counts one file per tag once, across many files", () => {
    const tagId = tags.createTag("drums");
    const other = tags.createTag("bass");
    const first = seedFile("kick.wav");
    const second = seedFile("snare.wav");
    const third = seedFile("sub.wav");

    tags.attachTagToFile(first, tagId);
    tags.attachTagToFile(second, tagId);
    tags.attachTagToFile(third, other);

    expect(tags.getTagFileCounts()).toEqual({ [tagId]: 2, [other]: 1 });
  });

  it("matches the join-based aggregate it replaced", () => {
    const activeA = seedFile("a.wav");
    const activeB = seedFile("b.wav");
    const removed = seedFile("c.wav", new Date().toISOString());
    const tagsById = ["alpha", "beta", "gamma", "delta"].map((name) => tags.createTag(name));

    tags.attachTagToFile(activeA, tagsById[0]!);
    tags.attachTagToFile(activeB, tagsById[0]!);
    tags.attachTagToFile(removed, tagsById[0]!);
    tags.attachTagToFile(activeA, tagsById[1]!);
    tags.attachTagToFile(removed, tagsById[2]!);
    // tagsById[3] stays empty.

    expect(tags.getTagFileCounts()).toEqual(legacyCounts());
  });
});
