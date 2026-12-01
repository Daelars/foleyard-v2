// PROTOTYPE ONLY — fixture library for `/p/foleyard/v3-redesign`.
//
// Shapes mirror the domain (Audio file record, tag origin + confidence,
// collection membership, job history) but every value is invented. There is
// deliberately no `@yard-core` import: the workspace package is empty in this
// checkout and this route stays self-contained. All times are seconds
// relative to mount (negative = in the past) so server and client render the
// same labels.

export type TagOrigin = "manual" | "deterministic" | "semantic_ai";

/** Why a row is in Needs you. Clearing reasons is the work. */
export type Reason = "new" | "untagged" | "suggested" | "duplicate" | "failed";

/** How a decision unit left Needs you. */
export type Outcome =
  | "shelved"
  | "favorited"
  | "tagged"
  | "filed"
  | "kept"
  | "dismissed";

export type AssetTag = {
  name: string;
  origin: TagOrigin;
  confidence?: number;
};

export type Neighbor = {
  assetId: string;
  score: number;
  note: string;
};

export type Asset = {
  id: string;
  filename: string;
  /** A cleaned name for display; the raw filename stays for search and drag. */
  displayName?: string;
  folder: string;
  /** The last folder segment, cleaned for the row's meta line. */
  folderLabel?: string;
  rootId: RootId;
  format: "WAV" | "FLAC" | "MP3" | "AIFF" | "OGG";
  durationSec: number;
  sampleRate: string;
  bitDepth: string;
  channels: string;
  size: string;
  addedLabel: string;
  favorite: boolean;
  onShelf: boolean;
  collections: string[];
  tags: AssetTag[];
  suggestions: string[];
  duplicateOf?: string;
  peaks: number[];
  neighbors: Neighbor[];
  tagEvents: string[];
};

export type RootId = "ingest" | "library" | "archive";

export const ROOTS: ReadonlyArray<{
  id: RootId;
  name: string;
  path: string;
}> = [
  { id: "ingest", name: "Ingest", path: "D:/Sound Library/Ingest" },
  { id: "library", name: "Library", path: "D:/Sound Library/Library" },
  { id: "archive", name: "Archive", path: "D:/Archive/SFX" },
];

export const COLLECTIONS: ReadonlyArray<{ id: string; name: string }> = [
  { id: "trailer-hits", name: "Trailer Hits" },
  { id: "night-beds", name: "Night Beds" },
  { id: "foley-finals", name: "Foley Finals" },
];

/** Deterministic peak shaper, so every reload draws the same waveform. */
function peaks(seed: number, count = 96): number[] {
  let state = seed * 2654435761 + 1013904223;
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    state = (state * 16807) % 2147483647;
    const noise = (state % 1000) / 1000;
    const swell = 0.4 + 0.6 * Math.abs(Math.sin(i / 6.5 + seed));
    const transient = i % 17 === 0 ? 0.32 : 0;
    out.push(Math.min(1, 0.06 + noise * 0.62 * swell + transient));
  }
  return out;
}

type AssetSeed = {
  id: string;
  filename: string;
  folder: string;
  rootId: RootId;
  format: Asset["format"];
  durationSec: number;
  sampleRate: string;
  bitDepth: string;
  channels: string;
  size: string;
  addedLabel: string;
  favorite?: boolean;
  onShelf?: boolean;
  collections?: string[];
  tags?: AssetTag[];
  suggestions?: string[];
  duplicateOf?: string;
  tagEvents?: string[];
  seed: number;
};

function makeAsset(seed: AssetSeed): Asset {
  return {
    id: seed.id,
    filename: seed.filename,
    folder: seed.folder,
    rootId: seed.rootId,
    format: seed.format,
    durationSec: seed.durationSec,
    sampleRate: seed.sampleRate,
    bitDepth: seed.bitDepth,
    channels: seed.channels,
    size: seed.size,
    addedLabel: seed.addedLabel,
    favorite: seed.favorite ?? false,
    onShelf: seed.onShelf ?? false,
    collections: seed.collections ?? [],
    tags: seed.tags ?? [],
    suggestions: seed.suggestions ?? [],
    duplicateOf: seed.duplicateOf,
    peaks: peaks(seed.seed),
    neighbors: [],
    tagEvents: seed.tagEvents ?? [],
  };
}

export const ASSETS: Asset[] = [
  // --- Needs you: new arrivals, untagged, suggestions, duplicates ----------
  makeAsset({
    id: "a-gravel-03",
    filename: "gravel_footsteps_group_03.wav",
    folder: "Ingest/field-may",
    rootId: "ingest",
    format: "WAV",
    durationSec: 6,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "1.1 MB",
    addedLabel: "scan #43 · 6m ago",
    collections: ["Foley Finals"],
    suggestions: ["gravel", "footsteps"],
    tagEvents: [
      "scan #43 — indexed, 2 uncovered words queued",
      'rules — "gravel" and "footsteps" have no tag yet',
    ],
    seed: 11,
  }),
  makeAsset({
    id: "a-gate-02",
    filename: "metal_gate_slam_close_02.wav",
    folder: "Ingest/props",
    rootId: "ingest",
    format: "WAV",
    durationSec: 3,
    sampleRate: "96 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "2.2 MB",
    addedLabel: "scan #43 · 14m ago",
    collections: ["Trailer Hits"],
    tags: [{ name: "impact", origin: "deterministic" }],
    suggestions: ["metal", "gate"],
    duplicateOf: "a-gate-01",
    tagEvents: [
      "scan #43 — indexed",
      'rules — token "slam" → impact (deterministic)',
      "duplicate — matches metal_gate_slam_close_01.wav by name + duration",
    ],
    seed: 29,
  }),
  makeAsset({
    id: "a-cloth-04",
    filename: "cloth_jacket_rustle_take4.wav",
    folder: "Ingest/foley-cloth",
    rootId: "ingest",
    format: "WAV",
    durationSec: 2,
    sampleRate: "48 kHz",
    bitDepth: "16-bit",
    channels: "Mono",
    size: "0.4 MB",
    addedLabel: "scan #43 · 28m ago",
    collections: ["Foley Finals"],
    suggestions: ["cloth", "jacket"],
    tagEvents: ["scan #43 — indexed, no rule token fired"],
    seed: 37,
  }),
  makeAsset({
    id: "a-rain-01",
    filename: "rain_gutter_drip_night_01.flac",
    folder: "Ingest/ambience-night",
    rootId: "ingest",
    format: "FLAC",
    durationSec: 47,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "6.8 MB",
    addedLabel: "scan #42 · 52m ago",
    favorite: true,
    collections: ["Night Beds"],
    tags: [
      { name: "weather", origin: "deterministic" },
      { name: "drip", origin: "semantic_ai", confidence: 0.71 },
    ],
    suggestions: ["gutter", "night"],
    tagEvents: [
      "scan #42 — indexed",
      'rules — token "rain" → weather (deterministic)',
      'clap — "drip" 0.71 (semantic_ai)',
      'rules — "gutter", "night" queued as suggestions',
    ],
    seed: 47,
  }),
  makeAsset({
    id: "a-whoosh-07",
    filename: "whoosh_crowd_swell_07.mp3",
    folder: "Ingest/field-may",
    rootId: "ingest",
    format: "MP3",
    durationSec: 9,
    sampleRate: "44.1 kHz",
    bitDepth: "—",
    channels: "Stereo",
    size: "1.4 MB",
    addedLabel: "scan #42 · 1h ago",
    suggestions: ["whoosh", "crowd"],
    tagEvents: ["scan #42 — indexed, lossy source left untagged"],
    seed: 53,
  }),
  makeAsset({
    id: "a-door-01",
    filename: "door_oak_creak_long_01.wav",
    folder: "Library/doors",
    rootId: "library",
    format: "WAV",
    durationSec: 5,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "0.9 MB",
    addedLabel: "scan #41 · 2h ago",
    collections: ["Foley Finals"],
    tags: [
      { name: "door", origin: "deterministic" },
      { name: "creak", origin: "manual" },
    ],
    duplicateOf: "a-door-02",
    tagEvents: [
      "scan #41 — indexed",
      'rules — token "door" → door (deterministic)',
      "you — attached creak (manual)",
      "duplicate — matches door_oak_creak_short_02.wav at 0.94",
    ],
    seed: 61,
  }),
  makeAsset({
    id: "a-thunder-02",
    filename: "thunder_roll_distant_02.ogg",
    folder: "Ingest/ambience-night",
    rootId: "ingest",
    format: "OGG",
    durationSec: 12,
    sampleRate: "48 kHz",
    bitDepth: "—",
    channels: "Stereo",
    size: "2.0 MB",
    addedLabel: "scan #42 · 3h ago",
    collections: ["Night Beds"],
    tags: [{ name: "thunder", origin: "semantic_ai", confidence: 0.74 }],
    suggestions: ["distant", "roll"],
    tagEvents: [
      "scan #42 — indexed",
      'clap — "thunder" 0.74 (semantic_ai)',
      'rules — "distant", "roll" queued as suggestions',
    ],
    seed: 67,
  }),
  makeAsset({
    id: "a-keys-05",
    filename: "keys_jangle_pocket_05.wav",
    folder: "Ingest/props",
    rootId: "ingest",
    format: "WAV",
    durationSec: 4,
    sampleRate: "48 kHz",
    bitDepth: "16-bit",
    channels: "Mono",
    size: "0.6 MB",
    addedLabel: "scan #42 · 5h ago",
    collections: ["Foley Finals"],
    suggestions: ["keys", "jangle"],
    tagEvents: ["scan #42 — indexed, 2 uncovered words queued"],
    seed: 71,
  }),
  makeAsset({
    id: "a-ceramic-01",
    filename: "ceramic_bowl_rim_ring.wav",
    folder: "Library/foley-ceramics",
    rootId: "library",
    format: "WAV",
    durationSec: 7,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "1.3 MB",
    addedLabel: "scan #41 · yesterday",
    collections: ["Trailer Hits"],
    tags: [
      { name: "ceramic", origin: "deterministic" },
      { name: "ring", origin: "deterministic" },
    ],
    tagEvents: [
      "scan #41 — indexed",
      'rules — token "ceramic" → ceramic, "ring" → ring',
    ],
    seed: 79,
  }),

  // --- Later: snoozed in a previous session --------------------------------
  makeAsset({
    id: "a-wind-03",
    filename: "wind_bare_branches_loop.flac",
    folder: "Ingest/ambience-out",
    rootId: "ingest",
    format: "FLAC",
    durationSec: 61,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "8.4 MB",
    addedLabel: "scan #42 · yesterday",
    favorite: true,
    collections: ["Night Beds"],
    tags: [
      { name: "weather", origin: "deterministic" },
      { name: "loop", origin: "manual" },
    ],
    tagEvents: [
      "scan #42 — indexed",
      'rules — token "wind" → weather (deterministic)',
      "you — attached loop (manual)",
      "you — snoozed until this afternoon",
    ],
    seed: 83,
  }),
  makeAsset({
    id: "a-paper-02",
    filename: "paper_sheet_crumple_tight.wav",
    folder: "Library/foley-paper",
    rootId: "library",
    format: "WAV",
    durationSec: 1,
    sampleRate: "48 kHz",
    bitDepth: "16-bit",
    channels: "Mono",
    size: "0.1 MB",
    addedLabel: "scan #40 · 3d ago",
    collections: ["Foley Finals"],
    tags: [{ name: "paper", origin: "deterministic" }],
    suggestions: ["crumple"],
    tagEvents: [
      "scan #40 — indexed",
      'rules — token "paper" → paper (deterministic)',
      "you — snoozed until tomorrow",
    ],
    seed: 89,
  }),

  // --- Settled history ------------------------------------------------------
  makeAsset({
    id: "a-thunder-01",
    filename: "thunder_distant_roll_01.wav",
    folder: "Archive/weather-2019",
    rootId: "archive",
    format: "WAV",
    durationSec: 22,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "4.1 MB",
    addedLabel: "scan #39 · last week",
    collections: ["Night Beds"],
    tags: [{ name: "thunder", origin: "deterministic" }],
    tagEvents: ["scan #39 — indexed", 'rules — token "thunder" → thunder'],
    seed: 97,
  }),
  makeAsset({
    id: "a-ui-click",
    filename: "ui_toggle_soft_click_02.wav",
    folder: "Library/ui",
    rootId: "library",
    format: "WAV",
    durationSec: 0,
    sampleRate: "44.1 kHz",
    bitDepth: "16-bit",
    channels: "Mono",
    size: "12 kB",
    addedLabel: "scan #39 · last week",
    favorite: true,
    tags: [{ name: "ui", origin: "manual" }],
    tagEvents: ["scan #39 — indexed", "you — attached ui (manual)"],
    seed: 101,
  }),
  makeAsset({
    id: "a-buckle",
    filename: "leather_belt_buckle_snap.wav",
    folder: "Library/foley-cloth",
    rootId: "library",
    format: "WAV",
    durationSec: 1,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Mono",
    size: "0.1 MB",
    addedLabel: "scan #38 · last week",
    favorite: true,
    collections: ["Foley Finals"],
    tags: [
      { name: "leather", origin: "deterministic" },
      { name: "buckle", origin: "manual" },
    ],
    tagEvents: [
      "scan #38 — indexed",
      'rules — token "leather" → leather (deterministic)',
      "you — attached buckle (manual)",
    ],
    seed: 103,
  }),
  makeAsset({
    id: "a-cafe",
    filename: "cafe_murmur_room_tone.wav",
    folder: "Library/ambience",
    rootId: "library",
    format: "WAV",
    durationSec: 60,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "6.7 MB",
    addedLabel: "scan #38 · last week",
    onShelf: true,
    collections: ["Night Beds"],
    tags: [
      { name: "ambience", origin: "deterministic" },
      { name: "loop", origin: "deterministic" },
    ],
    tagEvents: [
      "scan #38 — indexed",
      'rules — token "murmur" → ambience, token "tone" → loop',
    ],
    seed: 107,
  }),
  makeAsset({
    id: "a-modem",
    filename: "modem_handshake_56k.wav",
    folder: "Archive/tech-2018",
    rootId: "archive",
    format: "WAV",
    durationSec: 24,
    sampleRate: "44.1 kHz",
    bitDepth: "16-bit",
    channels: "Mono",
    size: "4.2 MB",
    addedLabel: "scan #37 · 2w ago",
    tags: [{ name: "tech", origin: "deterministic" }],
    tagEvents: ["scan #37 — indexed", 'rules — token "modem" → tech'],
    seed: 109,
  }),
  makeAsset({
    id: "a-toypiano",
    filename: "toy_piano_improv_bits.wav",
    folder: "Archive/music",
    rootId: "archive",
    format: "WAV",
    durationSec: 14,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "2.4 MB",
    addedLabel: "scan #37 · 2w ago",
    favorite: true,
    tags: [{ name: "music", origin: "deterministic" }],
    tagEvents: ["scan #37 — indexed", 'rules — token "piano" → music'],
    seed: 113,
  }),

  // --- Library only (never entered the inbox in this session) --------------
  makeAsset({
    id: "a-gate-01",
    filename: "metal_gate_slam_close_01.wav",
    folder: "Ingest/props",
    rootId: "ingest",
    format: "WAV",
    durationSec: 3,
    sampleRate: "96 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "2.2 MB",
    addedLabel: "scan #35 · 3w ago",
    collections: ["Trailer Hits"],
    tags: [
      { name: "impact", origin: "manual" },
      { name: "metal", origin: "manual" },
    ],
    tagEvents: [
      "scan #35 — indexed",
      "you — attached impact, metal (manual)",
    ],
    seed: 127,
  }),
  makeAsset({
    id: "a-door-02",
    filename: "door_oak_creak_short_02.wav",
    folder: "Library/doors",
    rootId: "library",
    format: "WAV",
    durationSec: 3,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "0.6 MB",
    addedLabel: "scan #35 · 3w ago",
    collections: ["Foley Finals"],
    tags: [{ name: "door", origin: "manual" }],
    tagEvents: ["scan #35 — indexed", "you — attached door (manual)"],
    seed: 131,
  }),
  makeAsset({
    id: "a-stream-01",
    filename: "stream_bed_bubbles_underice.aiff",
    folder: "Archive/water-2020",
    rootId: "archive",
    format: "AIFF",
    durationSec: 45,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "7.7 MB",
    addedLabel: "scan #34 · 1mo ago",
    onShelf: true,
    collections: ["Night Beds"],
    tags: [
      { name: "water", origin: "deterministic" },
      { name: "loop", origin: "manual" },
    ],
    tagEvents: ["scan #34 — indexed", "you — attached loop (manual)"],
    seed: 137,
  }),
  makeAsset({
    id: "a-birds-01",
    filename: "birdsong_dawn_chorus_bed.flac",
    folder: "Library/ambience",
    rootId: "library",
    format: "FLAC",
    durationSec: 120,
    sampleRate: "44.1 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "16.2 MB",
    addedLabel: "scan #33 · 1mo ago",
    favorite: true,
    onShelf: true,
    tags: [{ name: "wildlife", origin: "deterministic" }],
    tagEvents: ["scan #33 — indexed", 'rules — token "birdsong" → wildlife'],
    seed: 139,
  }),
  makeAsset({
    id: "a-snow-01",
    filename: "snow_footprint_crunch_near.wav",
    folder: "Library/foley-snow",
    rootId: "library",
    format: "WAV",
    durationSec: 9,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "1.6 MB",
    addedLabel: "scan #33 · 1mo ago",
    favorite: true,
    onShelf: true,
    collections: ["Foley Finals"],
    tags: [{ name: "footsteps", origin: "manual" }],
    tagEvents: ["scan #32 — indexed", "you — attached footsteps (manual)"],
    seed: 149,
  }),
  makeAsset({
    id: "a-glass-01",
    filename: "glass_cab_shelf_rattle.wav",
    folder: "Library/foley-glass",
    rootId: "library",
    format: "WAV",
    durationSec: 4,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "0.8 MB",
    addedLabel: "scan #33 · 1mo ago",
    collections: ["Trailer Hits"],
    tags: [
      { name: "glass", origin: "deterministic" },
      { name: "rattle", origin: "deterministic" },
    ],
    tagEvents: ["scan #33 — indexed", 'rules — token "glass" → glass'],
    seed: 151,
  }),
  makeAsset({
    id: "a-rain-tin",
    filename: "rain_on_tin_roof_take03.wav",
    folder: "Library/ambience",
    rootId: "library",
    format: "WAV",
    durationSec: 38,
    sampleRate: "48 kHz",
    bitDepth: "24-bit",
    channels: "Stereo",
    size: "4.2 MB",
    addedLabel: "scan #32 · 2mo ago",
    onShelf: true,
    tags: [{ name: "weather", origin: "deterministic" }],
    tagEvents: ["scan #32 — indexed", 'rules — token "rain" → weather'],
    seed: 157,
  }),
];

const BY_ID = new Map(ASSETS.map((asset) => [asset.id, asset]));

export function assetById(id: string): Asset | undefined {
  return BY_ID.get(id);
}

// Similar-sound neighbors. Two per asset, resolved after construction so ids
// can point forward (the fixture graph is cyclic, like a real embedding index).
const NEIGHBOR_SEEDS: Record<string, Neighbor[]> = {
  "a-gravel-03": [
    { assetId: "a-door-02", score: 0.41, note: "shared transient attack" },
    { assetId: "a-snow-01", score: 0.36, note: "granular footstep bed" },
  ],
  "a-gate-02": [
    { assetId: "a-gate-01", score: 0.94, note: "duplicate candidate" },
    { assetId: "a-glass-01", score: 0.52, note: "shared metal decay" },
  ],
  "a-cloth-04": [
    { assetId: "a-buckle", score: 0.58, note: "same cloth-foley session" },
    { assetId: "a-gravel-03", score: 0.22, note: "weak transient match" },
  ],
  "a-rain-01": [
    { assetId: "a-thunder-02", score: 0.83, note: "same CLAP neighborhood" },
    { assetId: "a-rain-tin", score: 0.79, note: "shared weather bed" },
  ],
  "a-whoosh-07": [
    { assetId: "a-wind-03", score: 0.67, note: "broadband swell" },
    { assetId: "a-rain-tin", score: 0.31, note: "noise-floor match" },
  ],
  "a-door-01": [
    { assetId: "a-door-02", score: 0.94, note: "duplicate candidate" },
    { assetId: "a-gate-02", score: 0.38, note: "shared impulse shape" },
  ],
  "a-thunder-02": [
    { assetId: "a-rain-01", score: 0.83, note: "same CLAP neighborhood" },
    { assetId: "a-thunder-01", score: 0.76, note: "same source family" },
  ],
  "a-keys-05": [
    { assetId: "a-glass-01", score: 0.49, note: "metallic jingle" },
    { assetId: "a-buckle", score: 0.44, note: "small hard-object hits" },
  ],
  "a-ceramic-01": [
    { assetId: "a-glass-01", score: 0.63, note: "ceramic vs glass ring" },
    { assetId: "a-keys-05", score: 0.27, note: "high transient" },
  ],
  "a-wind-03": [
    { assetId: "a-whoosh-07", score: 0.67, note: "broadband swell" },
    { assetId: "a-rain-01", score: 0.35, note: "outdoor ambience" },
  ],
  "a-paper-02": [
    { assetId: "a-cloth-04", score: 0.51, note: "dry foley rustle" },
    { assetId: "a-snow-01", score: 0.29, note: "granular texture" },
  ],
  "a-thunder-01": [
    { assetId: "a-thunder-02", score: 0.76, note: "same source family" },
    { assetId: "a-rain-01", score: 0.48, note: "low-frequency bed" },
  ],
  "a-rain-tin": [
    { assetId: "a-rain-01", score: 0.79, note: "shared weather bed" },
    { assetId: "a-thunder-02", score: 0.42, note: "night ambience" },
  ],
};

for (const asset of ASSETS) {
  asset.neighbors = (NEIGHBOR_SEEDS[asset.id] ?? []).filter((neighbor) =>
    BY_ID.has(neighbor.assetId),
  );
}

// --- Inbox seeds -----------------------------------------------------------

export type NeedsSeed = { assetId: string; reasons: Reason[]; returnedAt: number };

/** Sorted by returnedAt desc in the UI; this array is intentionally unordered. */
export const INITIAL_NEEDS: NeedsSeed[] = [
  { assetId: "a-keys-05", reasons: ["untagged"], returnedAt: -18000 },
  { assetId: "a-gravel-03", reasons: ["new", "suggested"], returnedAt: -360 },
  { assetId: "a-door-01", reasons: ["duplicate"], returnedAt: -7200 },
  { assetId: "a-gate-02", reasons: ["new", "duplicate"], returnedAt: -840 },
  { assetId: "a-thunder-02", reasons: ["new", "suggested"], returnedAt: -10800 },
  { assetId: "a-cloth-04", reasons: ["new", "untagged"], returnedAt: -1680 },
  { assetId: "a-whoosh-07", reasons: ["untagged"], returnedAt: -4800 },
  { assetId: "a-rain-01", reasons: ["suggested"], returnedAt: -3120 },
  { assetId: "a-ceramic-01", reasons: ["new"], returnedAt: -86400 },
];

export type LaterSeed = NeedsSeed & { snoozeUntil: number };

export const INITIAL_LATER: LaterSeed[] = [
  {
    assetId: "a-wind-03",
    reasons: ["suggested"],
    returnedAt: -5400,
    snoozeUntil: 3600,
  },
  {
    assetId: "a-paper-02",
    reasons: ["suggested"],
    returnedAt: -90000,
    snoozeUntil: 72000,
  },
];

export type SettledSeed = {
  assetId: string;
  reasons: Reason[];
  returnedAt: number;
  outcome: Outcome;
  settledAt: number;
  detail?: string;
};

export const INITIAL_SETTLED: SettledSeed[] = [
  {
    assetId: "a-thunder-01",
    reasons: ["untagged"],
    returnedAt: -86400,
    outcome: "shelved",
    settledAt: -720,
  },
  {
    assetId: "a-ui-click",
    reasons: ["new"],
    returnedAt: -90000,
    outcome: "tagged",
    settledAt: -2400,
    detail: "#ui",
  },
  {
    assetId: "a-buckle",
    reasons: ["untagged"],
    returnedAt: -95000,
    outcome: "favorited",
    settledAt: -7200,
  },
  {
    assetId: "a-cafe",
    reasons: ["new"],
    returnedAt: -100000,
    outcome: "filed",
    settledAt: -10800,
    detail: "Night Beds",
  },
  {
    assetId: "a-modem",
    reasons: ["untagged"],
    returnedAt: -150000,
    outcome: "dismissed",
    settledAt: -86400,
  },
  {
    assetId: "a-toypiano",
    reasons: ["new"],
    returnedAt: -160000,
    outcome: "kept",
    settledAt: -90000,
  },
];

// --- Runs ------------------------------------------------------------------

export type RunTool = "Scan" | "Auto Tag" | "Make pack" | "Folder janitor";

export type RunSeed = {
  id: string;
  label: string;
  tool: RunTool;
  detail: string;
  total: number;
  /** Seconds before mount at which this attempt started. */
  startedAt: number;
  /** Wall-clock length of the simulated run. */
  durationSec: number;
  /** Fraction of progress at which this run fails. */
  failAt?: number;
  failReason?: string;
  failedItems?: number;
};

export const RUN_SEEDS: RunSeed[] = [
  {
    id: "scan-43",
    label: "Scan · Sound Library",
    tool: "Scan",
    detail: "D:/Sound Library · 3 roots",
    total: 1284,
    startedAt: -40,
    durationSec: 150,
  },
  {
    id: "autotag-fm",
    label: "Auto Tag · field-may",
    tool: "Auto Tag",
    detail: "318 files · filename rules + CLAP",
    total: 318,
    startedAt: -20,
    durationSec: 75,
  },
  {
    id: "pack-foley",
    label: "Make pack · foley-spring",
    tool: "Make pack",
    detail: "D:/Packs/foley-spring · zip + manifest",
    total: 806,
    startedAt: -10,
    durationSec: 60,
    failAt: 0.53,
    failReason: "Destination locked — 3 files deferred, 1 write refused",
    failedItems: 3,
  },
];

export type HistoryState = "finished" | "failed" | "cancelled" | "interrupted";

export type HistoryEntry = {
  id: string;
  label: string;
  tool: RunTool | "Library gatherer";
  state: HistoryState;
  durationLabel: string;
  items: number;
  ago: string;
  log: string[];
};

export const HISTORY: HistoryEntry[] = [
  {
    id: "h-1",
    label: "Build pack · ambience-north",
    tool: "Make pack",
    state: "finished",
    durationLabel: "01:14",
    items: 806,
    ago: "12m ago",
    log: [
      "walked 806 files, 0 unreadable",
      "wrote Pack/ambience-north/manifest.json",
      "zip verified — 806 entries, 2.1 GB",
    ],
  },
  {
    id: "h-2",
    label: "Folder janitor · Ingest",
    tool: "Folder janitor",
    state: "failed",
    durationLabel: "00:38",
    items: 241,
    ago: "1h ago",
    log: [
      "plan approved — 241 paths, 9 stale",
      "moved 232 files",
      "error — 9 targets missing, sweep aborted",
    ],
  },
  {
    id: "h-3",
    label: "Auto Tag · props",
    tool: "Auto Tag",
    state: "finished",
    durationLabel: "00:22",
    items: 318,
    ago: "2h ago",
    log: [
      "rules matched 214 files",
      "CLAP scored 104 files, 22 below threshold",
      "wrote 361 tag attachments",
    ],
  },
  {
    id: "h-4",
    label: "Library gatherer · SFX",
    tool: "Library gatherer",
    state: "cancelled",
    durationLabel: "00:09",
    items: 188,
    ago: "3h ago",
    log: ["planned 188 copies", "cancelled by you — plan discarded"],
  },
  {
    id: "h-5",
    label: "Scan · Archive",
    tool: "Scan",
    state: "finished",
    durationLabel: "02:41",
    items: 4210,
    ago: "yesterday",
    log: [
      "discovered 4,210 audio files",
      "indexed 4,196, skipped 14 unsupported",
      "metadata pass clean",
    ],
  },
  {
    id: "h-6",
    label: "Build pack · props",
    tool: "Make pack",
    state: "finished",
    durationLabel: "04:06",
    items: 3402,
    ago: "yesterday",
    log: ["wrote 3,402 files", "2 unreadable deferred", "manifest verified"],
  },
  {
    id: "h-7",
    label: "Folder janitor · old-packs",
    tool: "Folder janitor",
    state: "interrupted",
    durationLabel: "00:12",
    items: 96,
    ago: "yesterday",
    log: ["plan approved", "app closed before sweep completed", "status: interrupted"],
  },
  {
    id: "h-8",
    label: "Scan · Ingest",
    tool: "Scan",
    state: "finished",
    durationLabel: "00:57",
    items: 612,
    ago: "2d ago",
    log: ["discovered 612 files", "indexed 612", "14 new since previous scan"],
  },
];

export const TOOL_MONOGRAM: Record<string, string> = {
  Scan: "SC",
  "Auto Tag": "AT",
  "Make pack": "MP",
  "Folder janitor": "FJ",
  "Library gatherer": "LG",
};

// --- Formatting ------------------------------------------------------------

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Compact relative label from an age in seconds. */
export function relativeTime(secondsAgo: number): string {
  const s = Math.max(0, Math.round(secondsAgo));
  if (s < 45) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d`;
  return `${Math.round(s / 86400 / 7)}w`;
}

export function relativeSentence(secondsAgo: number): string {
  const label = relativeTime(secondsAgo);
  return label === "now" ? "just now" : `${label} ago`;
}

/** Forward label for a snooze wake: 3600 → "in 1h". */
export function untilLabel(secondsUntil: number): string {
  if (secondsUntil <= 0) return "now";
  if (secondsUntil < 3600) return `in ${Math.max(1, Math.round(secondsUntil / 60))}m`;
  if (secondsUntil < 86400) return `in ${Math.round(secondsUntil / 3600)}h`;
  return `in ${Math.round(secondsUntil / 86400)}d`;
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  shelved: "Shelved",
  favorited: "Favorited",
  tagged: "Tagged",
  filed: "Filed",
  kept: "Kept",
  dismissed: "Dismissed",
};

export const REASON_LABEL: Record<Reason, string> = {
  new: "New",
  untagged: "Untagged",
  suggested: "Suggested tag",
  duplicate: "Duplicate",
  failed: "Run failed",
};

/**
 * The live library replaces the fixture rows in place. The array identity is
 * deliberately stable: `assetById`, `filterAssets` and `useOrganize` all close
 * over this export, so the whole prototype surface follows one swap.
 */
export function replaceAssets(next: Asset[]): void {
  ASSETS.splice(0, ASSETS.length, ...next);
  BY_ID.clear();
  for (const asset of next) BY_ID.set(asset.id, asset);
}

/** The real collections replace the fixture list in place, for the same
 *  reason as `replaceAssets`: `filterAssets` and `labelOf` close over it. */
export function replaceCollections(next: ReadonlyArray<{ id: string; name: string }>): void {
  (COLLECTIONS as { id: string; name: string }[]).splice(0, COLLECTIONS.length, ...next);
}

/** Append the next page without replacing the rows already on screen. */
export function appendAssets(next: Asset[]): void {
  if (next.length === 0) return;
  ASSETS.push(...next);
  for (const asset of next) BY_ID.set(asset.id, asset);
}
