import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createV2FolderScanPorts } from "./maintenance";

// Area: v2 folder listing ports (#perf). Names and kinds come from the
// directory read; byte sizes are opt-in and, when asked for, stat files
// with a bounded fan-out so a flat folder cannot flood the event loop
// with one pending stat per file.

const dirs: string[] = [];

function makeFolder(files: number): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-listing-"));
  dirs.push(dir);
  for (let index = 0; index < files; index += 1) {
    fs.writeFileSync(path.join(dir, `file-${String(index).padStart(3, "0")}.wav`), "x");
  }
  fs.mkdirSync(path.join(dir, "child"));
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("v2 folder listing port", () => {
  it("returns names and kinds without sizes unless sizes are requested", async () => {
    const dir = makeFolder(3);
    const ports = createV2FolderScanPorts();

    const plain = await ports.listDirectory(dir);
    const byName = new Map(plain.map((entry) => [entry.name, entry]));
    expect(byName.get("file-000.wav")?.kind).toBe("file");
    expect(byName.get("file-000.wav")?.size).toBeNull();
    expect(byName.get("child")?.kind).toBe("directory");
    expect(byName.get("child")?.size).toBeNull();

    const sized = await ports.listDirectory(dir, { withSizes: true });
    expect(sized.find((entry) => entry.name === "file-000.wav")?.size).toBe(1);
    expect(sized.find((entry) => entry.name === "child")?.size).toBeNull();
  });

  it("bounds how many files are stat'ed at once", async () => {
    const dir = makeFolder(200);
    const original = fs.promises.stat;
    let active = 0;
    let peak = 0;
    vi.spyOn(fs.promises, "stat").mockImplementation(async (target) => {
      active += 1;
      peak = Math.max(peak, active);
      try {
        // Yield so overlapping stats would stack up if unbounded.
        await new Promise((resolve) => setImmediate(resolve));
        return await original(target);
      } finally {
        active -= 1;
      }
    });

    const entries = await createV2FolderScanPorts().listDirectory(dir, { withSizes: true });
    expect(entries.filter((entry) => entry.kind === "file")).toHaveLength(200);
    expect(entries.find((entry) => entry.name === "file-199.wav")?.size).toBe(1);
    expect(peak).toBeLessThanOrEqual(32);
    expect(peak).toBeGreaterThan(1);
  });
});
