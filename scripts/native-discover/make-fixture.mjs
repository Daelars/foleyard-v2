#!/usr/bin/env node
// Generate a deterministic discovery fixture for the native sidecar parity gate
// and the end-to-end scan benchmark.
//
//   node scripts/native-discover/make-fixture.mjs \
//     --out benchmarks/native-discover/fixture --files 5000 --layout sharded \
//     --audio-ratio 0.4 --seed 1
//
// Output is a directory tree plus `fixture.json`. Everything is deterministic
// for a given seed so a parity failure can be reproduced exactly.
//
// Edge fixtures that need an ACL (an unreadable directory) are denied only when
// the deny can be applied and verified, and the matching restore command is
// written to the manifest. Restore with:
//
//   node scripts/native-discover/make-fixture.mjs --restore --out <fixture>
//
// This script never removes an arbitrary directory: `--out` must live under
// `benchmarks/native-discover/` or the OS temp directory unless `--force` is
// passed as well.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const DEFAULT_OUT = "benchmarks/native-discover/fixture";
const FIXTURE_MANIFEST = "fixture.json";
const AUDIO_RATIO_MIN = 0;
const AUDIO_RATIO_MAX = 1;

function usage() {
  return `Usage: node scripts/native-discover/make-fixture.mjs [options]

Options:
  --out <dir>             Output directory (default: ${DEFAULT_OUT})
  --files <n>             Regular files to generate (default: 5000)
  --layout <sharded|flat> Directory layout for regular files (default: sharded)
  --audio-ratio <0..1>    Fraction of regular files that are WAV audio (default: 0.4)
  --seed <int>            Deterministic seed (default: 1)
  --max-depth <n>         Depth limit the fixture is built for (default: 130)
  --no-edge-cases         Skip the fixed edge-case tree
  --force                 Allow replacing a non-empty directory outside the safe roots
  --restore               Restore ACLs recorded in <out>/${FIXTURE_MANIFEST}, then exit
  --quiet                 Only print the manifest JSON
  --help                  Show this message
`;
}

function parseArgs(argv) {
  const options = {
    out: DEFAULT_OUT,
    files: 5000,
    layout: "sharded",
    audioRatio: 0.4,
    seed: 1,
    maxDepth: 130,
    edgeCases: true,
    force: false,
    restore: false,
    quiet: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[index];
    };
    switch (arg) {
      case "--out": options.out = value(); break;
      case "--files": options.files = Number(value()); break;
      case "--layout": options.layout = value(); break;
      case "--audio-ratio": options.audioRatio = Number(value()); break;
      case "--seed": options.seed = Number(value()); break;
      case "--max-depth": options.maxDepth = Number(value()); break;
      case "--no-edge-cases": options.edgeCases = false; break;
      case "--force": options.force = true; break;
      case "--restore": options.restore = true; break;
      case "--quiet": options.quiet = true; break;
      case "--help": case "-h": options.help = true; break;
      default:
        if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
        throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  if (!Number.isInteger(options.files) || options.files < 0) {
    throw new Error("--files must be a non-negative integer");
  }
  if (options.layout !== "sharded" && options.layout !== "flat") {
    throw new Error("--layout must be sharded or flat");
  }
  if (!Number.isFinite(options.audioRatio) || options.audioRatio < AUDIO_RATIO_MIN || options.audioRatio > AUDIO_RATIO_MAX) {
    throw new Error("--audio-ratio must be between 0 and 1");
  }
  if (!Number.isInteger(options.seed)) throw new Error("--seed must be an integer");
  if (!Number.isInteger(options.maxDepth) || options.maxDepth < 1) {
    throw new Error("--max-depth must be a positive integer");
  }

  return options;
}

/** Mulberry32: tiny, deterministic, no dependency. */
function createRandom(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function safeRemoveTarget(target) {
  if (target === path.parse(target).root || target.length < 8) return false;
  return isInside(path.resolve(REPO_ROOT, "benchmarks/native-discover"), target)
    || isInside(path.resolve(os.tmpdir()), target);
}

function prepareOutput(outDir, force) {
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
    return;
  }
  const entries = fs.readdirSync(outDir);
  if (entries.length === 0) return;
  if (!force) {
    throw new Error(
      `Refusing to replace non-empty ${outDir}; pass --force (safe roots: benchmarks/native-discover, OS temp)`,
    );
  }
  if (!safeRemoveTarget(outDir)) {
    throw new Error(`Refusing to remove ${outDir}: not under benchmarks/native-discover or the OS temp directory`);
  }
  // An interrupted earlier run can leave a denied ACL in the tree. Restore
  // from its manifest first so removal cannot fail on an unreadable directory.
  const manifestPath = path.join(outDir, FIXTURE_MANIFEST);
  if (fs.existsSync(manifestPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      for (const entry of existing.edge?.acl ?? []) restoreAcl(entry);
    } catch {
      // Best effort; the removal below reports the real failure.
    }
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
}

/** A 44-byte PCM WAV header plus a few 16-bit mono frames. */
function tinyWav(frames, sampleRate = 8000) {
  const dataBytes = frames * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);
  for (let index = 0; index < frames; index += 1) {
    const sample = Math.round(12000 * Math.sin((2 * Math.PI * 440 * index) / sampleRate));
    buffer.writeInt16LE(sample, 44 + index * 2);
  }
  return buffer;
}

function writeFileAt(root, relativePath, contents, mtime) {
  const target = path.join(root, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
  if (mtime) fs.utimesSync(target, mtime, mtime);
  return target;
}

function relativeTo(root, absolutePath) {
  return path.relative(root, absolutePath).split(path.sep).join("/");
}

function applyAclDeny(outDir, relativePath, user) {
  if (process.platform !== "win32") return { applied: false, reason: "not Windows" };
  const target = path.join(outDir, ...relativePath.split("/"));
  const result = spawnSync("icacls", [target, "/deny", `${user}:(RX)`], { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) {
    return { applied: false, reason: (result.stderr || result.stdout || "icacls failed").trim() };
  }

  let verified = false;
  try {
    fs.readdirSync(target);
    verified = false;
  } catch {
    verified = true;
  }
  if (!verified) {
    spawnSync("icacls", [target, "/remove:d", user], { encoding: "utf8", windowsHide: true });
    return { applied: false, reason: "deny did not make the directory unreadable" };
  }
  return { applied: true, user, relativePath, verify: "readdir-denied" };
}

function restoreAcl(entry) {
  if (!entry || !entry.applied || process.platform !== "win32") return true;
  const result = spawnSync("icacls", [entry.absolutePath, "/remove:d", entry.user], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) {
    console.error(`Could not restore ACL on ${entry.absolutePath}: ${(result.stderr || result.stdout || "").trim()}`);
    return false;
  }
  try {
    fs.readdirSync(entry.absolutePath);
  } catch (error) {
    console.error(`ACL restored but directory is still unreadable: ${entry.absolutePath} (${error.code})`);
    return false;
  }
  return true;
}

function createEdgeCases(outDir, options) {
  const edge = {
    present: true,
    emptyDirs: [],
    unicode: {},
    order: {},
    characters: {},
    extensions: {},
    depth: {},
    mtimes: {},
    symlinks: {},
    acl: [],
    statFail: null,
    skipped: [],
  };

  const audio = (frames = 12) => tinyWav(frames);
  const text = (name) => Buffer.from(`foleyard fixture: ${name}\n`, "utf8");
  const baseMtime = new Date(Date.UTC(2024, 0, 1, 0, 0, 0));

  // Nested empty directories: no files at any level.
  const emptyDir = path.join(outDir, "edge", "nested-empty", "level1", "level2", "level3");
  fs.mkdirSync(emptyDir, { recursive: true });
  edge.emptyDirs.push(relativeTo(outDir, emptyDir));

  // Unicode: an NFC/NFD pair that must stay distinct on disk. The WAV pair
  // makes the walker emit non-ASCII relative paths, not just skip them as
  // non-audio entries.
  const nfc = "edge/unicode/caf\u00e9.txt";
  const nfd = "edge/unicode/cafe\u0301.txt";
  const nfcAudio = "edge/unicode/caf\u00e9.wav";
  const nfdAudio = "edge/unicode/cafe\u0301.wav";
  writeFileAt(outDir, nfc, text("nfc"), baseMtime);
  writeFileAt(outDir, nfd, text("nfd"), baseMtime);
  writeFileAt(outDir, nfcAudio, audio(), baseMtime);
  writeFileAt(outDir, nfdAudio, audio(), baseMtime);
  edge.unicode = { nfc, nfd, nfcAudio, nfdAudio };

  // UTF-16 vs code-point ordering: U+E000 sorts after U+10000 in UTF-16.
  const privateUse = "edge/order/\uE000-note.txt";
  const supplementary = "edge/order/\u{10000}-note.txt";
  const privateUseAudio = "edge/order/\uE000.wav";
  const supplementaryAudio = "edge/order/\u{10000}.wav";
  writeFileAt(outDir, privateUse, text("bmp-private-use"), baseMtime);
  writeFileAt(outDir, supplementary, text("supplementary"), baseMtime);
  writeFileAt(outDir, privateUseAudio, audio(), baseMtime);
  writeFileAt(outDir, supplementaryAudio, audio(), baseMtime);
  edge.order = { privateUse, supplementary, privateUseAudio, supplementaryAudio };

  // Characters that need percent escaping or are common path punctuation.
  const names = {
    percent: "edge/chars/100% done.wav",
    space: "edge/chars/space name.wav",
    hash: "edge/chars/hash#name.wav",
    ampersand: "edge/chars/amp&name.wav",
    quote: "edge/chars/quote'name.wav",
    parens: "edge/chars/paren(name).wav",
    brackets: "edge/chars/brackets [a](b).wav",
    tabAndNewline: null, // Windows filenames cannot contain TAB/LF/CR; escape parsing is unit-tested.
  };
  for (const [key, relativePath] of Object.entries(names)) {
    if (!relativePath) continue;
    edge.characters[key] = relativePath;
    writeFileAt(outDir, relativePath, audio(), baseMtime);
  }

  // Extension matching follows the last dot, lowercased. NTFS strips a
  // trailing dot, so record both the requested and the on-disk name there.
  const extensionRequests = {
    dotMp3: "edge/ext/.mp3",
    dottedFlac: "edge/ext/a.b.c.FLAC",
    upperMp3: "edge/ext/UPPER.MP3",
    doubleDotWav: "edge/ext/double..wav",
    noExtension: "edge/ext/noextension",
    nonAudio: "edge/ext/not.audio",
    trailingDot: "edge/ext/trailing.dot.",
    fooDot: "edge/ext/foo.",
    almostAudio: "edge/ext/nope.wav.bak",
  };
  edge.extensionRequests = { ...extensionRequests };
  edge.extensions = {};
  for (const [key, relativePath] of Object.entries(extensionRequests)) {
    const isAudioName = /(^|\/)(\.mp3|[^/]+\.(wav|flac|mp3))$/i.test(relativePath);
    const target = writeFileAt(outDir, relativePath, isAudioName ? audio() : text(key), baseMtime);
    const parent = path.dirname(target);
    const actualName = fs.readdirSync(parent).find((name) => {
      const expected = path.posix.basename(relativePath);
      return name === expected || name === expected.replace(/[. ]+$/, "");
    });
    edge.extensions[key] = actualName
      ? relativeTo(outDir, path.join(parent, actualName))
      : relativePath;
  }

  // Depth chain: exactly one directory is rejected at the limit. A directory
  // at relative depth `maxDepth` is read; its child directory entries are
  // rejected. With the two-level `edge/depth` prefix, `d(maxDepth-2)` sits at
  // that depth, so a file directly inside it is included and its child is not.
  const chainLength = Math.max(140, options.maxDepth + 5);
  const depthSegments = [];
  for (let depth = 1; depth <= chainLength; depth += 1) depthSegments.push(`d${depth}`);
  const walkedDepth = Math.max(0, options.maxDepth - 2);
  const includedDir = ["edge", "depth", ...depthSegments.slice(0, walkedDepth)];
  const excludedDir = [...includedDir, depthSegments[walkedDepth]];
  const includedRel = [...includedDir, "included.wav"].join("/");
  const excludedRel = [...excludedDir, "excluded.wav"].join("/");
  fs.mkdirSync(path.join(outDir, ...excludedDir), { recursive: true });
  writeFileAt(outDir, includedRel, audio(), baseMtime);
  writeFileAt(outDir, excludedRel, audio(), baseMtime);
  edge.depth = {
    maxDepth: options.maxDepth,
    included: includedRel,
    excluded: excludedRel,
    chainLength,
  };

  // Controlled mtimes, including the pre-1970 Windows wrap. Node/utimes accepts
  // these on NTFS; record the values Node actually reports so parity asserts
  // the oracle, not a hard-coded table.
  const mtimeCases = {
    y1960: "edge/mtime/1960-01-01.wav",
    y1969: "edge/mtime/1969-12-31T23-59-59.999Z.wav",
    y1970: "edge/mtime/1970-01-01.wav",
    y2106: "edge/mtime/2106-02-07T06-28-16Z.wav",
  };
  const mtimeValues = {
    y1960: new Date("1960-01-01T00:00:00.000Z"),
    y1969: new Date("1969-12-31T23:59:59.999Z"),
    y1970: new Date("1970-01-01T00:00:00.000Z"),
    y2106: new Date("2106-02-07T06:28:16.000Z"),
  };
  edge.mtimes = {};
  for (const [key, relativePath] of Object.entries(mtimeCases)) {
    const target = writeFileAt(outDir, relativePath, audio(), null);
    let applied = true;
    try {
      fs.utimesSync(target, mtimeValues[key], mtimeValues[key]);
    } catch (error) {
      applied = false;
      edge.skipped.push({ fixture: `mtime:${key}`, reason: error.code || error.message });
    }
    let observed = null;
    if (applied) {
      try {
        observed = Math.trunc(fs.statSync(target).mtimeMs);
      } catch {
        observed = null;
      }
    }
    edge.mtimes[key] = { relPath: relativePath, requested: mtimeValues[key].toISOString(), applied, observed };
  }

  // Symlinks and a junction. Creation can fail without developer mode / admin;
  // that is a graceful skip, never a failed fixture.
  const linksDir = path.join(outDir, "edge", "links");
  fs.mkdirSync(path.join(linksDir, "target-dir"), { recursive: true });
  writeFileAt(outDir, "edge/links/target.wav", audio(), baseMtime);
  writeFileAt(outDir, "edge/links/target-dir/inside.wav", audio(), baseMtime);

  const tryLink = (key, linkPath, targetPath, type) => {
    const absoluteLink = path.join(outDir, ...linkPath.split("/"));
    try {
      fs.symlinkSync(targetPath, absoluteLink, type);
      edge.symlinks[key] = { relPath: linkPath, created: true, type };
    } catch (error) {
      edge.symlinks[key] = { relPath: linkPath, created: false, type, reason: error.code || error.message };
      edge.skipped.push({ fixture: `symlink:${key}`, reason: error.code || error.message });
    }
  };
  // Relative targets keep the fixture movable.
  tryLink("file", "edge/links/file-link.wav", "target.wav", "file");
  tryLink("directory", "edge/links/dir-link", "target-dir", "dir");
  tryLink("junction", "edge/links/junction", "target-dir", "junction");

  // Unreadable directory. Deny only when it can be verified and restored, and
  // leave the matching restore entry in the manifest.
  if (process.platform === "win32") {
    const blockedRel = "edge/acl/unreadable-dir";
    writeFileAt(outDir, `${blockedRel}/secret.wav`, audio(), baseMtime);
    const user = process.env.USERNAME || process.env.USER || "";
    if (user) {
      const deny = applyAclDeny(outDir, blockedRel, user);
      if (deny.applied) {
        edge.acl.push({
          applied: true,
          kind: "dir",
          relativePath: blockedRel,
          absolutePath: path.join(outDir, ...blockedRel.split("/")),
          user,
          restore: `icacls "<path>" /remove:d ${user}`,
        });
      } else {
        edge.skipped.push({ fixture: "acl:unreadable-dir", reason: deny.reason });
      }
    } else {
      edge.skipped.push({ fixture: "acl:unreadable-dir", reason: "no USERNAME" });
    }

    // Stat-failure fixture: best effort. On NTFS, denying read data still
    // allows stat from the directory entry, so this is recorded as skipped
    // rather than pretending a stat error exists. `S` semantics are exercised
    // by the fake-source integration test.
    const statFailRel = "edge/acl/stat-fail.wav";
    writeFileAt(outDir, statFailRel, audio(), baseMtime);
    let statDenied = false;
    try {
      fs.statSync(path.join(outDir, statFailRel));
    } catch {
      statDenied = true;
    }
    if (!statDenied) {
      edge.skipped.push({
        fixture: "stat-fail",
        reason: "file metadata is readable without read permission on this platform",
      });
    }
    edge.statFail = statDenied ? statFailRel : null;
  } else {
    edge.skipped.push({ fixture: "acl", reason: "ACL fixtures are Windows-only" });
  }

  return edge;
}

function createRegularFiles(outDir, options, random) {
  const baseMtime = Date.UTC(2024, 0, 1, 0, 0, 0);
  const audioThreshold = options.audioRatio * 100;
  let audioFiles = 0;
  let otherFiles = 0;

  for (let index = 0; index < options.files; index += 1) {
    const isAudio = (index % 100) < audioThreshold;
    const filename = isAudio
      ? `file-${String(index).padStart(6, "0")}.wav`
      : `file-${String(index).padStart(6, "0")}.txt`;
    let relativePath;
    if (options.layout === "flat") {
      relativePath = filename;
    } else {
      const shard = index % 20;
      const sub = Math.floor(index / 20) % 16;
      relativePath = `shard-${String(shard).padStart(2, "0")}/sub-${String(sub).padStart(2, "0")}/${filename}`;
    }

    const mtime = new Date(baseMtime + index * 1000 + Math.floor(random() * 400));
    if (isAudio) {
      const frames = 4 + Math.floor(random() * 36);
      writeFileAt(outDir, relativePath, tinyWav(frames), mtime);
      audioFiles += 1;
    } else {
      const padding = "x".repeat(8 + Math.floor(random() * 120));
      writeFileAt(outDir, relativePath, Buffer.from(`fixture ${index} ${padding}\n`, "utf8"), mtime);
      otherFiles += 1;
    }
  }

  return { audioFiles, otherFiles };
}

function countFiles(root) {
  let files = 0;
  let directories = 0;
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      // An intentionally unreadable fixture directory is expected here.
      continue;
    }
    for (const entry of entries) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) {
        directories += 1;
        stack.push(target);
      } else if (entry.isFile()) {
        files += 1;
      }
    }
  }
  return { files, directories };
}

function restoreMode(outDir) {
  const manifestPath = path.join(outDir, FIXTURE_MANIFEST);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`No fixture manifest at ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  let ok = true;
  for (const entry of manifest.edge?.acl ?? []) {
    ok = restoreAcl(entry) && ok;
  }
  console.log(JSON.stringify({ restored: (manifest.edge?.acl ?? []).length, ok }, null, 2));
  return ok ? 0 : 1;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }

  const outDir = path.resolve(options.out);
  if (options.restore) return restoreMode(outDir);

  prepareOutput(outDir, options.force);
  const random = createRandom(options.seed);
  const startedAt = new Date();

  const regular = createRegularFiles(outDir, options, random);
  const edge = options.edgeCases
    ? createEdgeCases(outDir, options)
    : { present: false };

  const counts = countFiles(outDir);
  const manifest = {
    version: 1,
    generator: "scripts/native-discover/make-fixture.mjs",
    createdAt: startedAt.toISOString(),
    generatedAtMs: startedAt.getTime(),
    root: outDir,
    seed: options.seed,
    layout: options.layout,
    requestedFiles: options.files,
    audioRatio: options.audioRatio,
    maxDepth: options.maxDepth,
    edgeCases: options.edgeCases,
    regular,
    counts: {
      ...counts,
      audioFiles: regular.audioFiles,
      otherFiles: regular.otherFiles,
    },
    edge,
    checksum: createHash("sha256")
      .update(JSON.stringify({ seed: options.seed, layout: options.layout, files: options.files, audioRatio: options.audioRatio }))
      .digest("hex"),
  };

  fs.writeFileSync(path.join(outDir, FIXTURE_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);

  if (!options.quiet) {
    console.log(
      `Fixture ready at ${outDir}: ${counts.files} files, ${counts.directories} directories, ${regular.audioFiles} audio, layout=${options.layout}`,
    );
    const skipped = edge.present ? edge.skipped : [];
    if (skipped.length > 0) {
      console.log(`Skipped fixtures: ${skipped.map((entry) => `${entry.fixture} (${entry.reason})`).join("; ")}`);
    }
    if (edge.present && edge.acl.length > 0) {
      console.log(`ACL fixture applied. Restore with: node scripts/native-discover/make-fixture.mjs --restore --out "${outDir}"`);
    }
  }
  console.log(JSON.stringify(manifest, null, 2));
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
