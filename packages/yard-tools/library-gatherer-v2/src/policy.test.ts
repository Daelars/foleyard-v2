import { describe, expect, it } from "vitest";

import {
  audioExtensionSet,
  baseName,
  clippedText,
  extensionOf,
  formatBytes,
  isAudioFile,
  parentPath,
  plannedOutputName,
  reserveUniqueName,
  sourceRowId,
  splitName,
} from "./policy";

// Area: extension v2 G5 (#180). Pure gather policy: audio matching,
// flat output-name planning, and case-insensitive dedupe.

describe("audio matching", () => {
  const allowed = audioExtensionSet();
  it("matches known audio extensions case-insensitively and rejects non-audio", () => {
    const cases: Array<[string, boolean]> = [
      ["Kick.WAV", true],
      ["loop.flac", true],
      ["notes.txt", false],
      ["README", false],
    ];
    for (const [name, expected] of cases) {
      expect(isAudioFile(name, allowed)).toBe(expected);
    }
  });
  it("honors a custom extension list", () => {
    const custom = audioExtensionSet([".xyz"]);
    expect(isAudioFile("weird.xyz", custom)).toBe(true);
    expect(isAudioFile("kick.wav", custom)).toBe(false);
  });
});

describe("extensionOf / splitName / baseName", () => {
  it("splits names and paths", () => {
    expect(extensionOf("a.WAV")).toBe("wav");
    expect(splitName("a.wav")).toEqual(["a", ".wav"]);
    expect(splitName("noext")).toEqual(["noext", ""]);
    expect(baseName("/media/Pack A/kick.wav")).toBe("kick.wav");
    expect(baseName("C:\\Drops\\Pack\\")).toBe("Pack");
  });
});

describe("plannedOutputName", () => {
  it("prefixes the source folder name only when preserving", () => {
    expect(plannedOutputName("kick.wav", "Pack A", true)).toBe("Pack A - kick.wav");
    expect(plannedOutputName("kick.wav", "Pack A", false)).toBe("kick.wav");
  });
});

describe("reserveUniqueName", () => {
  it("dedupes case-insensitive collisions with numbered suffixes", () => {
    const used = new Set<string>();
    expect(reserveUniqueName(used, "kick.wav")).toBe("kick.wav");
    expect(reserveUniqueName(used, "KICK.wav")).toBe("KICK 2.wav");
    expect(reserveUniqueName(used, "kick.wav")).toBe("kick 3.wav");
  });
});

describe("shelf display helpers", () => {
  it("finds the parent folder of forward- and back-slash paths", () => {
    expect(parentPath("/lib/kick.wav")).toBe("/lib");
    expect(parentPath("D:\\Packs\\kick.wav")).toBe("D:\\Packs");
    expect(parentPath("kick.wav")).toBe("");
  });

  it("clips long text to the shelf bound while keeping the tail", () => {
    expect(clippedText("/media/inbox", 20)).toBe("/media/inbox");
    const clipped = clippedText(`/${"deep/".repeat(50)}pack`, 20);
    expect(clipped).toHaveLength(20);
    expect(clipped.startsWith("…")).toBe(true);
    expect(clipped.endsWith("pack")).toBe(true);
  });

  it("formats byte sizes for the shelf detail line", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(128)).toBe("128 B");
    expect(formatBytes(2_048)).toBe("2 KB");
    expect(formatBytes(1_572_864)).toBe("1.5 MB");
  });

  it("gives one stable short row id per folder path", () => {
    const id = sourceRowId("/media/inbox");
    expect(id).toMatch(/^source-[a-z0-9]+$/);
    expect(sourceRowId("/media/inbox")).toBe(id);
    expect(sourceRowId("/media/pack-b")).not.toBe(id);
  });
});
