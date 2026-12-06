/**
 * duration-fallback benchmark.
 *
 * Measures how long it takes to extract duration/sample-rate/channels for
 * audio files whose 32 KiB header contains no duration. The production arm is
 * `extractMetadata(file, { fullParse: true })`, which escalates to a full
 * music-metadata `parseFile` scan.
 *
 * Output parity contract: a sorted JSON array of
 * `{ filename, durationMs (1 decimal), sampleRate, channels }`.
 */
import path from "node:path";

import { extractMetadata } from "@/lib/metadata";

import {
  compareToBaseline,
  hashJson,
  numberFlag,
  parseArgs,
  runMeasured,
  stringFlag,
  summaryLine,
  unavailableResult,
  writeResults,
} from "../lib/harness";
import type { BenchResult } from "../lib/harness";
import { resultsRoot } from "../lib/production";

import { ensureFixtures } from "./generate";
import type { FixtureSet } from "./generate";
import { detectFfprobe, probeDuration } from "./ffprobe";
import { extractDurationOptimized } from "./parsers";

const BENCHMARK = "duration-fallback";
const SUBJECT = "5 min + 30 s raw AAC, M4A with moov at end, VBR no-Xing MP3";

interface DurationRow {
  filename: string;
  durationMs: number;
  sampleRate: number;
  channels: number;
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

function sortRows(rows: readonly DurationRow[]): DurationRow[] {
  return [...rows].sort((left, right) =>
    left.filename < right.filename ? -1 : left.filename > right.filename ? 1 : 0,
  );
}

function row(
  filename: string,
  info: { durationMs: number; sampleRate: number; channels: number },
): DurationRow {
  return {
    filename,
    durationMs: roundMs(info.durationMs),
    sampleRate: info.sampleRate,
    channels: info.channels,
  };
}

function buildOutput(rows: readonly DurationRow[]): {
  rows: DurationRow[];
  outputHash: string;
  checksum: string;
} {
  const sorted = sortRows(rows);
  const totalDurationMs =
    Math.round(sorted.reduce((sum, entry) => sum + entry.durationMs, 0) * 10) / 10;
  return {
    rows: sorted,
    outputHash: hashJson(sorted),
    checksum: `files=${sorted.length},totalDurationMs=${totalDurationMs.toFixed(1)}`,
  };
}

async function baselineRows(files: readonly string[]): Promise<DurationRow[]> {
  const rows: DurationRow[] = [];
  for (const file of files) {
    const metadata = await extractMetadata(file, { fullParse: true });
    if (metadata.duration == null) {
      throw new Error(`${path.basename(file)}: baseline returned no duration`);
    }
    if (metadata.sampleRate == null || metadata.channels == null) {
      throw new Error(`${path.basename(file)}: baseline returned no sample rate/channels`);
    }
    rows.push(
      row(path.basename(file), {
        durationMs: metadata.duration * 1000,
        sampleRate: metadata.sampleRate,
        channels: metadata.channels,
      }),
    );
  }
  return sortRows(rows);
}

async function optimizedRows(files: readonly string[]): Promise<DurationRow[]> {
  const rows: DurationRow[] = [];
  for (const file of files) {
    const info = await extractDurationOptimized(file);
    rows.push(row(path.basename(file), info));
  }
  return sortRows(rows);
}

async function ffprobeRows(files: readonly string[]): Promise<DurationRow[]> {
  const rows: DurationRow[] = [];
  for (const file of files) {
    const info = probeDuration(file);
    rows.push(row(path.basename(file), info));
  }
  return sortRows(rows);
}

function accuracyNotes(
  rows: readonly DurationRow[],
  baseline: readonly DurationRow[],
): { notes: string[]; maxDeltaMs: number } {
  const byName = new Map(baseline.map((entry) => [entry.filename, entry]));
  const deltas: string[] = [];
  const mismatches: string[] = [];
  let maxDeltaMs = 0;

  for (const entry of rows) {
    const reference = byName.get(entry.filename);
    if (!reference) {
      mismatches.push(`${entry.filename}: missing baseline row`);
      continue;
    }
    const delta = Math.abs(entry.durationMs - reference.durationMs);
    maxDeltaMs = Math.max(maxDeltaMs, delta);
    deltas.push(`${entry.filename}=${delta.toFixed(1)}`);
    if (entry.sampleRate !== reference.sampleRate || entry.channels !== reference.channels) {
      mismatches.push(
        `${entry.filename}: ${entry.sampleRate}Hz/${entry.channels}ch vs ${reference.sampleRate}Hz/${reference.channels}ch`,
      );
    }
  }

  return {
    maxDeltaMs,
    notes: [
      `duration delta vs baseline (ms): ${deltas.join(", ")}; max=${maxDeltaMs.toFixed(1)}`,
      mismatches.length === 0
        ? "sampleRate/channels match baseline"
        : `sampleRate/channels differ: ${mismatches.join(", ")}`,
    ],
  };
}

function fixtureNotes(fixture: FixtureSet): string[] {
  const notes = [
    `${fixture.fileCount} deterministic fixtures, ${(fixture.bytes / (1024 * 1024)).toFixed(2)} MiB`,
    ...fixture.moov.map(
      (entry) =>
        `${entry.filename}: moov at ${entry.offset}/${entry.fileSize} bytes (${entry.percent.toFixed(2)}%)`,
    ),
    "no-Xing MP3 fixtures use libmp3lame VBR (-q:a 2 -write_xing 0); a CBR no-Xing file would make music-metadata report a bogus duration (4.08 s for the 5 min file) from the 32 KiB buffer and skip the full parse",
  ];
  return notes;
}

async function main(): Promise<void> {
  const args = parseArgs();
  const runs = Math.max(1, numberFlag(args, "runs", 5));
  const warmup = Math.max(0, numberFlag(args, "warmup", 1));
  const outDir = stringFlag(args, "out", resultsRoot());

  const fixture = await ensureFixtures();
  const fixtureInfo = { path: fixture.root, files: fixture.fileCount, bytes: fixture.bytes };
  const notes = fixtureNotes(fixture);

  const common = {
    benchmark: BENCHMARK,
    fixture: fixtureInfo,
    warmup,
    runs,
    subject: SUBJECT,
  } as const;

  console.log(
    `${BENCHMARK}: ${fixture.fileCount} files, ${(fixture.bytes / (1024 * 1024)).toFixed(2)} MiB at ${fixture.root}`,
  );
  for (const note of notes) console.log(`  ${note}`);

  let baselineReference: DurationRow[] = [];

  const baseline = await runMeasured(
    {
      ...common,
      language: "baseline",
      implementation: "extractMetadata(file, { fullParse: true })",
      role: "baseline",
      notes: [
        ...notes,
        "the 32 KiB header has no duration for every fixture, so production escalates to music-metadata parseFile over the whole file",
      ],
    },
    async () => {
      const rows = await baselineRows(fixture.files);
      baselineReference = rows;
      const output = buildOutput(rows);
      return { outputHash: output.outputHash, checksum: output.checksum };
    },
  );

  let optimizedMaxDelta = 0;
  const optimized = await runMeasured(
    {
      ...common,
      language: "optimized-scan",
      implementation: "ADTS frame count + MP4 mdhd box scan + MPEG frame count",
      role: "candidate",
      notes: [
        ...notes,
        "ADTS/MP3 scan frame headers without decoding audio; MP4 skips mdat and reads only moov",
      ],
    },
    async () => {
      const rows = await optimizedRows(fixture.files);
      const accuracy = accuracyNotes(rows, baselineReference);
      optimizedMaxDelta = accuracy.maxDeltaMs;
      const output = buildOutput(rows);
      return { outputHash: output.outputHash, checksum: output.checksum, notes: accuracy.notes };
    },
  );
  compareToBaseline(optimized, baseline);
  if (optimizedMaxDelta > 1) optimized.parity = "fail";

  const ffprobeAvailability = detectFfprobe();
  let ffprobe: BenchResult;
  if (!ffprobeAvailability.available) {
    ffprobe = unavailableResult({
      ...common,
      language: "ffprobe",
      implementation: "ffprobe -show_entries format=duration:stream=sample_rate,channels",
      baseline: baseline.language,
      reason: ffprobeAvailability.reason ?? "ffprobe is not available",
      notes: [...notes, "ffmpeg-static ships ffmpeg but no ffprobe binary", "install ffprobe on PATH to enable this arm"],
    });
  } else {
    let ffprobeMaxDelta = 0;
    ffprobe = await runMeasured(
      {
        ...common,
        language: "ffprobe",
        implementation: "ffprobe -show_entries format=duration:stream=sample_rate,channels",
        role: "candidate",
        notes: [...notes, ffprobeAvailability.version ?? "ffprobe"],
      },
      async () => {
        const rows = await ffprobeRows(fixture.files);
        const accuracy = accuracyNotes(rows, baselineReference);
        ffprobeMaxDelta = accuracy.maxDeltaMs;
        const output = buildOutput(rows);
        return { outputHash: output.outputHash, checksum: output.checksum, notes: accuracy.notes };
      },
    );
    compareToBaseline(ffprobe, baseline);
    if (ffprobeMaxDelta > 1) ffprobe.parity = "fail";
  }

  const results = [baseline, optimized, ffprobe];
  const written = await writeResults(outDir, results);

  console.log("");
  for (const result of results) {
    console.log(summaryLine(result));
    if (result.checksum) console.log(`  checksum ${result.checksum}`);
    if (result.outputHash) console.log(`  outputHash ${result.outputHash}`);
    for (const note of result.notes) {
      if (note.startsWith("duration delta") || note.startsWith("sampleRate/channels differ")) {
        console.log(`  ${note}`);
      }
    }
  }
  console.log(`\nwrote ${written.length} result files to ${outDir}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
