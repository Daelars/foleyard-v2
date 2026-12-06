/**
 * Deterministic fixtures for the duration-fallback benchmark.
 *
 * One 5 minute and one 30 second PCM16 mono/48 kHz WAV are encoded three ways:
 * raw ADTS AAC, M4A with `moov` at the end, and VBR MP3 without a Xing header.
 * The intermediate WAV lives in a `.work` directory and is removed after use,
 * so the fixture directory always contains exactly six files.
 */
import { rm, stat } from "node:fs/promises";
import path from "node:path";

import { directoryStats, ensureDir, pathExists, runFfmpeg, writePcm16Wav } from "../lib/fixtures";
import { fixtureRoot } from "../lib/production";

import { findMoov } from "./parsers";

export interface MoovRecord {
  filename: string;
  offset: number;
  size: number;
  fileSize: number;
  percent: number;
}

export interface FixtureSet {
  root: string;
  files: string[];
  fileCount: number;
  bytes: number;
  moov: MoovRecord[];
}

interface Variant {
  name: string;
  seconds: number;
}

const VARIANTS: readonly Variant[] = [
  { name: "long-5m", seconds: 300 },
  { name: "short-30s", seconds: 30 },
];

interface Target {
  suffix: string;
  encode: (wav: string, out: string) => string[];
}

const TARGETS: readonly Target[] = [
  {
    suffix: ".aac",
    encode: (wav, out) => ["-i", wav, "-c:a", "aac", "-f", "adts", out],
  },
  {
    suffix: ".m4a",
    // ffmpeg writes `moov` last by default; deliberately no +faststart.
    encode: (wav, out) => ["-i", wav, "-c:a", "aac", out],
  },
  {
    suffix: "-noxing.mp3",
    // Quality-based VBR is required: a CBR no-Xing MP3 makes music-metadata
    // estimate a bogus duration (4.08 s for the 5 min file) from the 32 KiB
    // header buffer, so it never reaches the full-parse fallback this
    // benchmark measures.
    encode: (wav, out) => ["-i", wav, "-c:a", "libmp3lame", "-q:a", "2", "-write_xing", "0", out],
  },
];

function targetNames(): string[] {
  return VARIANTS.flatMap((variant) => TARGETS.map((target) => `${variant.name}${target.suffix}`));
}

export async function ensureFixtures(): Promise<FixtureSet> {
  const root = fixtureRoot("duration-fallback");
  const workDir = path.join(root, ".work");
  await ensureDir(root);

  const wanted = targetNames();
  const missing = new Set<string>();
  for (const name of wanted) {
    if (!(await pathExists(path.join(root, name)))) missing.add(name);
  }

  if (missing.size > 0) {
    await ensureDir(workDir);
    for (const variant of VARIANTS) {
      const variantTargets = TARGETS.map((target) => ({
        target,
        filename: `${variant.name}${target.suffix}`,
      })).filter(({ filename }) => missing.has(filename));
      if (variantTargets.length === 0) continue;

      const wav = path.join(workDir, `${variant.name}.wav`);
      if (!(await pathExists(wav))) {
        await writePcm16Wav(wav, {
          seconds: variant.seconds,
          sampleRate: 48_000,
          channels: 1,
          seed: `duration-fallback/${variant.name}`,
        });
      }
      for (const { target, filename } of variantTargets) {
        await runFfmpeg(target.encode(wav, path.join(root, filename)));
      }
    }
  }

  // Also removes a `.work` directory left behind by an interrupted run.
  await rm(workDir, { recursive: true, force: true });

  for (const name of wanted) {
    if (!(await pathExists(path.join(root, name)))) {
      throw new Error(`fixture generation did not produce ${name}`);
    }
  }

  const stats = await directoryStats(root);
  if (stats.files !== wanted.length) {
    throw new Error(
      `expected ${wanted.length} fixture files in ${root}, found ${stats.files}; remove stale files and rerun`,
    );
  }

  const files = wanted
    .map((name) => path.join(root, name))
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));

  const moov: MoovRecord[] = [];
  for (const file of files) {
    if (!file.endsWith(".m4a")) continue;
    const info = await findMoov(file);
    const percent = (info.offset / info.fileSize) * 100;
    if (percent <= 80) {
      throw new Error(
        `${path.basename(file)}: moov starts at ${percent.toFixed(1)}% of the file; expected >80%`,
      );
    }
    moov.push({
      filename: path.basename(file),
      offset: info.offset,
      size: info.size,
      fileSize: info.fileSize,
      percent,
    });
  }

  for (const file of files) {
    const info = await stat(file);
    if (info.size < 1024) throw new Error(`${path.basename(file)}: unexpectedly small fixture`);
  }

  return {
    root,
    files,
    fileCount: stats.files,
    bytes: stats.bytes,
    moov,
  };
}
