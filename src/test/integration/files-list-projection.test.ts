import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callRoute, createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";

// Area: list-page payload. Browse pages carry only what a row renders; the
// Dossier-only columns stay on the single-record hydration path, and
// `removedAt` only appears when the request asks for removed files.

const state = vi.hoisted(() => ({
  files: null as SqliteAudioFileRepository | null,
}));

vi.mock("@/lib/db", () => ({
  getFiles: (...args: never[]) => state.files!.getFiles(...args),
  getFileCount: (...args: never[]) => state.files!.getFileCount(...args),
  getFilesByIds: (ids: string[]) => state.files!.getFilesByIds(ids),
  getTagsForFiles: () => new Map(),
  getAttachmentsForFiles: () => new Map(),
  getCollectionsForFiles: () => new Map(),
  getFileById: () => null,
}));

import { GET } from "@/app/api/files/route";

type ListRow = {
  id: string;
  path: string;
  removedAt?: string | null;
  createdAt?: string | null;
};

type FilePage = {
  files: ListRow[];
  total: number;
};

describe("file list payload", () => {
  let sqlite: TestDatabase;
  const liveId = "live-file";
  const removedId = "removed-file";

  beforeEach(() => {
    sqlite = createTestDatabase();
    state.files = new SqliteAudioFileRepository(sqlite);
    const insert = sqlite.prepare(
      `INSERT INTO files (id, path, filename, library_root, directory, format, duration, file_size, mtime_ms, is_favorite, removed_at, created_at)
       VALUES (?, ?, ?, '/lib', '/lib', '.wav', 1, 100, 1, 0, ?, ?)`,
    );
    insert.run(liveId, "/lib/live.wav", "live.wav", null, "2026-01-01T00:00:00.000Z");
    insert.run(
      removedId,
      "/lib/removed.wav",
      "removed.wav",
      "2026-01-02T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    );
  });

  afterEach(() => {
    sqlite.close();
    vi.restoreAllMocks();
  });

  async function getPage(query: string): Promise<FilePage> {
    const response = await callRoute<FilePage>(GET, {
      method: "GET",
      url: `http://localhost/api/files?${query}`,
    });
    expect(response.status).toBe(200);
    return response.body;
  }

  it("omits createdAt and removedAt from a default list page", async () => {
    const page = await getPage("limit=10");
    const live = page.files.find((file) => file.id === liveId)!;

    expect(live.path).toBe("/lib/live.wav");
    expect("createdAt" in live).toBe(false);
    expect("removedAt" in live).toBe(false);
    expect(page.total).toBe(1);
  });

  it("includes removedAt only when the page shows removed files", async () => {
    const page = await getPage("limit=10&showRemoved=true");
    const live = page.files.find((file) => file.id === liveId)!;
    const removed = page.files.find((file) => file.id === removedId)!;

    expect("createdAt" in removed).toBe(false);
    expect(live.removedAt).toBeNull();
    expect(removed.removedAt).toBe("2026-01-02T00:00:00.000Z");
    expect(page.total).toBe(2);
  });

  it("keeps the full record on the ids hydration path", async () => {
    const response = await callRoute<{ files: ListRow[] }>(GET, {
      method: "GET",
      url: `http://localhost/api/files?ids=${liveId}`,
    });

    expect(response.status).toBe(200);
    expect(response.body.files).toHaveLength(1);
    expect(response.body.files[0]).toMatchObject({
      id: liveId,
      path: "/lib/live.wav",
      removedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });
});
