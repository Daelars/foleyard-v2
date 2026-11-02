import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callRoute, createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { SqliteFileRegionRepository } from "@/lib/database/region-repository";

const state = vi.hoisted(() => ({
  files: null as SqliteAudioFileRepository | null,
  regions: null as SqliteFileRegionRepository | null,
}));

vi.mock("@/lib/db", () => ({
  getFileById: (id: string) => state.files!.getFileById(id),
  listFileRegions: (fileId: string) => state.regions!.list(fileId),
  getFileRegion: (id: string) => state.regions!.get(id),
  createFileRegion: (
    fileId: string,
    input: { label?: string; startSeconds: number; endSeconds: number },
  ) => state.regions!.create(fileId, input),
  updateFileRegion: (
    id: string,
    patch: { label?: string; startSeconds?: number; endSeconds?: number },
  ) => state.regions!.update(id, patch),
  deleteFileRegion: (id: string) => state.regions!.delete(id),
}));

import { DELETE, GET, PATCH, POST } from "@/app/api/regions/route";

// Area: Dossier regions. The route enforces ids, file ownership and range
// validation; the repository remains the last line of defence.

const URL = "http://localhost/api/regions";

describe("regions route", () => {
  let sqlite: TestDatabase;

  function insertFile(id: string) {
    sqlite
      .prepare(
        "INSERT INTO files (id, path, filename, file_size, mtime_ms) VALUES (?, ?, ?, ?, ?)",
      )
      .run(id, `/library/${id}.wav`, `${id}.wav`, 1024, 1_700_000_000_000);
  }

  beforeEach(() => {
    sqlite = createTestDatabase();
    state.files = new SqliteAudioFileRepository(sqlite);
    state.regions = new SqliteFileRegionRepository(sqlite);
    insertFile("file-a");
  });

  afterEach(() => {
    sqlite.close();
  });

  it("creates, lists, updates and deletes a region", async () => {
    const created = await callRoute<{
      region: { id: string; label: string; startSeconds: number; endSeconds: number };
    }>(POST, {
      url: URL,
      body: { fileId: "file-a", label: "  Door  ", startSeconds: 1.25, endSeconds: 2.5 },
    });
    expect(created.status).toBe(200);
    expect(created.body.region).toMatchObject({
      label: "Door",
      startSeconds: 1.25,
      endSeconds: 2.5,
    });

    const listed = await callRoute<{ regions: unknown[] }>(GET, {
      method: "GET",
      url: `${URL}?fileId=file-a`,
    });
    expect(listed.status).toBe(200);
    expect(listed.body.regions).toHaveLength(1);

    const updated = await callRoute<{ region: { label: string; endSeconds: number } }>(
      PATCH,
      {
        url: URL,
        body: { id: created.body.region.id, label: "Tail", endSeconds: 3 },
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.region).toMatchObject({ label: "Tail", endSeconds: 3 });

    const deleted = await callRoute(DELETE, {
      url: URL,
      body: { id: created.body.region.id },
    });
    expect(deleted.status).toBe(200);
    expect(state.regions!.list("file-a")).toEqual([]);
  });

  it("defaults a missing label and rejects impossible ranges", async () => {
    const created = await callRoute<{ region: { label: string } }>(POST, {
      url: URL,
      body: { fileId: "file-a", startSeconds: 0, endSeconds: 1 },
    });
    expect(created.body.region.label).toBe("Region");

    const badRange = await callRoute(POST, {
      url: URL,
      body: { fileId: "file-a", startSeconds: 2, endSeconds: 1 },
    });
    expect(badRange.status).toBe(400);
    expect(JSON.stringify(badRange.body)).toMatch(/endSeconds/);

    const badType = await callRoute(POST, {
      url: URL,
      body: { fileId: "file-a", startSeconds: "0", endSeconds: 1 },
    });
    expect(badType.status).toBe(400);
    expect(JSON.stringify(badType.body)).toMatch(/startSeconds/);
  });

  it("rejects unknown files and regions", async () => {
    const missingFile = await callRoute(GET, {
      method: "GET",
      url: `${URL}?fileId=missing`,
    });
    expect(missingFile.status).toBe(404);

    const noFileId = await callRoute(GET, { method: "GET", url: URL });
    expect(noFileId.status).toBe(400);

    const createMissing = await callRoute(POST, {
      url: URL,
      body: { fileId: "missing", startSeconds: 0, endSeconds: 1 },
    });
    expect(createMissing.status).toBe(404);

    const updateMissing = await callRoute(PATCH, {
      url: URL,
      body: { id: "rgn_missing", label: "Nope" },
    });
    expect(updateMissing.status).toBe(404);

    const deleteMissing = await callRoute(DELETE, {
      url: URL,
      body: { id: "rgn_missing" },
    });
    expect(deleteMissing.status).toBe(404);
  });

  it("rejects an edit that would invert the range", async () => {
    const created = await callRoute<{ region: { id: string } }>(POST, {
      url: URL,
      body: { fileId: "file-a", startSeconds: 1, endSeconds: 2 },
    });
    const inverted = await callRoute(PATCH, {
      url: URL,
      body: { id: created.body.region.id, startSeconds: 3 },
    });
    expect(inverted.status).toBe(400);
    expect(state.regions!.get(created.body.region.id)).toMatchObject({
      startSeconds: 1,
      endSeconds: 2,
    });
  });
});
