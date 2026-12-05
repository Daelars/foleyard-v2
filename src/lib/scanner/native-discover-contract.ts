import { createHash } from "node:crypto";

/**
 * Shared contract for native discovery. The Rust sidecar, the Node adapter and
 * the parity tests all speak this shape. Keep it free of filesystem or process
 * access: it is safe to import from tests and from the browser-adjacent bundle
 * (only `node:crypto` is used, in the hash helper).
 */

export type NativeDiscoverMode = "off" | "shadow" | "on";

export type NativeDiscoverRecord =
  | { kind: "file"; relPath: string; size: number; mtimeMs: number }
  /** The file was discovered but its metadata could not be read. */
  | { kind: "seen"; relPath: string };

export type NativeWalkErrorScope = "dir" | "root" | "entry";

export type NativeWalkError = {
  scope: NativeWalkErrorScope;
  /** Root-relative path, `/` separators. Empty for `root`. */
  relPath: string;
  /** Node-style code such as EACCES, ENOENT, UNKNOWN. */
  code: string;
  message: string;
};

export type NativeDiscoverHeader = {
  protocol: number;
  program: string;
  version: string;
  buildId: string;
  root: string;
  order: "walk" | "sorted";
  maxDepth: number;
};

export type NativeDiscoverSummary = {
  status: "ok" | "partial" | "failed";
  records: number;
  statErrors: number;
  walkErrors: number;
  dirErrors: number;
  truncated: boolean;
};

export type NativeDiscoverBatch = { records: NativeDiscoverRecord[] };

export type NativeDiscoverStreamOptions = {
  batchSize?: number;
  maxDepth?: number;
  /** Lowercase extensions without dots, from SUPPORTED_AUDIO_EXTENSIONS. */
  extensions: readonly string[];
  onWalkError?: (error: NativeWalkError) => void;
  headerTimeoutMs?: number;
};

export interface NativeDiscoverSource {
  /**
   * Spawns one sidecar per root. Yields batches of `R`/`S` records in walk
   * order and returns the `Z` summary. Throws NativeDiscoverError on transport
   * or protocol failure.
   */
  stream(
    root: string,
    options: NativeDiscoverStreamOptions,
  ): AsyncGenerator<NativeDiscoverBatch, NativeDiscoverSummary, void>;
}

export interface NativeDiscoverController {
  readonly mode: NativeDiscoverMode;
  /** True when the flag, binary, platform and root all allow native use. */
  enabledFor(root: string): boolean;
  /** Permanently disable native discovery for this process. */
  disable(reason: string): void;
  stream(
    root: string,
    options: NativeDiscoverStreamOptions,
  ): AsyncGenerator<NativeDiscoverBatch, NativeDiscoverSummary, void>;
}

/**
 * `FOLEYARD_NATIVE_DISCOVER = 0 | shadow | 1`, read once per process.
 * Anything unrecognised is off: the safe default.
 */
export function readNativeDiscoverMode(
  env: NodeJS.ProcessEnv = process.env,
): NativeDiscoverMode {
  const value = (env.FOLEYARD_NATIVE_DISCOVER ?? "").trim().toLowerCase();
  if (value === "1" || value === "on" || value === "true") return "on";
  if (value === "shadow") return "shadow";
  return "off";
}

/**
 * UNC roots always stay on the Node walker. Extended-length local paths
 * (`\\?\C:\...`) are not UNC and may use native discovery.
 */
export function isUncRoot(root: string): boolean {
  if (/^\\\\\?\\UNC\\/i.test(root)) return true;
  if (/^\\\\[?.]\\/.test(root)) return false;
  return /^\\\\/.test(root) || /^\/\//.test(root);
}

/** Reverse the sidecar's single-pass percent escaping. */
export function unescapeNativeField(value: string): string {
  let result = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "%" && index + 2 < value.length) {
      const code = value.slice(index + 1, index + 3);
      if (code === "25") {
        result += "%";
        index += 2;
        continue;
      }
      if (code === "09") {
        result += "\t";
        index += 2;
        continue;
      }
      if (code === "0A") {
        result += "\n";
        index += 2;
        continue;
      }
      if (code === "0D") {
        result += "\r";
        index += 2;
        continue;
      }
    }
    result += char;
  }
  return result;
}

/**
 * Canonical hash used by parity/shadow comparisons. Sorting uses the same JS
 * `<` comparator production uses (UTF-16 code units). Stat-failed records are
 * included as `S\t<rel>` so a lost/permission-denied file cannot hide.
 */
export function canonicalNativeRecordsHash(
  records: readonly NativeDiscoverRecord[],
): string {
  const rows = [...records]
    .sort((a, b) =>
      a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0,
    )
    .map((record) =>
      record.kind === "file"
        ? `${record.relPath}\t${record.size}\t${record.mtimeMs}`
        : `S\t${record.relPath}`,
    );
  return createHash("sha256").update(rows.join("\n")).digest("hex");
}

export function sortNativeRecords(
  records: readonly NativeDiscoverRecord[],
): NativeDiscoverRecord[] {
  return [...records].sort((a, b) =>
    a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0,
  );
}
