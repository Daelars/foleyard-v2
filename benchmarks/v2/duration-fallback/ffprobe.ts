/**
 * ffprobe arm: only used when an `ffprobe` binary is on PATH.
 * `ffmpeg-static` ships ffmpeg but no ffprobe, so this arm is often unavailable.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

import type { DurationInfo } from "./parsers";

export interface FfprobeAvailability {
  available: boolean;
  reason?: string;
  version?: string;
}

export function detectFfprobe(): FfprobeAvailability {
  const result = spawnSync("ffprobe", ["-version"], { encoding: "utf8", windowsHide: true });
  if (result.error) {
    const code = (result.error as NodeJS.ErrnoException).code ?? result.error.message;
    return { available: false, reason: `ffprobe not found on PATH (${code})` };
  }
  if (result.status !== 0) {
    return { available: false, reason: `ffprobe -version exited ${result.status}` };
  }
  const version = (result.stdout ?? "").split(/\r?\n/)[0]?.trim() || "ffprobe";
  return { available: true, version };
}

interface ProbePayload {
  format?: { duration?: string };
  streams?: Array<{
    codec_type?: string;
    sample_rate?: string;
    channels?: number;
    duration?: string;
  }>;
}

export function probeDuration(filePath: string): DurationInfo {
  const result = spawnSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_entries",
      "format=duration:stream=codec_type,sample_rate,channels,duration",
      filePath,
    ],
    { encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `ffprobe exited ${result.status} for ${path.basename(filePath)}: ${result.stderr || result.stdout}`,
    );
  }

  const payload = JSON.parse(result.stdout) as ProbePayload;
  const stream = payload.streams?.find((entry) => entry.codec_type === "audio");
  if (!stream) throw new Error(`${path.basename(filePath)}: ffprobe found no audio stream`);

  const durationSeconds = Number(payload.format?.duration ?? stream.duration);
  const sampleRate = Number(stream.sample_rate);
  const channels = stream.channels;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error(`${path.basename(filePath)}: ffprobe returned no duration`);
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !channels || channels <= 0) {
    throw new Error(`${path.basename(filePath)}: ffprobe returned no sample rate/channels`);
  }

  return { durationMs: durationSeconds * 1000, sampleRate, channels };
}
