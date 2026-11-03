import ffmpegPath from "ffmpeg-static";

/**
 * Resolve the shipped FFmpeg binary.
 *
 * `ffmpeg-static` resolves to a path inside the app bundle; in a packaged
 * Electron app that path sits under `app.asar`, which cannot hold executables,
 * so `electron-builder.yml` unpacks the package and the path has to be
 * rewritten to `app.asar.unpacked`.
 */
export function resolveFfmpegExecutable(): string {
  if (!ffmpegPath) throw new Error("Audio decoding is unavailable on this platform");
  return ffmpegPath.replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
}
