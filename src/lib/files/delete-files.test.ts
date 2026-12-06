import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const batchMarkRemoved = vi.fn();
const getFilesByIds = vi.fn();
const getLibraryRoots = vi.fn();
const resolveReadablePath = vi.fn();

vi.mock("@/lib/db", () => ({
  batchMarkRemoved: (...args: unknown[]) => batchMarkRemoved(...args),
  getFilesByIds: (...args: unknown[]) => getFilesByIds(...args),
  getLibraryRoots: (...args: unknown[]) => getLibraryRoots(...args),
}));

vi.mock("@/lib/filesystem-boundary", () => ({
  resolveReadablePath: (...args: unknown[]) => resolveReadablePath(...args),
}));

import { deleteFiles } from "@/lib/files/delete-files";
import { installDesktopTrashItem } from "@/lib/files/disposal";

const scratchDirs: string[] = [];

function scratchFile(name = "take.wav"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-delete-"));
  scratchDirs.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, "audio");
  return file;
}

beforeEach(() => {
  batchMarkRemoved.mockReset();
  getFilesByIds.mockReset();
  getLibraryRoots.mockReset().mockReturnValue(["C:/library"]);
  resolveReadablePath.mockReset().mockImplementation(async (candidate: string) => candidate);
});

afterEach(() => {
  installDesktopTrashItem(null);
  for (const dir of scratchDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("deleteFiles permanent fallback (no OS trash)", () => {
  it("unlinks the file and reports it as unrecoverable", async () => {
    const file = scratchFile();
    getFilesByIds.mockReturnValue([{ id: "a1", path: file }]);

    const result = await deleteFiles(["a1"], true, { trashItem: null });

    expect(result).toEqual({
      removed: ["a1"],
      failed: [],
      trashed: [],
      unlinked: ["a1"],
    });
    expect(fs.existsSync(file), "the file is gone from disk").toBe(false);
    expect(batchMarkRemoved).toHaveBeenCalledWith(
      [file],
      expect.any(String),
      expect.any(String),
    );
  });

  it("keeps a refused delete out of the removed list and leaves the row alone", async () => {
    const file = scratchFile();
    getFilesByIds.mockReturnValue([{ id: "a1", path: file }]);
    const unlink = vi.fn(async () => {
      throw Object.assign(new Error("EPERM: operation not permitted"), {
        code: "EPERM",
      });
    });

    const result = await deleteFiles(["a1"], true, { trashItem: null, unlink });

    expect(result.removed).toEqual([]);
    expect(result.failed).toEqual([
      { id: "a1", error: "EPERM: operation not permitted" },
    ]);
    expect(fs.existsSync(file), "a failed unlink leaves the file in place").toBe(
      true,
    );
    expect(batchMarkRemoved).not.toHaveBeenCalled();
  });

  it("refuses files outside the Library roots before touching them", async () => {
    const file = scratchFile();
    getFilesByIds.mockReturnValue([{ id: "a1", path: file }]);
    resolveReadablePath.mockResolvedValue(null);
    const unlink = vi.fn(async () => {});

    const result = await deleteFiles(["a1"], true, { trashItem: null, unlink });

    expect(result.failed).toEqual([
      {
        id: "a1",
        error: "File is missing or outside the configured Library roots",
      },
    ]);
    expect(unlink).not.toHaveBeenCalled();
    expect(fs.existsSync(file)).toBe(true);
  });
});

describe("deleteFiles with an OS trash capability", () => {
  it("trashes the file and reports it as recoverable", async () => {
    const file = scratchFile();
    getFilesByIds.mockReturnValue([{ id: "a1", path: file }]);
    const trashItem = vi.fn(async () => {});
    const unlink = vi.fn(async () => {});

    const result = await deleteFiles(["a1"], true, { trashItem, unlink });

    expect(result).toEqual({
      removed: ["a1"],
      failed: [],
      trashed: ["a1"],
      unlinked: [],
    });
    expect(trashItem).toHaveBeenCalledWith(file);
    expect(unlink).not.toHaveBeenCalled();
    expect(fs.existsSync(file), "the fake trash keeps the file on disk").toBe(
      true,
    );
  });

  it("uses the capability the desktop runtime installed by default", async () => {
    const file = scratchFile();
    getFilesByIds.mockReturnValue([{ id: "a1", path: file }]);
    const trashItem = vi.fn(async () => {});
    installDesktopTrashItem(trashItem);

    const result = await deleteFiles(["a1"], true);

    expect(result.trashed).toEqual(["a1"]);
    expect(trashItem).toHaveBeenCalledWith(file);
  });

  it("fails instead of unlinking when the OS trash refuses the file", async () => {
    const file = scratchFile();
    getFilesByIds.mockReturnValue([{ id: "a1", path: file }]);
    const trashItem = vi.fn(async () => {
      throw new Error("Recycle Bin is unavailable");
    });
    const unlink = vi.fn(async () => {});

    const result = await deleteFiles(["a1"], true, { trashItem, unlink });

    expect(result.failed).toEqual([
      { id: "a1", error: "Recycle Bin is unavailable" },
    ]);
    expect(result.removed).toEqual([]);
    expect(unlink).not.toHaveBeenCalled();
    expect(fs.existsSync(file)).toBe(true);
  });
});

describe("deleteFiles without permanent", () => {
  it("only marks rows removed and never touches disk", async () => {
    const file = scratchFile();
    getFilesByIds.mockReturnValue([{ id: "a1", path: file }]);
    const trashItem = vi.fn(async () => {});
    const unlink = vi.fn(async () => {});

    const result = await deleteFiles(["a1"], false, { trashItem, unlink });

    expect(result).toEqual({
      removed: ["a1"],
      failed: [],
      trashed: [],
      unlinked: [],
    });
    expect(trashItem).not.toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
    expect(fs.existsSync(file), "a soft removal leaves disk contents intact").toBe(
      true,
    );
    expect(batchMarkRemoved).toHaveBeenCalledWith(
      [file],
      expect.any(String),
      expect.any(String),
    );
  });
});
