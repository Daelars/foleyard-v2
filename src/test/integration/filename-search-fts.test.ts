import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { initializeDatabaseSchema } from "@/lib/database/migrations";
import { escapeLikePattern } from "@/lib/database/sql-parameters";

// Area: #251. Filename search runs through the FTS5 trigram index when it is
// available, with LIKE-identical results, and stays in sync with the files
// table across insert/update/remove.

const NAMES = [
  "Kick Drum.wav",
  "kick_soft.wav",
  "Rimshot 50%.wav",
  "snare_50_off.wav",
  "back\\slash.wav",
  "Über Crash.wav",
  "Rain Loop.wav",
  "kick.wav",
];

function likeMatches(sqlite: TestDatabase, query: string): string[] {
  return (
    sqlite
      .prepare(
        "SELECT id FROM files WHERE filename LIKE ? ESCAPE '\\' AND removed_at IS NULL ORDER BY filename, id",
      )
      .all(`%${escapeLikePattern(query)}%`) as Array<{ id: string }>
  ).map((row) => row.id);
}

function ftsMatches(sqlite: TestDatabase, query: string): string[] {
  return (
    sqlite
      .prepare(
        "SELECT f.id FROM files f WHERE f.rowid IN (SELECT rowid FROM files_fts WHERE files_fts MATCH ?) AND f.removed_at IS NULL ORDER BY f.filename, f.id",
      )
      .all(`"${query.replace(/"/g, '""')}"`) as Array<{ id: string }>
  ).map((row) => row.id);
}

function ftsPhrase(query: string): string {
  return `"${query.replace(/"/g, '""')}"`;
}

function isAsciiQuery(query: string): boolean {
  for (let index = 0; index < query.length; index += 1) {
    if (query.charCodeAt(index) > 0x7f) return false;
  }
  return true;
}

/**
 * The pre-optimization production search, expressed as raw SQL: FTS5 for 3+
 * ASCII characters and LIKE otherwise, with the same active-only filter and
 * `filename, id` ordering/paging `getFiles` uses.
 */
function baselineIds(
  sqlite: TestDatabase,
  query: string,
  options: { limit?: number; offset?: number; sortDir?: "asc" | "desc" } = {},
): string[] {
  const limit = options.limit ?? 500;
  const offset = options.offset ?? 0;
  const order =
    options.sortDir === "desc" ? "f.filename DESC, f.id ASC" : "f.filename ASC, f.id ASC";

  const rows =
    query.length >= 3 && isAsciiQuery(query)
      ? sqlite
          .prepare(
            `SELECT f.id FROM files f
             WHERE f.rowid IN (SELECT rowid FROM files_fts WHERE files_fts MATCH ?)
               AND f.removed_at IS NULL
             ORDER BY ${order} LIMIT ? OFFSET ?`,
          )
          .all(ftsPhrase(query), limit, offset)
      : sqlite
          .prepare(
            `SELECT f.id FROM files f
             WHERE f.filename LIKE ? ESCAPE '\\'
               AND f.removed_at IS NULL
             ORDER BY ${order} LIMIT ? OFFSET ?`,
          )
          .all(`%${escapeLikePattern(query)}%`, limit, offset);

  return (rows as Array<{ id: string }>).map((row) => row.id);
}

describe("filename FTS search", () => {
  let sqlite: TestDatabase;
  let files: SqliteAudioFileRepository;

  beforeEach(() => {
    sqlite = createTestDatabase();
    files = new SqliteAudioFileRepository(sqlite);
    const insert = sqlite.prepare(
      `INSERT INTO files (id, path, filename, library_root, format, file_size, mtime_ms, removed_at)
       VALUES (?, ?, ?, '/lib', 'wav', 100, 1, ?)`,
    );
    NAMES.forEach((filename, index) => {
      insert.run(`f${index}`, `/lib/${filename}`, filename, null);
    });
  });

  afterEach(() => {
    sqlite.close();
  });

  it("returns LIKE-identical results across punctuation, case and unicode", () => {
    for (const query of ["kick", "KICK", "50%", "50_off", "\\", "crash", "loop", "k"]) {
      expect(likeMatches(sqlite, query).length, `LIKE fixture for ${query}`).toBeGreaterThan(0);
      if (query.length >= 3) {
        expect(ftsMatches(sqlite, query), `FTS parity for ${query}`).toEqual(
          likeMatches(sqlite, query),
        );
      }
    }

    // Non-ASCII queries stay on the LIKE path, so parity holds by construction.
    expect(
      files.getFiles({ query: "Über", limit: 10 }).map((file) => file.filename),
    ).toEqual(["Über Crash.wav"]);
  });

  it("routes repository search and smart counts through the index path", () => {
    const search = files.getFiles({ query: "kick", limit: 100 });
    expect(search.map((file) => file.filename).sort()).toEqual([
      "Kick Drum.wav",
      "kick.wav",
      "kick_soft.wav",
    ]);
    expect(files.getFileCount({ query: "kick" })).toBe(3);

    const plan = sqlite
      .prepare(
        "EXPLAIN QUERY PLAN SELECT f.id FROM files f WHERE f.rowid IN (SELECT rowid FROM files_fts WHERE files_fts MATCH '\"kick\"') AND f.removed_at IS NULL",
      )
      .all() as Array<{ detail: string }>;
    expect(plan.map((row) => row.detail).join(" | ")).toContain("files_fts");
  });

  it("keeps the index in sync across insert, update and removal", () => {
    const id = files.getFiles({ query: "rimshot", limit: 10 })[0]!.id;
    expect(id).toBeTruthy();

    // Rename via upsert (new path, same file id is not possible; the scan
    // updates the filename on the same path).
    const existing = sqlite.prepare("SELECT path FROM files WHERE id = ?").get(id) as {
      path: string;
    };
    sqlite
      .prepare("UPDATE files SET filename = ? WHERE id = ?")
      .run("Rimshot 50 percent.wav", id);
    expect(files.getFiles({ query: "rimshot", limit: 10 }).map((file) => file.path)).toEqual([
      existing.path,
    ]);
    expect(files.getFiles({ query: "50 p", limit: 10 }).map((file) => file.path)).toEqual([
      existing.path,
    ]);

    files.batchMarkRemoved([existing.path], "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
    expect(files.getFiles({ query: "50 p", limit: 10 })).toHaveLength(0);
  });

  it("backfills an existing library on a fresh index", () => {
    const legacy = createTestDatabase();
    try {
      legacy.exec("DROP TABLE files_fts");
      legacy.exec("DROP TRIGGER IF EXISTS files_fts_ai");
      legacy.exec("DROP TRIGGER IF EXISTS files_fts_ad");
      legacy.exec("DROP TRIGGER IF EXISTS files_fts_au");
      legacy
        .prepare(
          `INSERT INTO files (id, path, filename, library_root, format, file_size, mtime_ms, removed_at)
           VALUES ('old', '/lib/Old Bell.wav', 'Old Bell.wav', '/lib', 'wav', 100, 1, NULL)`,
        )
        .run();

      initializeDatabaseSchema(legacy);

      const found = (
        legacy
          .prepare(
            "SELECT f.id FROM files f WHERE f.rowid IN (SELECT rowid FROM files_fts WHERE files_fts MATCH '\"bell\"')",
          )
          .all() as Array<{ id: string }>
      ).map((row) => row.id);
      expect(found).toEqual(["old"]);
    } finally {
      legacy.close();
    }
  });
});

// Area: type-ahead. A common-prefix query may take the ordered LIKE fast path,
// but it must return exactly the rows the FTS path would have returned.
const PREFIX_NAMES = [
  "sfx_000001_kick.wav",
  "sfx_000002_snare.wav",
  "sfx_000003_hat.wav",
  "sfx_000004_bass.wav",
  "sfx_000005_lead.wav",
  "sfx_000006_pad.wav",
  "sfx_000007_kick.wav",
  "sfx_000008_snare.wav",
  "SFX_000009_Kick.wav",
  "Sfx_000010_Hat.wav",
  "aa_sfx_sub.wav",
  "drum_loop_kick.wav",
  "vocal_take_kick.wav",
  "Kick Drum.wav",
  "kick_soft.wav",
  "beta_kick.wav",
  "tone_zzzz.wav",
  "zzzz_rare.wav",
  "Alpha.wav",
];

describe("filename prefix fast path", () => {
  let sqlite: TestDatabase;
  let files: SqliteAudioFileRepository;

  beforeEach(() => {
    sqlite = createTestDatabase();
    files = new SqliteAudioFileRepository(sqlite);
    const insert = sqlite.prepare(
      `INSERT INTO files (id, path, filename, library_root, format, file_size, mtime_ms, removed_at)
       VALUES (?, ?, ?, '/lib', 'wav', 100, 1, ?)`,
    );
    PREFIX_NAMES.forEach((filename, index) => {
      insert.run(`p${index}`, `/lib/${filename}`, filename, null);
    });
    // A removed match proves the fast path keeps the active-only filter.
    insert.run("p-removed", "/lib/sfx_000000_kick.wav", "sfx_000000_kick.wav", "2026-01-01T00:00:00.000Z");
  });

  afterEach(() => {
    sqlite.close();
  });

  it("matches the FTS/LIKE baseline for common, rare and mixed-case queries", () => {
    for (const query of ["s", "sfx", "kick", "zzzz", "SFX", "Sfx", "Kick", "drum", "ra"]) {
      const expected = baselineIds(sqlite, query, { limit: 5 });
      const actual = files.getFiles({ query, limit: 5 }).map((file) => file.id);
      expect(actual, `query ${JSON.stringify(query)}`).toEqual(expected);
    }
  });

  it("returns the FTS-ordered page when a common prefix also has earlier substring matches", () => {
    // "aa_sfx_sub.wav" is a non-prefix substring match that sorts before every
    // lowercase "sfx_..." row, and the mixed-case names sort before it. The
    // prefix probe fills the page but the LIKE rows must still be the page.
    const expected = baselineIds(sqlite, "sfx", { limit: 5 });
    const actual = files.getFiles({ query: "sfx", limit: 5 }).map((file) => file.filename);
    expect(actual).toEqual([
      "SFX_000009_Kick.wav",
      "Sfx_000010_Hat.wav",
      "aa_sfx_sub.wav",
      "sfx_000001_kick.wav",
      "sfx_000002_snare.wav",
    ]);
    expect(actual).toEqual(expected.map((id) => PREFIX_NAMES[Number(id.slice(1))]));
  });

  it("excludes removed rows on the fast path", () => {
    expect(files.getFiles({ query: "sfx", limit: 500 }).map((file) => file.id)).not.toContain(
      "p-removed",
    );
    expect(files.getFiles({ query: "000000", limit: 500 })).toHaveLength(0);
  });

  it("keeps offset and descending ordering on the existing path", () => {
    for (const query of ["sfx", "kick"]) {
      expect(files.getFiles({ query, limit: 3, offset: 2 }).map((file) => file.id)).toEqual(
        baselineIds(sqlite, query, { limit: 3, offset: 2 }),
      );
      expect(files.getFiles({ query, limit: 3, sortDir: "desc" }).map((file) => file.id)).toEqual(
        baselineIds(sqlite, query, { limit: 3, sortDir: "desc" }),
      );
    }
  });
});
