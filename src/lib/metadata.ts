import { stat } from 'fs/promises';
import * as mm from 'music-metadata';
import * as path from 'path';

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
 */
export const METADATA_EXTRACTION_VERSION = 2;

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

  try {
    const headerMetadata = await parseHeader(filePath);

    if (!fullParse || !needsFullParse(headerMetadata, ext)) {
      return toAudioMetadata(headerMetadata, filename, ext, fileSize);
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
