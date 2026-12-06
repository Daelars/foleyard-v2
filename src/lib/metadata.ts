import { stat } from 'fs/promises';
import * as mm from 'music-metadata';
import * as path from 'path';

import { probeAudioFile, type ProbeResult } from './metadata-probe';
import { extractDurationFast } from './metadata-duration';

export interface AudioMetadata {
  filename: string;
  format: string | null;
  codec: string | null;
  duration: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  fileSize: number | null;
}

/**
 * Version of the extraction rules in this module.
 *
 * Bump it whenever a change here would produce a different value for a file
 * that is already indexed. The scanner compares this with the
 * `metadata_extraction_version` setting and re-reads every file once after a
 * bump, so an extractor fix also repairs rows written by the old rules instead
 * of leaving them stale forever (see `src/lib/scanner/run-scan.ts`).
 *
 * Version 3 reads WAV and MP3 headers with `metadata-probe.ts`. It is a bump,
 * not a silent speedup: parity against version 2 over the whole test library
 * (15,877 files) found two stored values that change, both because
 * music-metadata mis-parses the file and the probe reads it correctly —
 * - `SFX/Whooshes (MUS)/…/blockbuster-trailer… (SFX).wav`: a valid 8.408 s PCM
 *   file whose embedded `ID3 ` chunk makes the WaveParser stop before `data`
 *   (it hits an end-of-stream inside the tag), so version 2 stored `null`;
 * - `SFX/Head Shake Sound - SFX.mp3`: an MPEG-1 Layer III file whose `Info`
 *   header is followed by a re-sync inside the first frame, so version 2
 *   reported `MPEG 1 Layer 1`. ffmpeg decodes both as the probe reports.
 */
export const METADATA_EXTRACTION_VERSION = 3;

/**
 * music-metadata computes some durations from the file *size*: the WAV data
 * chunk is clamped to the bytes that actually follow it, and a CBR MP3
 * duration is `mpegSize / bitrate`. Both calculations read
 * `tokenizer.fileInfo.size`, so the tokenizer must know the real file length.
 * Parsing a truncated buffer instead reports the buffer length as the file
 * size, which is what turned a 4.6 MB, 96 kHz/24-bit stereo WAV into 0.0568 s
 * (the audio that fits in the old 32 KiB header window) and a large CBR MP3
 * into a couple of seconds.
 *
 * `parseFile` opens the file through a tokenizer that reports the stat size
 * and seeks instead of reading sequentially, so the header pass still touches
 * only the bytes the parser asks for (a WAV header is ~44 bytes; chunk
 * payloads are skipped, not read).
 */
function parseHeader(filePath: string) {
  return mm.parseFile(filePath, { duration: false, skipCovers: true });
}

function parseFull(filePath: string) {
  return mm.parseFile(filePath, { duration: true, skipCovers: true });
}

/** `Infinity`/`NaN` come out of corrupt headers; store "unknown" instead. */
function normalizeDuration(duration: number | undefined): number | null {
  if (duration == null || !Number.isFinite(duration) || duration < 0) {
    return null;
  }
  return duration;
}

function toAudioMetadata(
  metadata: mm.IAudioMetadata,
  filename: string,
  format: string | null,
  fileSize: number,
): AudioMetadata {
  return {
    filename,
    format,
    codec: metadata.format.codec ?? null,
    duration: normalizeDuration(metadata.format.duration),
    sampleRate: metadata.format.sampleRate ?? null,
    bitDepth: metadata.format.bitsPerSample ?? null,
    channels: metadata.format.numberOfChannels ?? null,
    fileSize,
  };
}

/**
 * Convert a header-probe hit, or `null` when the probe did not produce every
 * field the scanner requires. The requirements mirror `needsFullParse`: a
 * duration, a sample rate and a channel count always, plus a bit depth for the
 * formats whose duration is meaningless without one (music-metadata reports
 * the same fields for the fallback, so the result shape does not change).
 *
 * The probe reads the bytes, so a file whose container does not match its
 * extension (an ID3 tag in a `.wav`, say) is left to music-metadata, which
 * picks its parser from the extension and produces the values version 2
 * stored.
 */
function probeToAudioMetadata(
  probe: ProbeResult,
  filename: string,
  format: string | null,
  fileSize: number,
): AudioMetadata | null {
  if (!formatMatchesProbe(format, probe.container)) {
    return null;
  }
  if (probe.duration == null || !(probe.duration >= 0)) {
    return null;
  }
  if (probe.sampleRate == null || probe.channels == null) {
    return null;
  }
  if (format === 'wav' && probe.bitDepth == null) {
    return null;
  }

  return {
    filename,
    format,
    codec: probe.codec,
    duration: probe.duration,
    sampleRate: probe.sampleRate,
    bitDepth: probe.bitDepth,
    channels: probe.channels,
    fileSize,
  };
}

function formatMatchesProbe(format: string | null, container: ProbeResult['container']) {
  if (container === 'wav') return format === 'wav';
  // music-metadata's MPEG parser also reads .mp2/.m2a; the scanner only indexes
  // .mp3, and an ADTS .aac is not handled by the probe.
  return format === 'mp3';
}

/**
 * The header pass is deliberately allowed to leave fields out (`duration:
 * false` skips the full-file walk a VBR MP3 without an Xing header needs), so
 * missing required fields escalate to a full parse in the same job.
 */
function needsFullParse(metadata: mm.IAudioMetadata, format: string | null) {
  if (normalizeDuration(metadata.format.duration) == null) {
    return true;
  }

  if (metadata.format.sampleRate == null || metadata.format.numberOfChannels == null) {
    return true;
  }

  return ['wav', 'flac', 'aiff'].includes(format ?? '') && metadata.format.bitsPerSample == null;
}

export async function extractMetadata(
  filePath: string,
  options?: {
    fileSize?: number;
    filename?: string;
    format?: string | null;
    fullParse?: boolean;
  },
): Promise<AudioMetadata> {
  const fileSize = options?.fileSize ?? (await stat(filePath)).size;
  const filename = options?.filename ?? path.basename(filePath);
  const derivedFormat = path.extname(filePath).toLowerCase().slice(1) || null;
  const ext = options?.format ?? derivedFormat;
  const fullParse = options?.fullParse ?? true;

  // The header probe answers the common formats in a handful of syscalls.
  // Anything it does not fully understand falls through to music-metadata
  // with exactly the rules version 2 used, so unknown formats, compressed WAV
  // and VBR MP3 without a frame count keep their existing values.
  if (ext === 'wav' || ext === 'mp3') {
    const probe = probeAudioFile(filePath, fileSize);
    if (probe) {
      const probed = probeToAudioMetadata(probe, filename, ext, fileSize);
      if (probed) return probed;
    }
  }

  try {
    const headerMetadata = await parseHeader(filePath);

    if (!fullParse || !needsFullParse(headerMetadata, ext)) {
      return toAudioMetadata(headerMetadata, filename, ext, fileSize);
    }

    // MP3 only. The fast reader is parity-checked against `metadata-probe.ts`
    // (Xing and CBR fixtures) and against music-metadata's full parse (VBR
    // without a frame count), so it returns the value the probe or the full
    // parse already produces. `.aac` and `.m4a` fast readers were dropped when
    // this branch merged: the probe has no reader for those containers, so
    // parity could not be demonstrated and they would add a second rule.
    if (ext === 'mp3') {
      try {
        const fastDuration = await extractDurationFast(filePath);
        if (fastDuration !== null) {
          return {
            ...toAudioMetadata(headerMetadata, filename, ext, fileSize),
            duration: fastDuration.durationMs / 1000,
            sampleRate: fastDuration.sampleRate,
            channels: fastDuration.channels,
          };
        }
      } catch {
        // Malformed for the fast reader: fall through to the full parse.
      }
    }

    const fullMetadata = await parseFull(filePath);
    return toAudioMetadata(fullMetadata, filename, ext, fileSize);
  } catch (error) {
    if (fullParse) {
      const fullMetadata = await parseFull(filePath);
      return toAudioMetadata(fullMetadata, filename, ext, fileSize);
    }
    throw error;
  }
}
