import { spawn } from "node:child_process";

import { resolveFfmpegExecutable } from "./ffmpeg";

/**
 * EBU R128 / ITU-R BS.1770 measurement for Library audio, run by the FFmpeg
 * that already ships with the app.
 *
 * Measurement used to be a hand-written TypeScript DSP pass over the whole
 * decoded file: one 60-minute MP3 cost about 70 s of the server's CPU, peaked
 * near 4 GB of RSS, and blocked its event loop for the length of the
 * measurement. FFmpeg's `ebur128` filter is the same standard, natively
 * implemented and streaming, so it measures the same numbers without decoding
 * into JavaScript at all.
 *
 * The chain mirrors the decode convention the old implementation relied on:
 * every file is resampled to stereo at {@link ANALYSIS_SAMPLE_RATE} first, so
 * the K-weighting coefficients are the fixed 48 kHz set and stereo summation
 * is the standard two-channel sum.
 *
 * Two details make FFmpeg's summary match the old numbers rather than only
 * approximating them:
 *
 * - `apad` guarantees at least one 400 ms gating block. BS.1770 measures
 *   complete blocks only, so a 200 ms one-shot would otherwise report "no
 *   loudness". Padding with silence instead of measuring the signal over its
 *   own length would read low by `10*log10(block/samples)`, so that factor is
 *   added back for short files (see {@link correctedIntegrated}).
 * - `astats` runs before `apad`, so it reports the real sample count and the
 *   real sample peak. `ebur128` supplies the true peak and loudness.
 *
 * Known differences from the retired TypeScript implementation, both inside
 * the tolerances this module is tested against:
 *
 * - True peak comes from FFmpeg's 4x polyphase interpolator (the BS.1770
 *   method) instead of a 16-tap cubic estimate, so clipped material can read
 *   up to a few tenths of a dB higher.
 * - A file shorter than one gating block whose level is below the -70 LUFS
 *   absolute gate reports no loudness. The old code measured such a file over
 *   its own length and reported the value, but a signal that quiet is not
 *   audible and the difference only spans the few dB the padding dilutes.
 */

/** Bumped when the measurement changes; invalidates cached rows. */
export const ANALYZER_VERSION = 2;

/** Analysis always measures this rate so the standard coefficients apply. */
export const ANALYSIS_SAMPLE_RATE = 48_000;

/** EBU R128 gating block length. */
export const R128_BLOCK_SECONDS = 0.4;

/** Absolute gate: blocks quieter than this never contribute. */
export const R128_ABSOLUTE_GATE_LUFS = -70;

const ANALYSIS_BLOCK_SAMPLES = Math.round(R128_BLOCK_SECONDS * ANALYSIS_SAMPLE_RATE);

export type LoudnessMeasurement = {
  samplePeakDb: number | null;
  truePeakDb: number | null;
  integratedLufs: number | null;
  durationSeconds: number;
};

export type FileLoudnessMeasurement = LoudnessMeasurement & {
  /**
   * EBU Tech 3342 loudness range, in LU. Parsed from the same summary but not
   * persisted yet: no column or UI reads it.
   */
  loudnessRangeLu: number | null;
};

export type FileLoudnessOptions = {
  /** Hard stop for a stuck decoder. Defaults to five minutes. */
  timeoutMs?: number;
};

/**
 * Keep the last stretch of stderr: FFmpeg writes its summary at shutdown, and
 * an unbounded buffer would grow with decoder warnings on a long file.
 */
const STDERR_LIMIT = 256 * 1024;

function analyseArguments(filePath: string): string[] {
  const chain = [
    // Same input convention as the retired decode-then-measure path.
    `aformat=sample_fmts=flt:sample_rates=${ANALYSIS_SAMPLE_RATE}:channel_layouts=stereo`,
    "astats=measure_perchannel=none:measure_overall=Peak_level+Number_of_samples",
    `apad=whole_dur=${R128_BLOCK_SECONDS}`,
    "ebur128=peak=true:framelog=quiet:metadata=0",
  ].join(",");

  return [
    "-hide_banner",
    "-nostdin",
    "-nostats",
    "-loglevel",
    "info",
    "-threads",
    "1",
    "-i",
    filePath,
    "-map",
    "0:a:0",
    "-vn",
    "-sn",
    "-dn",
    "-af",
    chain,
    "-threads",
    "1",
    "-f",
    "null",
    "-",
  ];
}

function parseNumber(raw: string | undefined): number | null {
  if (raw == null) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export type FfmpegLoudnessReport = {
  /** Integrated loudness in LUFS, or null when no gating block qualified. */
  integratedLufs: number | null;
  loudnessRangeLu: number | null;
  truePeakDb: number | null;
  samplePeakDb: number | null;
  /** Decoded samples per channel, before the `apad` block fill. */
  sampleCount: number;
};

/**
 * Read the `ebur128` summary and the `astats` tail out of FFmpeg's stderr.
 *
 * Extracted from {@link measureFileLoudness} so the parsing can be tested
 * against recorded output without spawning a decoder.
 */
export function parseLoudnessReport(stderr: string): FfmpegLoudnessReport {
  const integratedMatch = stderr.match(
    /Integrated loudness:\s*\n\s*I:\s*(-?inf|-?[0-9.]+) LUFS\s*\n\s*Threshold:\s*(-?inf|-?[0-9.]+) LUFS/,
  );
  if (!integratedMatch) {
    throw new Error("FFmpeg reported no loudness summary");
  }
  const integratedValue = parseNumber(integratedMatch[1]);
  const integratedThreshold = parseNumber(integratedMatch[2]);
  // libebur128 leaves both fields at zero when no block passed the absolute
  // gate; a real measurement always has a negative threshold.
  const hasBlocks =
    integratedValue != null && integratedThreshold != null && integratedThreshold < 0;

  const rangeMatch = stderr.match(/LRA:\s*(-?inf|-?[0-9.]+) LU\b/);
  const truePeakMatch = stderr.match(/True peak:\s*\n\s*Peak:\s*(-?inf|-?[0-9.]+) dBFS/);

  const samplePeaks = [...stderr.matchAll(/Peak level dB:\s*(-?inf|-?[0-9.]+)/g)].map(
    (match) => parseNumber(match[1]),
  );
  let samplePeakDb: number | null = null;
  for (const peak of samplePeaks) {
    if (peak != null && (samplePeakDb == null || peak > samplePeakDb)) samplePeakDb = peak;
  }

  const sampleCounts = [...stderr.matchAll(/Number of samples:\s*(\d+)/g)].map((match) =>
    Number(match[1]),
  );
  const sampleCount = sampleCounts.length > 0 ? Math.max(...sampleCounts) : 0;

  return {
    integratedLufs: hasBlocks ? integratedValue : null,
    loudnessRangeLu: parseNumber(rangeMatch?.[1]),
    truePeakDb: parseNumber(truePeakMatch?.[1]),
    samplePeakDb,
    sampleCount,
  };
}

/**
 * Undo the `apad` dilution for a file shorter than one gating block.
 *
 * The block energy is the sum of squares over `blockSamples`; the retired
 * implementation divided the same sum by the file's own sample count, so the
 * padding reads low by exactly this factor.
 */
function correctedIntegrated(
  report: FfmpegLoudnessReport,
  blockSamples: number,
): number | null {
  const { integratedLufs, sampleCount } = report;
  if (integratedLufs == null) return null;
  if (sampleCount <= 0) return null;
  if (sampleCount >= blockSamples) return integratedLufs;
  const value = integratedLufs + 10 * Math.log10(blockSamples / sampleCount);
  // A sub-block file is measured over its own length, so the absolute gate is
  // applied to the corrected level rather than to the diluted block.
  return value >= R128_ABSOLUTE_GATE_LUFS ? value : null;
}

/**
 * Measure sample peak, true peak and gated integrated loudness of a Library
 * file. Runs one streaming FFmpeg process: memory stays flat regardless of
 * file length, and nothing but the summary parsing touches the event loop.
 */
export async function measureFileLoudness(
  filePath: string,
  options: FileLoudnessOptions = {},
): Promise<FileLoudnessMeasurement> {
  const executable = resolveFfmpegExecutable();
  const decoder = spawn(executable, analyseArguments(filePath), {
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
  });

  let stderr = "";
  decoder.stderr?.setEncoding("utf8");
  decoder.stderr?.on("data", (chunk: string) => {
    stderr += chunk;
    if (stderr.length > STDERR_LIMIT) stderr = stderr.slice(-STDERR_LIMIT);
  });

  const exited = new Promise<{ code: number | null; error?: Error }>((resolve) => {
    decoder.once("error", (error) => resolve({ code: null, error }));
    decoder.once("close", (code) => resolve({ code }));
  });
  const timeout = setTimeout(() => decoder.kill(), options.timeoutMs ?? 300_000);
  timeout.unref();

  try {
    const result = await exited;
    if (result.error) throw result.error;
    if (result.code !== 0) {
      throw new Error(
        `Could not decode ${filePath} for analysis (ffmpeg exited ${result.code})`,
      );
    }

    const report = parseLoudnessReport(stderr);
    if (report.sampleCount <= 0) {
      throw new Error(`Could not decode ${filePath} for analysis (no audio)`);
    }

    return {
      samplePeakDb: report.samplePeakDb,
      truePeakDb: report.truePeakDb,
      integratedLufs: correctedIntegrated(report, ANALYSIS_BLOCK_SAMPLES),
      durationSeconds: report.sampleCount / ANALYSIS_SAMPLE_RATE,
      loudnessRangeLu: report.loudnessRangeLu,
    };
  } finally {
    clearTimeout(timeout);
    if (decoder.exitCode === null) decoder.kill();
    await exited;
  }
}
