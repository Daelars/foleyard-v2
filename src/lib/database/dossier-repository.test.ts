import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/fixtures";
import {
  SqliteFileAnalysisRepository,
  isStoredAnalysisFresh,
} from "./analysis-repository";
import {
  SqliteFileRegionRepository,
  assertRegionRange,
  normalizeRegionLabel,
} from "./region-repository";

// Area: Dossier persistence. The analysis cache is keyed by source identity
// and invalidated by a changed file or analyzer version; regions are owned
// by one file and reject impossible ranges before SQLite does.

function insertFile(sqlite: TestDatabase, id: string, path = `/library/${id}.wav`) {
  sqlite
    .prepare(
      "INSERT INTO files (id, path, filename, file_size, mtime_ms) VALUES (?, ?, ?, ?, ?)",
    )
    .run(id, path, `${id}.wav`, 1024, 1_700_000_000_000);
}

describe("file analysis cache", () => {
  let sqlite: TestDatabase;
  let repository: SqliteFileAnalysisRepository;

  beforeEach(() => {
    sqlite = createTestDatabase();
    repository = new SqliteFileAnalysisRepository(sqlite);
    insertFile(sqlite, "file-a");
  });

  afterEach(() => {
    sqlite.close();
  });

  it("stores and replaces one measurement per file", () => {
    expect(repository.get("file-a")).toBeNull();
    repository.upsert({
      fileId: "file-a",
      sourceSize: 1024,
      sourceMtimeMs: 1_700_000_000_000,
      analyzerVersion: 1,
      samplePeakDb: -20,
      truePeakDb: -19.9,
      integratedLufs: -20.1,
      durationSeconds: 5,
      analyzedAt: "2026-11-02T00:00:00.000Z",
    });
    expect(repository.get("file-a")).toMatchObject({
      samplePeakDb: -20,
      integratedLufs: -20.1,
    });

    repository.upsert({
      fileId: "file-a",
      sourceSize: 2048,
      sourceMtimeMs: 1_700_000_001_000,
      analyzerVersion: 2,
      samplePeakDb: null,
      truePeakDb: null,
      integratedLufs: null,
      durationSeconds: 6,
      analyzedAt: "2026-11-02T01:00:00.000Z",
    });
    const replaced = repository.get("file-a");
    expect(replaced).toMatchObject({
      sourceSize: 2048,
      analyzerVersion: 2,
      durationSeconds: 6,
    });
    expect(replaced!.integratedLufs).toBeNull();
  });

  it("treats changed size, mtime or analyzer version as stale", () => {
    const identity = {
      sourceSize: 1024,
      sourceMtimeMs: 1_700_000_000_000,
      analyzerVersion: 1,
    };
    repository.upsert({
      fileId: "file-a",
      ...identity,
      samplePeakDb: -20,
      truePeakDb: -19.9,
      integratedLufs: -20.1,
      durationSeconds: 5,
      analyzedAt: "2026-11-02T00:00:00.000Z",
    });
    const stored = repository.get("file-a");
    expect(isStoredAnalysisFresh(stored, identity)).toBe(true);
    expect(
      isStoredAnalysisFresh(stored, { ...identity, sourceSize: 2048 }),
    ).toBe(false);
    expect(
      isStoredAnalysisFresh(stored, { ...identity, sourceMtimeMs: 1 }),
    ).toBe(false);
    expect(
      isStoredAnalysisFresh(stored, { ...identity, analyzerVersion: 2 }),
    ).toBe(false);
    expect(isStoredAnalysisFresh(null, identity)).toBe(false);
  });

  it("cascades the cache when the file row goes away", () => {
    repository.upsert({
      fileId: "file-a",
      sourceSize: 1024,
      sourceMtimeMs: 1_700_000_000_000,
      analyzerVersion: 1,
      samplePeakDb: -20,
      truePeakDb: -20,
      integratedLufs: -20,
      durationSeconds: 5,
      analyzedAt: "2026-11-02T00:00:00.000Z",
    });
    sqlite.prepare("DELETE FROM files WHERE id = ?").run("file-a");
    expect(repository.get("file-a")).toBeNull();
  });

  it("rejects a measurement for an unindexed file", () => {
    expect(() =>
      repository.upsert({
        fileId: "missing",
        sourceSize: 1,
        sourceMtimeMs: 1,
        analyzerVersion: 1,
        samplePeakDb: 0,
        truePeakDb: 0,
        integratedLufs: 0,
        durationSeconds: 1,
        analyzedAt: "2026-11-02T00:00:00.000Z",
      }),
    ).toThrow();
  });
});

describe("file regions", () => {
  let sqlite: TestDatabase;
  let repository: SqliteFileRegionRepository;

  beforeEach(() => {
    sqlite = createTestDatabase();
    repository = new SqliteFileRegionRepository(sqlite);
    insertFile(sqlite, "file-a");
    insertFile(sqlite, "file-b");
  });

  afterEach(() => {
    sqlite.close();
  });

  it("creates, lists and deletes regions per file in start order", () => {
    const later = repository.create("file-a", {
      label: "Tail",
      startSeconds: 2,
      endSeconds: 3,
    });
    const earlier = repository.create("file-a", {
      startSeconds: 0.25,
      endSeconds: 1,
    });
    repository.create("file-b", { startSeconds: 4, endSeconds: 5 });

    expect(repository.list("file-a").map((region) => region.id)).toEqual([
      earlier.id,
      later.id,
    ]);
    expect(earlier.label).toBe("Region");
    expect(repository.list("file-b")).toHaveLength(1);
    expect(repository.delete(later.id)).toBe(true);
    expect(repository.delete(later.id)).toBe(false);
    expect(repository.list("file-a")).toHaveLength(1);
  });

  it("updates label and range together and validates the result", () => {
    const region = repository.create("file-a", {
      startSeconds: 1,
      endSeconds: 2,
    });
    const renamed = repository.update(region.id, {
      label: "  Door slam  ",
      endSeconds: 2.5,
    });
    expect(renamed).toMatchObject({
      label: "Door slam",
      startSeconds: 1,
      endSeconds: 2.5,
    });
    expect(() =>
      repository.update(region.id, { startSeconds: 3 }),
    ).toThrow(/endSeconds must be greater/);
    expect(repository.update("rgn_missing", { label: "x" })).toBeNull();
  });

  it("rejects impossible ranges and labels before writing", () => {
    expect(() =>
      repository.create("file-a", { startSeconds: -1, endSeconds: 1 }),
    ).toThrow(/startSeconds/);
    expect(() =>
      repository.create("file-a", { startSeconds: 2, endSeconds: 2 }),
    ).toThrow(/endSeconds/);
    expect(() =>
      repository.create("file-a", {
        label: "x".repeat(121),
        startSeconds: 0,
        endSeconds: 1,
      }),
    ).toThrow(/at most 120/);
    expect(() =>
      repository.create("missing", { startSeconds: 0, endSeconds: 1 }),
    ).toThrow();
  });

  it("cascades regions when the file row goes away", () => {
    repository.create("file-a", { startSeconds: 0, endSeconds: 1 });
    sqlite.prepare("DELETE FROM files WHERE id = ?").run("file-a");
    expect(repository.list("file-a")).toEqual([]);
  });

  it("exports the range and label rules for API validation", () => {
    expect(() => assertRegionRange(0, 1)).not.toThrow();
    expect(() => assertRegionRange(Number.NaN, 1)).toThrow();
    expect(normalizeRegionLabel("   ")).toBe("Region");
    expect(normalizeRegionLabel(" Hit ")).toBe("Hit");
  });
});
