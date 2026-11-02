import * as childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  callRoute,
  createScratchLibrary,
  createTestDatabase,
  type ScratchLibrary,
  type TestDatabase,
} from "@/test/fixtures";
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";
import { SqliteFileAnalysisRepository } from "@/lib/database/analysis-repository";

vi.mock("node:child_process", { spy: true });

const state = vi.hoisted(() => ({
  files: null as import("@/lib/database/file-repository").SqliteAudioFileRepository | null,
  analysis: null as import("@/lib/database/analysis-repository").SqliteFileAnalysisRepository | null,
  root: "",
}));

vi.mock("@/lib/db", () => ({
  getFileById: (id: string) => state.files!.getFileById(id),
  getLibraryRoots: () => [state.root],
}));

vi.mock("@/lib/database/analysis-repository", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/database/analysis-repository")>();
  return {
    ...original,
    getFileAnalysisRecord: (id: string) => state.analysis!.get(id),
    upsertFileAnalysisRecord: (
      record: import("@/lib/database/analysis-repository").StoredFileAnalysis,
    ) => state.analysis!.upsert(record),
    deleteFileAnalysisRecord: (id: string) => state.analysis!.delete(id),
  };
});

import { GET, POST } from "@/app/api/analysis/route";

// Area: Dossier analysis route. A request never decodes on the request
// path: the first answer is 202 pending, the background task writes the
// cache, and the next read is a 200 cache hit. A changed file starts over.

const SAMPLE_RATE = 48_000;

function writeToneWav(
  filePath: string,
  options: { frequency?: number; amplitude?: number; seconds?: number } = {},
) {
  const frequency = options.frequency ?? 1_000;
  const amplitude = options.amplitude ?? 0.1;
  const seconds = options.seconds ?? 2;
  const channels = 2;
  const frames = Math.round(SAMPLE_RATE * seconds);
  const dataBytes = frames * channels * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * channels * 2, 28);
  buffer.writeUInt16LE(channels * 2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);
  for (let frame = 0; frame < frames; frame++) {
    const sample = Math.max(
      -32768,
      Math.min(
        32767,
        Math.round(
          amplitude * 32767 * Math.sin((2 * Math.PI * frequency * frame) / SAMPLE_RATE),
        ),
      ),
    );
    buffer.writeInt16LE(sample, 44 + frame * channels * 2);
    buffer.writeInt16LE(sample, 46 + frame * channels * 2);
  }
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

interface AnalysisBody {
  status: "ready" | "pending" | "failed";
  analysis: {
    samplePeakDb: number | null;
    truePeakDb: number | null;
    integratedLufs: number | null;
    durationSeconds: number;
  } | null;
  error?: string;
}

async function poll(fileId: string): Promise<{ status: number; body: AnalysisBody }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const response = await callRoute<AnalysisBody>(GET, {
      method: "GET",
      url: `http://localhost/api/analysis?id=${fileId}`,
    });
    if (response.status === 200 && response.body.status !== "pending") {
      return response;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Analysis for ${fileId} did not settle`);
}

describe("analysis route", () => {
  let sqlite: TestDatabase;
  let library: ScratchLibrary;
  let fileCounter = 0;

  function addFile(fileName: string, options?: Parameters<typeof writeToneWav>[1]) {
    const filePath = writeToneWav(path.join(library.root, fileName), options);
    const stat = fs.statSync(filePath);
    const id = `file-${++fileCounter}`;
    sqlite
      .prepare(
        "INSERT INTO files (id, path, filename, file_size, mtime_ms, duration) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(id, filePath, fileName, stat.size, stat.mtimeMs, 2);
    return { id, path: filePath, stat };
  }

  function spawnCount() {
    return vi.mocked(childProcess.spawn).mock.calls.length;
  }

  beforeEach(() => {
    sqlite = createTestDatabase();
    library = createScratchLibrary("foleyard-analysis-");
    state.files = new SqliteAudioFileRepository(sqlite);
    state.analysis = new SqliteFileAnalysisRepository(sqlite);
    state.root = library.root;
    vi.clearAllMocks();
  });

  afterEach(() => {
    sqlite.close();
    library.dispose();
  });

  it("rejects a missing id and an unindexed file", async () => {
    const missingId = await callRoute(GET, {
      method: "GET",
      url: "http://localhost/api/analysis",
    });
    expect(missingId.status).toBe(400);

    const unknown = await callRoute(GET, {
      method: "GET",
      url: "http://localhost/api/analysis?id=missing",
    });
    expect(unknown.status).toBe(404);
  });

  it("measures in the background, then serves the cache without decoding", async () => {
    const { id } = addFile("tone.wav");
    const first = await callRoute<AnalysisBody>(GET, {
      method: "GET",
      url: `http://localhost/api/analysis?id=${id}`,
    });
    expect(first.status).toBe(202);
    expect(first.body.status).toBe("pending");

    const settled = await poll(id);
    expect(settled.status).toBe(200);
    expect(settled.body.status).toBe("ready");
    expect(settled.body.analysis!.samplePeakDb).toBeCloseTo(-20, 0);
    expect(settled.body.analysis!.truePeakDb).toBeCloseTo(-20, 0);
    expect(settled.body.analysis!.integratedLufs).toBeCloseTo(-20, 0);
    expect(settled.body.analysis!.durationSeconds).toBeCloseTo(2, 1);
    expect(spawnCount()).toBe(1);

    const cached = await callRoute<AnalysisBody>(GET, {
      method: "GET",
      url: `http://localhost/api/analysis?id=${id}`,
    });
    expect(cached.status).toBe(200);
    expect(cached.body.status).toBe("ready");
    expect(spawnCount()).toBe(1);
  });

  it("invalidates the cache when the file changes on disk", async () => {
    const { id, path: filePath } = addFile("changed.wav");
    await poll(id);
    expect(spawnCount()).toBe(1);

    const future = new Date(Date.now() + 10_000);
    fs.utimesSync(filePath, future, future);

    const stale = await callRoute<AnalysisBody>(GET, {
      method: "GET",
      url: `http://localhost/api/analysis?id=${id}`,
    });
    expect(stale.status).toBe(202);
    const remeasured = await poll(id);
    expect(remeasured.body.status).toBe("ready");
    expect(spawnCount()).toBe(2);
  });

  it("reports a decode failure without caching it as a measurement", async () => {
    const filePath = library.writeFile("broken.wav", "not audio");
    const stat = fs.statSync(filePath);
    const id = `broken-${++fileCounter}`;
    sqlite
      .prepare(
        "INSERT INTO files (id, path, filename, file_size, mtime_ms) VALUES (?, ?, ?, ?, ?)",
      )
      .run(id, filePath, "broken.wav", stat.size, stat.mtimeMs);

    const first = await callRoute<AnalysisBody>(GET, {
      method: "GET",
      url: `http://localhost/api/analysis?id=${id}`,
    });
    expect(first.status).toBe(202);
    const settled = await poll(id);
    expect(settled.body.status).toBe("failed");
    expect(settled.body.error).toMatch(/No audio|Could not decode|Invalid data/i);
    expect(state.analysis!.get(id)).toBeNull();
  });

  it("forces a fresh measurement through POST", async () => {
    const { id } = addFile("forced.wav");
    await poll(id);
    expect(spawnCount()).toBe(1);

    const forced = await callRoute<AnalysisBody>(POST, {
      url: "http://localhost/api/analysis",
      body: { fileId: id, force: true },
    });
    expect(forced.status).toBe(202);
    const remeasured = await poll(id);
    expect(remeasured.body.status).toBe("ready");
    expect(spawnCount()).toBe(2);

    const unknown = await callRoute(POST, {
      url: "http://localhost/api/analysis",
      body: { fileId: "missing" },
    });
    expect(unknown.status).toBe(404);

    const badForce = await callRoute(POST, {
      url: "http://localhost/api/analysis",
      body: { fileId: id, force: "yes" },
    });
    expect(badForce.status).toBe(400);
  });
});
