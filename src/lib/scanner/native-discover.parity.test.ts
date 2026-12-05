// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createExtensionMatcher, mapConcurrent } from "@yard-core";

import { streamAudioFileBatches } from "./filesystem";
import {
  createNativeDiscoverSource,
  nativeDiscoverExtensions,
  type NativeDiscoverSourceRuntime,
} from "./native-discover";
import {
  canonicalNativeRecordsHash,
  sortNativeRecords,
  type NativeDiscoverRecord,
  type NativeDiscoverSummary,
  type NativeWalkError,
} from "./native-discover-contract";
import { resolveSidecarBinary, type SidecarResolvedBinary } from "../native/sidecar";

// Correctness gate for the real adapter and the real sidecar. The Node walker
// is the oracle: discovery + `stat` + `Math.trunc(mtimeMs)`. If the sidecar
// cannot be resolved (binary not built/staged for this checkout) every test in
// this file is skipped with one clear console line, never failed.
//
// Set FOLEYARD_NATIVE_DISCOVER_PATH to test a specific binary. The second
// resolver call also accepts a local `cargo build --release` output so this
// gate is usable before the packaging step stages native/bin/win32-x64.

const MAKE_FIXTURE = path.resolve("scripts/native-discover/make-fixture.mjs");
const MAX_DEPTH = 128;

type Resolved = SidecarResolvedBinary | null;

function resolveTestBinary(): Resolved {
  const options = {
    overrideEnvVar: "FOLEYARD_NATIVE_DISCOVER_PATH",
    fileName: "foleyard-discover.exe",
    devRelativeDir: "native/bin/win32-x64",
  } as const;
  return (
    resolveSidecarBinary(options) ??
    resolveSidecarBinary({
      ...options,
      devRelativeDir: "native/foleyard-discover/target/release",
    })
  );
}

const resolved = resolveTestBinary();
const describeParity = resolved ? describe : describe.skip;

if (!resolved) {
  console.info(
    "[native-discover parity] sidecar not resolved; skipping real-adapter parity. " +
      "Build it with `node scripts/native-discover/build.cjs` or set FOLEYARD_NATIVE_DISCOVER_PATH.",
  );
}

type Manifest = {
  root: string;
  counts: { files: number; directories: number; audioFiles: number; otherFiles: number };
  edge: {
    present: boolean;
    unicode: Record<string, string>;
    order: Record<string, string>;
    characters: Record<string, string>;
    extensions: Record<string, string>;
    depth: { maxDepth: number; included: string; excluded: string };
    mtimes: Record<string, { relPath: string; applied: boolean; observed: number | null }>;
    symlinks: Record<string, { relPath: string; created: boolean }>;
    acl: Array<{ applied: boolean; kind: string; relativePath: string }>;
    statFail: string | null;
    skipped: Array<{ fixture: string; reason: string }>;
  };
};

type OracleResult = {
  files: NativeDiscoverRecord[];
  seen: NativeDiscoverRecord[];
  walkErrors: number;
  dirErrors: number;
  statErrors: number;
  dirErrorPaths: string[];
};

function toRel(root: string, absolutePath: string): string {
  return path.relative(root, absolutePath).split(path.sep).join("/");
}

async function nodeOracle(root: string): Promise<OracleResult> {
  const files: NativeDiscoverRecord[] = [];
  const seen: NativeDiscoverRecord[] = [];
  const dirErrorPaths: string[] = [];
  let walkErrors = 0;
  let dirErrors = 0;
  let statErrors = 0;

  for await (const batch of streamAudioFileBatches(root, {
    batchSize: 50,
    maxDepth: MAX_DEPTH,
    onError: (directory) => {
      walkErrors += 1;
      dirErrors += 1;
      dirErrorPaths.push(toRel(root, directory));
    },
  })) {
    const results = await mapConcurrent(batch, 32, async (filePath) => {
      try {
        return { filePath, stats: await fs.promises.stat(filePath) };
      } catch {
        return { filePath, stats: null };
      }
    });
    for (const result of results) {
      const relPath = toRel(root, result.filePath);
      if (!result.stats) {
        statErrors += 1;
        seen.push({ kind: "seen", relPath });
        continue;
      }
      files.push({
        kind: "file",
        relPath,
        size: result.stats.size,
        mtimeMs: Math.trunc(result.stats.mtimeMs),
      });
    }
  }

  return { files, seen, walkErrors, dirErrors, statErrors, dirErrorPaths };
}

async function runAdapter(
  source: NativeDiscoverSourceRuntime,
  root: string,
): Promise<{ records: NativeDiscoverRecord[]; walkErrors: NativeWalkError[]; summary: NativeDiscoverSummary }> {
  const records: NativeDiscoverRecord[] = [];
  const walkErrors: NativeWalkError[] = [];
  const iterator = source.stream(root, {
    batchSize: 50,
    maxDepth: MAX_DEPTH,
    extensions: nativeDiscoverExtensions(),
    onWalkError: (error) => walkErrors.push(error),
  });
  for (;;) {
    const step = await iterator.next();
    if (step.done) return { records, walkErrors, summary: step.value };
    records.push(...step.value.records);
  }
}

let fixtureRoot: string | null = null;
let manifest: Manifest;
let source: NativeDiscoverSourceRuntime;

function makeFixture(out: string, files: number): Manifest {
  const result = spawnSync(
    process.execPath,
    [
      MAKE_FIXTURE,
      "--out",
      out,
      "--files",
      String(files),
      "--layout",
      "sharded",
      "--audio-ratio",
      "0.4",
      "--seed",
      "17",
      "--max-depth",
      String(MAX_DEPTH),
      "--force",
      "--quiet",
    ],
    { encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0) {
    throw new Error(`make-fixture failed: ${(result.stderr || result.stdout || "").trim()}`);
  }
  return JSON.parse(fs.readFileSync(path.join(out, "fixture.json"), "utf8")) as Manifest;
}

function restoreFixture(root: string) {
  spawnSync(process.execPath, [MAKE_FIXTURE, "--restore", "--out", root], {
    encoding: "utf8",
    windowsHide: true,
  });
  fs.rmSync(root, { recursive: true, force: true });
}

describeParity("native discovery parity against the Node walker", () => {
  beforeAll(() => {
    if (!resolved) return;
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-native-parity-"));
    fixtureRoot = path.join(scratch, "fixture");
    manifest = makeFixture(fixtureRoot, 120);
    source = createNativeDiscoverSource({
      resolveBinary: () => resolved,
    });
  }, 120_000);

  afterAll(() => {
    if (fixtureRoot) restoreFixture(fixtureRoot);
  });

  it("reports the same records, counts and canonical hash as the Node oracle", { timeout: 120_000 }, async () => {
    const root = manifest.root;
    const oracle = await nodeOracle(root);
    const { records, walkErrors, summary } = await runAdapter(source, root);

    expect(
      sortNativeRecords(records),
      "every R/S record must match the Node walker exactly (path, size, mtime)",
    ).toEqual(sortNativeRecords([...oracle.files, ...oracle.seen]));

    expect(summary.records).toBe(oracle.files.length);
    expect(summary.statErrors).toBe(oracle.statErrors);
    expect(summary.walkErrors).toBe(oracle.walkErrors);
    expect(summary.dirErrors).toBe(oracle.dirErrors);
    expect(summary.status).toBe(oracle.walkErrors > 0 ? "partial" : "ok");
    expect(canonicalNativeRecordsHash(records)).toBe(
      canonicalNativeRecordsHash([...oracle.files, ...oracle.seen]),
    );
    expect(records.filter((record) => record.kind === "seen")).toHaveLength(oracle.statErrors);
    if (!manifest.edge.statFail) {
      console.info(
        "[native-discover parity] stat-fail (S) fixture unavailable on this platform; " +
          "S semantics are covered by the fake-source integration test",
      );
    }

    // onWalkError scopes: dir errors only for unreadable/deep directories.
    const dirErrors = walkErrors.filter((error) => error.scope === "dir");
    expect(dirErrors.length).toBe(oracle.dirErrors);
    if (manifest.edge.acl.some((entry) => entry.applied)) {
      expect(
        dirErrors.some((error) => error.relPath === manifest.edge.acl.find((entry) => entry.applied)?.relativePath),
        "the unreadable directory is reported as a dir error",
      ).toBe(true);
    }
  });

  it("matches extension edge cases from createExtensionMatcher", async () => {
    const root = manifest.root;
    const { records } = await runAdapter(source, root);
    const discovered = new Set(records.map((record) => record.relPath));

    const matcher = createExtensionMatcher(nativeDiscoverExtensions().map((extension) => `.${extension}`));
    for (const key of ["dotMp3", "dottedFlac", "upperMp3", "doubleDotWav"]) {
      const relPath = manifest.edge.extensions[key]!;
      expect(matcher(path.basename(relPath)), `${key} must match the Node rule`).toBe(true);
      expect(discovered.has(relPath), `${key} (${relPath}) must be discovered`).toBe(true);
    }
    for (const key of ["noExtension", "nonAudio", "trailingDot", "fooDot", "almostAudio"]) {
      const relPath = manifest.edge.extensions[key]!;
      expect(matcher(path.basename(relPath)), `${key} must not match the Node rule`).toBe(false);
      expect(discovered.has(relPath), `${key} (${relPath}) must not be discovered`).toBe(false);
    }
  });

  it("matches the Windows pre-1970 mtime wrap (or the POSIX signed value)", async () => {
    const root = manifest.root;
    const { records } = await runAdapter(source, root);
    const files = new Map(
      records
        .filter((record): record is Extract<NativeDiscoverRecord, { kind: "file" }> => record.kind === "file")
        .map((record) => [record.relPath, record]),
    );

    const y1960 = manifest.edge.mtimes.y1960;
    const y1969 = manifest.edge.mtimes.y1969;
    if (!y1960?.applied || !y1969?.applied) {
      console.info("[native-discover parity] pre-1970 mtimes not settable here; mtime matrix skipped");
      return;
    }

    expect(files.get(y1960.relPath)?.mtimeMs).toBe(y1960.observed);
    expect(files.get(y1969.relPath)?.mtimeMs).toBe(y1969.observed);

    if (process.platform === "win32") {
      // Node/libuv wraps the seconds part through u32. The hard-coded values
      // are the documented Windows oracle, not a "correct" 1960 timestamp.
      expect(files.get(y1960.relPath)?.mtimeMs).toBe(3979348096000);
      expect(files.get(y1969.relPath)?.mtimeMs).toBe(4294967295999);
    } else {
      expect(files.get(y1960.relPath)?.mtimeMs).toBe(-315619200000);
      expect(files.get(y1969.relPath)?.mtimeMs).toBe(-1);
    }
  });

  it("honours the depth limit and does not descend rejected directories", async () => {
    const root = manifest.root;
    const { records } = await runAdapter(source, root);
    const paths = new Set(records.map((record) => record.relPath));
    expect(paths.has(manifest.edge.depth.included), "file at the deepest walked directory is included").toBe(true);
    expect(paths.has(manifest.edge.depth.excluded), "file below the rejected directory is not walked").toBe(false);
  });

  it("skips symlinks and junctions and never descends them", async () => {
    const root = manifest.root;
    const { records } = await runAdapter(source, root);
    const paths = new Set(records.map((record) => record.relPath));

    for (const [kind, link] of Object.entries(manifest.edge.symlinks)) {
      if (!link.created) continue;
      expect(paths.has(link.relPath), `${kind} link is not a file record`).toBe(false);
      expect(
        [...paths].some((relPath) => relPath.startsWith(`${link.relPath}/`)),
        `${kind} link is not descended`,
      ).toBe(false);
    }
    expect(paths.has("edge/links/target-dir/inside.wav"), "the real target directory is walked once").toBe(true);
  });

  it("keeps punctuation and non-ASCII names byte-identical", async () => {
    const root = manifest.root;
    const oracle = await nodeOracle(root);
    const { records } = await runAdapter(source, root);
    const nativePaths = new Set(records.map((record) => record.relPath));

    for (const relPath of [
      ...Object.values(manifest.edge.characters),
      manifest.edge.unicode.nfcAudio,
      manifest.edge.unicode.nfdAudio,
      manifest.edge.order.privateUseAudio,
      manifest.edge.order.supplementaryAudio,
    ]) {
      expect(nativePaths.has(relPath), `${relPath} is discovered with the exact on-disk spelling`).toBe(true);
      expect(oracle.files.some((record) => record.relPath === relPath), `${relPath} is in the oracle`).toBe(true);
    }

    // UTF-16 ordering: U+10000 is a surrogate pair (0xD800..) and sorts before
    // the BMP private-use U+E000 in JavaScript and in the DB comparator.
    const sorted = sortNativeRecords(records)
      .map((record) => record.relPath)
      .filter((relPath) => relPath === manifest.edge.order.privateUseAudio || relPath === manifest.edge.order.supplementaryAudio);
    expect(sorted).toEqual([manifest.edge.order.supplementaryAudio, manifest.edge.order.privateUseAudio]);
  });

  it("returns an empty summary for empty and no-audio roots", { timeout: 60_000 }, async () => {
    const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-native-empty-"));
    const noAudioRoot = fs.mkdtempSync(path.join(os.tmpdir(), "foleyard-native-no-audio-"));
    try {
      fs.writeFileSync(path.join(noAudioRoot, "notes.txt"), "not audio");
      fs.mkdirSync(path.join(noAudioRoot, "nested"));
      fs.writeFileSync(path.join(noAudioRoot, "nested", "readme.md"), "not audio either");

      for (const root of [emptyRoot, noAudioRoot]) {
        const { records, summary } = await runAdapter(source, root);
        expect(records).toHaveLength(0);
        expect(summary).toMatchObject({
          status: "ok",
          records: 0,
          statErrors: 0,
          walkErrors: 0,
          dirErrors: 0,
        });
      }
    } finally {
      fs.rmSync(emptyRoot, { recursive: true, force: true });
      fs.rmSync(noAudioRoot, { recursive: true, force: true });
    }
  });
});
