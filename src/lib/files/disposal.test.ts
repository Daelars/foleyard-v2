import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  disposeFile,
  getDesktopTrashItem,
  installDesktopTrashItem,
} from "@/lib/files/disposal";

const scratchDirs: string[] = [];

function scratchFile(name = "take.wav"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-disposal-"));
  scratchDirs.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, "audio");
  return file;
}

afterEach(() => {
  installDesktopTrashItem(null);
  for (const dir of scratchDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("disposeFile without a trash capability", () => {
  it("unlinks the file and says so", async () => {
    const file = scratchFile();
    const outcome = await disposeFile(file, { trashItem: null });

    expect(outcome).toBe("unlinked");
    expect(fs.existsSync(file), "the fallback deletes the file outright").toBe(
      false,
    );
  });

  it("uses the injected unlink so the fallback itself is observable", async () => {
    const unlink = vi.fn(async () => {});

    await expect(
      disposeFile("C:/library/take.wav", { trashItem: null, unlink }),
    ).resolves.toBe("unlinked");
    expect(unlink).toHaveBeenCalledWith("C:/library/take.wav");
  });

  it("treats an already-missing file as disposed", async () => {
    const unlink = vi.fn(async () => {
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });

    await expect(
      disposeFile("C:/library/gone.wav", { trashItem: null, unlink }),
    ).resolves.toBe("unlinked");
  });

  it("reports a real unlink failure instead of pretending the file is gone", async () => {
    const unlink = vi.fn(async () => {
      throw Object.assign(new Error("EPERM: operation not permitted"), {
        code: "EPERM",
      });
    });

    await expect(
      disposeFile("C:/library/locked.wav", { trashItem: null, unlink }),
    ).rejects.toThrowError("EPERM");
  });
});

describe("disposeFile with a trash capability", () => {
  it("trashes the file and leaves unlinking out of it", async () => {
    const file = scratchFile();
    const trashItem = vi.fn(async () => {});
    const unlink = vi.fn(async () => {});

    await expect(disposeFile(file, { trashItem, unlink })).resolves.toBe(
      "trashed",
    );
    expect(trashItem).toHaveBeenCalledWith(file);
    expect(unlink, "a trashed file is never also unlinked").not.toHaveBeenCalled();
    expect(fs.existsSync(file), "the fake trash does not touch the disk").toBe(
      true,
    );
  });

  it("does not silently escalate a refused trash to a permanent unlink", async () => {
    const trashItem = vi.fn(async () => {
      throw new Error("Recycle Bin is unavailable");
    });
    const unlink = vi.fn(async () => {});

    await expect(
      disposeFile("C:/library/take.wav", { trashItem, unlink }),
    ).rejects.toThrowError("Recycle Bin is unavailable");
    expect(unlink).not.toHaveBeenCalled();
  });
});

describe("desktop trash capability registry", () => {
  it("is absent in web and test runtimes", () => {
    expect(getDesktopTrashItem()).toBeNull();
  });

  it("round-trips the function the desktop runtime installs", async () => {
    const trashItem = vi.fn(async () => {});
    installDesktopTrashItem(trashItem);

    expect(getDesktopTrashItem()).toBe(trashItem);
    await disposeFile("C:/library/take.wav", {
      trashItem: getDesktopTrashItem(),
    });
    expect(trashItem).toHaveBeenCalledWith("C:/library/take.wav");

    installDesktopTrashItem(null);
    expect(getDesktopTrashItem()).toBeNull();
  });
});
