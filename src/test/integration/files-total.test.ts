import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callRoute, createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";

// Area: V8 library column. The header's "N files" line is the scope's whole
// population, not the length of the page the client loaded, and it follows
// search, favorites, collection, tag and folder filters.

const state = vi.hoisted(() => ({
  files: null as SqliteAudioFileRepository | null,
}));

vi.mock("@/lib/db", () => ({
  getFiles: (...args: never[]) => state.files!.getFiles(...args),
  getFileCount: (...args: never[]) => state.files!.getFileCount(...args),
  getTagsForFiles: () => new Map(),
  getAttachmentsForFiles: () => new Map(),
  getCollectionsForFiles: () => new Map(),
  getFileById: () => null,
  getFilesByIds: () => [],
}));

import { GET } from "@/app/api/files/route";

type FilePage = {
  files: Array<{ id: string }>;
  hasMore: boolean;
  total: number;
  favoritesTotal: number;
};

describe("file list total", () => {
  let sqlite: TestDatabase;

  beforeEach(() => {
    sqlite = createTestDatabase();
    state.files = new SqliteAudioFileRepository(sqlite);

    const insert = sqlite.prepare(
      `INSERT INTO files (id, path, filename, library_root, directory, format, file_size, mtime_ms, is_favorite, removed_at)
       VALUES (?, ?, ?, '/lib', ?, 'wav', 100, 1, ?, ?)`,
    );
    insert.run("f1", "/lib/kick-01.wav", "kick-01.wav", null, 1, null);
    insert.run("f2", "/lib/drums/kick-02.wav", "kick-02.wav", "drums", 1, null);
    insert.run("f3", "/lib/drums/snare-01.wav", "snare-01.wav", "drums", 0, null);
    insert.run("f4", "/lib/hat-01.wav", "hat-01.wav", null, 0, null);
    insert.run("f5", "/lib/hat-02.wav", "hat-02.wav", null, 0, null);
    // Soft-removed rows never count toward the scope.
    insert.run("f6", "/lib/gone.wav", "gone.wav", null, 0, "2026-01-01T00:00:00.000Z");

    sqlite.prepare("INSERT INTO tags (id, name) VALUES ('t1', 'low end')").run();
    sqlite
      .prepare("INSERT INTO file_tags (file_id, tag_id, origin) VALUES ('f1', 't1', 'manual')")
      .run();

    sqlite.prepare("INSERT INTO collections (id, name) VALUES ('c1', 'Kit')").run();
    sqlite.prepare("INSERT INTO file_collections (file_id, collection_id) VALUES ('f2', 'c1')").run();
    sqlite
      .prepare("INSERT INTO file_collections (file_id, collection_id) VALUES ('f3', 'c1')")
      .run();
  });

  afterEach(() => {
    sqlite.close();
  });

  async function getPage(query: string): Promise<FilePage> {
    const response = await callRoute<FilePage>(GET, {
      method: "GET",
      url: `http://localhost/api/files?${query}`,
    });
    expect(response.status).toBe(200);
    return response.body;
  }

  it("reports the scope population instead of the page length", async () => {
    const page = await getPage("limit=2");
    expect(page.files).toHaveLength(2);
    expect(page.hasMore).toBe(true);
    expect(page.total).toBe(5);
  });

  it("follows the search text", async () => {
    const page = await getPage("q=kick");
    expect(page.total).toBe(2);
  });

  it("follows favorites", async () => {
    const page = await getPage("favorites=true");
    expect(page.total).toBe(2);
  });

  it("follows a tag filter", async () => {
    const page = await getPage("tagId=t1");
    expect(page.total).toBe(1);
  });

  it("follows a collection", async () => {
    const page = await getPage("collectionId=c1");
    expect(page.total).toBe(2);
  });

  it("follows the browsed folder", async () => {
    const page = await getPage("libraryRoot=/lib&directory=drums");
    expect(page.total).toBe(2);
  });

  it("keeps the count stable across pages", async () => {
    const first = await getPage("limit=2");
    const offsetPage = await getPage("limit=2&offset=2");
    expect(offsetPage.total).toBe(first.total);
    expect(offsetPage.files).toHaveLength(2);
  });
});
