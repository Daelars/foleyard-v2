// Area: file batch writes. These statements are the scan's hot path, so the
// behaviour pinned here is the part that is easy to get wrong when making them
// cheaper: the caller-assigned id, the recorded metadata outcome, and the
// bounded move-relink pass.

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { audioFileRecord, createTestDatabase, type TestDatabase } from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";

let sqlite: TestDatabase;
let files: SqliteAudioFileRepository;

beforeEach(() => {
  sqlite = createTestDatabase();
  files = new SqliteAudioFileRepository(sqlite);
});

afterEach(() => {
  sqlite.close();
});

const NOW = "2026-11-03T10:00:00.000Z";

describe("scan batch writes", () => {
  it("stores the id the caller assigned so arrivals do not need a second read", () => {
    files.batchUpsertFiles(
      [{ ...audioFileRecord({ path: "/lib/kick.wav" }), id: "caller-id" }],
      NOW,
    );

    expect(files.getFileByPath("/lib/kick.wav")?.id).toBe("caller-id");

    // Re-upserting the same path keeps the original id even when a second
    // writer supplies a different one: path is the identity, not the id.
    files.batchUpsertFiles(
      [{ ...audioFileRecord({ path: "/lib/kick.wav" }), id: "other-id" }],
      NOW,
    );
    expect(files.getFileByPath("/lib/kick.wav")?.id).toBe("caller-id");
  });

  it("records and clears the metadata outcome with the row", () => {
    files.batchUpsertFiles(
      [
        {
          ...audioFileRecord({ path: "/lib/odd.wav" }),
          id: "odd",
          metadataOutcome: { size: 174, mtimeMs: 1_700_000_000_000, version: 2 },
        },
      ],
      NOW,
    );

    const raw = () =>
      sqlite
        .prepare(
          "SELECT duration, metadata_outcome_size AS size, metadata_outcome_mtime_ms AS mtimeMs, metadata_outcome_version AS version FROM files WHERE path = '/lib/odd.wav'",
        )
        .get() as {
        duration: number | null;
        size: number | null;
        mtimeMs: number | null;
        version: number | null;
      };

    expect(raw()).toEqual({ duration: 1.5, size: 174, mtimeMs: 1_700_000_000_000, version: 2 });

    // A later successful extraction clears the settled-failure identity.
    files.batchUpsertFiles(
      [{ ...audioFileRecord({ path: "/lib/odd.wav" }), id: "odd", metadataOutcome: null }],
      NOW,
    );
    expect(raw()).toEqual({ duration: 1.5, size: null, mtimeMs: null, version: null });
  });

  it("relinks only the removals the scan passes, while a full sweep still sees older ones", () => {
    const insert = sqlite.prepare(
      `INSERT INTO files (id, path, filename, library_root, file_size, duration, codec, sample_rate, bit_depth, channels, removed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const identity = { libraryRoot: "/lib", fileSize: 100, duration: 2, codec: "pcm", sampleRate: 48000, bitDepth: 24, channels: 2 };
    const insertFile = (id: string, path: string, removedAt: string | null) =>
      insert.run(id, path, path.split("/").pop(), identity.libraryRoot, identity.fileSize, identity.duration, identity.codec, identity.sampleRate, identity.bitDepth, identity.channels, removedAt);

    // Two moves. One removal happened in an earlier scan, one in this scan.
    insertFile("active-hit", "/lib/new/hit.wav", null);
    insertFile("old-hit", "/lib/old/hit.wav", "2026-01-01T00:00:00.000Z");
    insertFile("active-snare", "/lib/new/snare.wav", null);
    insertFile("old-snare", "/lib/old/snare.wav", NOW);

    sqlite.prepare("INSERT INTO collections (id, name) VALUES ('c', 'Session')").run();
    sqlite.prepare("INSERT INTO file_collections (file_id, collection_id) VALUES ('old-hit', 'c')").run();
    sqlite.prepare("INSERT INTO file_collections (file_id, collection_id) VALUES ('old-snare', 'c')").run();

    // This scan's removal set: only the snare move is relinked.
    expect(files.reconcileMovedFiles(["/lib/old/snare.wav"])).toBe(1);
    expect(files.getFileById("old-snare")).toBeNull();
    const collectionsOf = (fileId: string) =>
      (
        sqlite
          .prepare(
            "SELECT collection_id AS collectionId FROM file_collections WHERE file_id = ?",
          )
          .all(fileId) as Array<{ collectionId: string }>
      ).map((row) => row.collectionId);
    expect(collectionsOf("active-snare")).toEqual(["c"]);
    expect(files.getFileById("old-hit"), "a removal from an earlier scan is untouched").not.toBeNull();

    // The full sweep keeps the previous contract for direct callers.
    expect(files.reconcileMovedFiles()).toBe(1);
    expect(files.getFileById("old-hit")).toBeNull();
    expect(collectionsOf("active-hit")).toEqual(["c"]);
  });

  it("does no work when the scan removed nothing", () => {
    sqlite.prepare(
      "INSERT INTO files (id, path, filename) VALUES ('old', '/lib/gone.wav', 'gone.wav')",
    ).run();
    sqlite.prepare("UPDATE files SET removed_at = '2026-01-01' WHERE id = 'old'").run();

    expect(files.reconcileMovedFiles([])).toBe(0);
    expect(files.getFileById("old")).not.toBeNull();
  });
});
