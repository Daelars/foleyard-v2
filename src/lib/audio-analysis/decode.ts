import { spawn } from "node:child_process";

import { resolveFfmpegExecutable } from "./ffmpeg";
import { createPcmCollector } from "./pcm-stream";

export type DecodeOptions = {
  /** Output channel count. Defaults to 1. */
  channels?: number;
  /** Output sample rate in Hz. Defaults to 48 kHz. */
  sampleRate?: number;
  /** Hard stop for a stuck decoder. Defaults to five minutes. */
  timeoutMs?: number;
};

/**
 * Decode a Library file to de-interleaved float samples with ffmpeg.
 *
 * Analysis needs the real channel count and a known rate: CLAP wants mono
 * 48 kHz, while waveform-independent inspection wants stereo 48 kHz. Files
 * ffmpeg cannot open fail with a reason naming the file instead of stalling
 * the job.
 *
 * Samples stream straight from the decoder into one growing interleaved
 * store (see `pcm-stream.ts`) rather than being held as pipe chunks and
 * `Buffer.concat`-ed, so peak memory is about one copy plus the result
 * instead of three times the decoded size.
 */
export async function decodeToFloat32Channels(
  filePath: string,
  options: DecodeOptions = {},
): Promise<Float32Array[]> {
  const channelCount = options.channels ?? 1;
  const sampleRate = options.sampleRate ?? 48_000;
  if (!Number.isInteger(channelCount) || channelCount < 1) {
    throw new Error("Channel count must be a positive integer");
  }
  if (!Number.isInteger(sampleRate) || sampleRate < 1) {
    throw new Error("Sample rate must be a positive integer");
  }

  const executable = resolveFfmpegExecutable();
  const decoder = spawn(
    executable,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      "-protocol_whitelist",
      "file,pipe",
      "-threads",
      "1",
      "-i",
      filePath,
      "-map",
      "0:a:0",
      "-vn",
      "-sn",
      "-dn",
      "-ac",
      String(channelCount),
      "-ar",
      String(sampleRate),
      "-threads",
      "1",
      "-f",
      "f32le",
      "-acodec",
      "pcm_f32le",
      "pipe:1",
    ],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
  );
  const exited = new Promise<{ code: number | null; error?: Error }>((resolve) => {
    decoder.once("error", (error) => resolve({ code: null, error }));
    decoder.once("close", (code) => resolve({ code }));
  });
  const timeout = setTimeout(() => decoder.kill(), options.timeoutMs ?? 300_000);
  timeout.unref();

  const collector = createPcmCollector(channelCount);
  try {
    for await (const chunk of decoder.stdout) {
      collector.push(chunk as Buffer);
    }
    const result = await exited;
    if (result.error) throw result.error;
    if (result.code !== 0) {
      throw new Error(`Could not decode ${filePath} for analysis (ffmpeg exited ${result.code})`);
    }
    const channels = collector.toChannels();
    if (channels.length === 0) {
      throw new Error(`Could not decode ${filePath} for analysis (no audio)`);
    }
    return channels;
  } finally {
    clearTimeout(timeout);
    if (decoder.exitCode === null) decoder.kill();
    await exited;
  }
}

/** Decode to mono 48 kHz float samples for inference (#195). */
export async function decodeToMono48k(filePath: string): Promise<Float32Array> {
  const [mono] = await decodeToFloat32Channels(filePath, {
    channels: 1,
    sampleRate: 48_000,
  });
  return mono!;
}

/** Decode to stereo 48 kHz float samples. */
export async function decodeToStereo48k(filePath: string): Promise<Float32Array[]> {
  return decodeToFloat32Channels(filePath, { channels: 2, sampleRate: 48_000 });
}
