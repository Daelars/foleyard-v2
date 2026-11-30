import { describe, expect, it } from "vitest";

import {
  cleanFileLabel,
  folderSegments,
  formatLength,
  isGenericTagName,
  labelKey,
  libraryMarker,
  rowTagPreview,
  sameDirectory,
} from "./label";

// Area: the library row's display label. Cleaning is presentation only, so
// these pin the rules that keep names readable without touching stored data.
describe("library marker", () => {
  it("is the marker every folder below the collection bucket shares", () => {
    expect(libraryMarker("SFX\\Percussion Loops (SFX)")).toBe("SFX");
    expect(libraryMarker("MUSIC\\Other (MUS)\\Mario Kart DS (MUS)")).toBe("MUS");
  });

  it("stays null for mixed markers, one-off markers and roots", () => {
    expect(libraryMarker("MUSIC\\Other (MUS)\\Mario (SFX)")).toBeNull();
    expect(libraryMarker("SFX\\Percussion Loops")).toBeNull();
    expect(libraryMarker("SFX")).toBeNull();
    expect(libraryMarker(null)).toBeNull();
  });

  it("strips repeats from a file name but only when structural", () => {
    const clean = cleanFileLabel(
      "001_Designed Kick_..._120 bpm-01 (SFX) (SFX).wav",
      "SFX\\Percussion Loops (SFX)",
    );
    expect(clean.head).toBe("Designed Kick ... 120");
    expect(clean.tail).toBe("bpm-01");

    const mixed = cleanFileLabel(
      "Kick (SFX).wav",
      "SFX\\Percussion Loops",
    );
    expect(mixed.head).toBe("Kick (SFX)");
  });
});

describe("cleanFileLabel", () => {
  it("lifts the extension, index and the final digit-bearing token", () => {
    const label = cleanFileLabel(
      "001_Designed Kick_Cinematic_Reverse Reverb_Rhythmic_Tension_Loop_120 bpm-01 (SFX).wav",
      "SFX\\Percussion Loops (SFX)",
    );
    expect(label).toEqual({
      extension: "wav",
      index: "001",
      head: "Designed Kick Cinematic Reverse Reverb Rhythmic Tension Loop 120",
      tail: "bpm-01",
      name:
        "001 Designed Kick Cinematic Reverse Reverb Rhythmic Tension Loop 120 bpm-01",
    });
    expect(labelKey(label)).toBe(label.name);
  });

  it("moves a dashed index out of the name and keeps vendor punctuation", () => {
    const label = cleanFileLabel(
      "002 - Main Menu (MUS).mp3",
      "MUSIC\\Other (MUS)\\Mario Kart DS (MUS)",
    );
    expect(label.index).toBe("002");
    expect(label.head).toBe("Main Menu");
    expect(label.tail).toBe("");
    expect(label.extension).toBe("mp3");

    const vendor = cleanFileLabel(
      "CC-DS Punch Cinematic 01 (SFX).wav",
      "SFX\\Close Combat (SFX)\\Cinematic Punch (SFX)",
    );
    expect(vendor.head).toBe("CC-DS Punch Cinematic");
    expect(vendor.tail).toBe("01");
  });

  it("pins the final digit-bearing token for truncation", () => {
    const label = cleanFileLabel(
      "PercussionSingle_AP1.876 (SFX).mp3",
      "SFX\\Percussion (SFX)",
    );
    expect(label.head).toBe("PercussionSingle");
    expect(label.tail).toBe("AP1.876");
    expect(label.name).toBe("PercussionSingle AP1.876");
  });

  it("handles names without an extension or an index", () => {
    const label = cleanFileLabel("ANIMALS - shark (SFX).mp3", "SFX\\Animals (SFX)");
    expect(label.index).toBeNull();
    expect(label.head).toBe("ANIMALS - shark");
    expect(label.tail).toBe("");

    const bare = cleanFileLabel("noise", null);
    expect(bare).toEqual({
      extension: "",
      index: null,
      head: "noise",
      tail: "",
      name: "noise",
    });
  });
});

describe("folderSegments", () => {
  it("strips the marker from every level and keeps the order", () => {
    expect(
      folderSegments("SFX\\Cinematic (SFX)\\01-Cinematic percussion - Loops (SFX)"),
    ).toEqual(["SFX", "Cinematic", "01-Cinematic percussion - Loops"]);
  });

  it("compares the same folder across separators", () => {
    expect(
      sameDirectory("SFX\\Percussion Loops (SFX)", "SFX/Percussion Loops (SFX)"),
    ).toBe(true);
    expect(sameDirectory("SFX\\Percussion", "MUSIC\\Percussion")).toBe(false);
    expect(sameDirectory(null, "SFX")).toBe(false);
  });
});

describe("rowTagPreview", () => {
  it("keeps collection tags behind a specific tag", () => {
    const tags = [{ name: "sfx" }, { name: "kick" }];
    expect(rowTagPreview(tags).shown.map((tag) => tag.name)).toEqual(["kick"]);
  });

  it("still shows a collection tag when nothing more specific exists", () => {
    const tags = [{ name: "mus" }];
    expect(rowTagPreview(tags).shown.map((tag) => tag.name)).toEqual(["mus"]);
  });

  it("caps specific tags at two and counts the rest", () => {
    const tags = [{ name: "door" }, { name: "creak" }, { name: "wood" }];
    expect(rowTagPreview(tags).shown).toHaveLength(2);
    expect(rowTagPreview(tags).hidden).toBe(1);
    expect(isGenericTagName("SFX")).toBe(true);
    expect(isGenericTagName("kick")).toBe(false);
  });
});

describe("formatLength", () => {
  it("keeps tenths under ten seconds and never rounds a minute away", () => {
    expect(formatLength(8)).toBe("8.0s");
    expect(formatLength(0.648)).toBe("0.6s");
    expect(formatLength(12.08)).toBe("0:12");
    expect(formatLength(132.1)).toBe("2:12");
    expect(formatLength(null)).toBe("–");
    expect(formatLength(0)).toBe("–");
  });
});
