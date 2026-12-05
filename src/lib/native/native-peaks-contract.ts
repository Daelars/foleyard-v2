/**
 * Shared contract for the native peaks sidecar.
 *
 * Keep this file free of filesystem and process imports: it is safe to import
 * from tests and from browser-adjacent code (the log/writer adapter lives in
 * `native-peaks.ts`).
 */

export type NativePeaksMode = "off" | "shadow" | "on";

export const NATIVE_PEAKS_PROTOCOL = 1;

/** Neutral peaks shape, matching `WaveformPeaks` in waveform-generator. */
export type NativePeaksResult = { peaks: number[]; supported: boolean };

/**
 * `FOLEYARD_NATIVE_PEAKS = 0 | shadow | 1`, read once per controller/process.
 * Anything unrecognised is off: the safe default.
 */
export function readNativePeaksMode(
  env: NodeJS.ProcessEnv = process.env,
): NativePeaksMode {
  const value = (env.FOLEYARD_NATIVE_PEAKS ?? "").trim().toLowerCase();
  if (value === "1" || value === "on" || value === "true") return "on";
  if (value === "shadow") return "shadow";
  return "off";
}

/** First line emitted by the sidecar on startup. */
export type NativePeaksProtocolHeader = {
  kind: "header";
  protocol: number;
  program: string;
  version?: string;
};

/** One JSON request line written to the sidecar's stdin. */
export type NativePeaksProtocolRequest = {
  id: number;
  method: "peaks";
  path: string;
};

/** One JSON response line read from the sidecar's stdout. */
export type NativePeaksProtocolResponse = {
  id: number;
  ok: boolean;
  supported?: boolean;
  peaks?: number[];
  error?: string;
};

export type NativePeaksHeader = NativePeaksProtocolHeader;
export type NativePeaksRequest = NativePeaksProtocolRequest;
export type NativePeaksResponse = NativePeaksProtocolResponse;
