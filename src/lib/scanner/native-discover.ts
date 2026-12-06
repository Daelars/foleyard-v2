import path from "node:path";
import { performance } from "node:perf_hooks";

import { SUPPORTED_AUDIO_EXTENSIONS } from "@yard-core";

import {
  isUncRoot,
  readNativeDiscoverMode,
  unescapeNativeField,
  type NativeDiscoverBatch,
  type NativeDiscoverController,
  type NativeDiscoverHeader,
  type NativeDiscoverMode,
  type NativeDiscoverRecord,
  type NativeDiscoverSource,
  type NativeDiscoverStreamOptions,
  type NativeDiscoverSummary,
  type NativeWalkError,
  type NativeWalkErrorScope,
} from "./native-discover-contract";
import {
  SidecarProcess,
  resolveSidecarBinary,
  type SidecarHandle,
  type SidecarResolvedBinary,
  type SidecarSpawnOptions,
} from "../native/sidecar";

export const NATIVE_DISCOVER_PROTOCOL = 1;
const DEFAULT_HEADER_TIMEOUT_MS = 10_000;
const DEFAULT_BATCH_SIZE = 500;
const POST_SUMMARY_EXIT_TIMEOUT_MS = 10_000;
const SIDECAR_FILE_NAME = "foleyard-discover.exe";
const SIDECAR_DEV_DIR = "native/bin/win32-x64";

export type NativeDiscoverErrorPhase = "startup" | "protocol" | "crash" | "root";

export class NativeDiscoverError extends Error {
  readonly phase: NativeDiscoverErrorPhase;
  readonly code: string;

  constructor(
    phase: NativeDiscoverErrorPhase,
    code: string,
    message: string,
    cause?: unknown,
  ) {
    super(message);
    this.name = "NativeDiscoverError";
    this.phase = phase;
    this.code = code;
    if (cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = cause;
    }
  }
}

/** Timing the adapter attaches to the returned summary for the scan log. */
export type NativeDiscoverSummaryWithTimings = NativeDiscoverSummary & {
  nativeMs?: number;
  parseMs?: number;
};

export interface NativeDiscoverSourceRuntime extends NativeDiscoverSource {
  readonly available: boolean;
  readonly binaryPath: string | null;
  readonly binarySource: SidecarResolvedBinary["source"] | null;
}

/** A resolver may return the full descriptor or just a path. */
export type NativeBinaryResolver = () =>
  | SidecarResolvedBinary
  | string
  | null;

export type NativeDiscoverSourceDeps = {
  resolveBinary?: NativeBinaryResolver;
  spawn?: (options: SidecarSpawnOptions) => SidecarHandle | Promise<SidecarHandle>;
  log?: (line: string) => void;
};

export type NativeDiscoverControllerRuntime = NativeDiscoverController & {
  readonly available: boolean;
  readonly disabledReason: string | null;
  readonly binaryPath: string | null;
  log(line: string): void;
};

export type NativeDiscoverControllerDeps = {
  env?: NodeJS.ProcessEnv;
  source?: NativeDiscoverSourceRuntime;
  resolveBinary?: NativeBinaryResolver;
  spawn?: (options: SidecarSpawnOptions) => SidecarHandle | Promise<SidecarHandle>;
  log?: (line: string) => void;
  /** Testable platform gate; defaults to the running process. */
  platform?: string;
  arch?: string;
};

const SIZE_PATTERN = /^\d+$/;
const SIGNED_INTEGER_PATTERN = /^-?\d+$/;

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => Error,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(onTimeout()), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function parseSafeInteger(
  value: string,
  field: string,
  options?: { signed?: boolean },
): number {
  const pattern = options?.signed ? SIGNED_INTEGER_PATTERN : SIZE_PATTERN;
  if (!pattern.test(value)) {
    throw new Error(`Invalid ${field}: ${JSON.stringify(value)}`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Out-of-range ${field}: ${value}`);
  }
  return parsed;
}

function splitFields(line: string, expected: number, prefix: string): string[] {
  const fields = line.split("\t");
  if (fields.length !== expected || fields[0] !== prefix) {
    throw new Error(
      `Malformed ${prefix} line (expected ${expected} fields, got ${fields.length})`,
    );
  }
  return fields;
}

/**
 * Reject wire paths that could escape the root before reconstructing the
 * absolute path. `path.join` is safe only after these checks; `..` is never
 * resolved away on the wire path.
 */
function resolveRecordPath(root: string, relPath: string): string {
  if (relPath.length === 0) {
    throw new Error("Empty record path");
  }
  if (relPath.includes("\0") || relPath.includes("\\")) {
    throw new Error(`Illegal path character in ${JSON.stringify(relPath)}`);
  }
  if (
    relPath.startsWith("/") ||
    path.isAbsolute(relPath) ||
    /^[A-Za-z]:/.test(relPath)
  ) {
    throw new Error(`Absolute record path ${JSON.stringify(relPath)}`);
  }

  const segments = relPath.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "..")) {
    throw new Error(`Illegal path segment in ${JSON.stringify(relPath)}`);
  }

  const candidate = path.resolve(path.join(root, ...segments));
  const rootResolved = path.resolve(root);
  const prefix = rootResolved.endsWith(path.sep)
    ? rootResolved
    : `${rootResolved}${path.sep}`;
  const inside =
    process.platform === "win32"
      ? candidate.toLowerCase().startsWith(prefix.toLowerCase())
      : candidate.startsWith(prefix);
  if (!inside) {
    throw new Error(`Record path escapes root: ${JSON.stringify(relPath)}`);
  }
  return candidate;
}

function parseHeader(line: string): NativeDiscoverHeader {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    throw new NativeDiscoverError(
      "startup",
      "header_invalid",
      "Sidecar header is not valid JSON",
      error,
    );
  }
  if (value === null || typeof value !== "object") {
    throw new NativeDiscoverError(
      "startup",
      "header_invalid",
      "Sidecar header is not an object",
    );
  }
  const header = value as Record<string, unknown>;
  if (header.kind !== "header") {
    throw new NativeDiscoverError(
      "startup",
      "header_invalid",
      `Unexpected first line kind: ${String(header.kind)}`,
    );
  }
  if (header.protocol !== NATIVE_DISCOVER_PROTOCOL) {
    throw new NativeDiscoverError(
      "startup",
      "protocol_mismatch",
      `Unsupported sidecar protocol ${String(header.protocol)}`,
    );
  }
  return {
    protocol: NATIVE_DISCOVER_PROTOCOL,
    program: typeof header.program === "string" ? header.program : "",
    version: typeof header.version === "string" ? header.version : "",
    buildId: typeof header.buildId === "string" ? header.buildId : "",
    root: typeof header.root === "string" ? header.root : "",
    order: header.order === "sorted" ? "sorted" : "walk",
    maxDepth:
      typeof header.maxDepth === "number" && Number.isFinite(header.maxDepth)
        ? header.maxDepth
        : 0,
  };
}

function walkErrorScope(value: string): NativeWalkErrorScope {
  if (value === "dir" || value === "entry" || value === "root") {
    return value;
  }
  throw new Error(`Unknown walk error scope ${JSON.stringify(value)}`);
}

function parseZLine(fields: string[]): NativeDiscoverSummary {
  const status = fields[1];
  if (status !== "ok" && status !== "partial" && status !== "failed") {
    throw new Error(`Invalid Z status ${JSON.stringify(status)}`);
  }
  const records = parseSafeInteger(fields[2], "Z records");
  const statErrors = parseSafeInteger(fields[3], "Z statErrors");
  const walkErrors = parseSafeInteger(fields[4], "Z walkErrors");
  const dirErrors = parseSafeInteger(fields[5], "Z dirErrors");
  const truncatedValue = fields[6];
  if (truncatedValue !== "0" && truncatedValue !== "1") {
    throw new Error(`Invalid Z truncated ${JSON.stringify(truncatedValue)}`);
  }
  return {
    status,
    records,
    statErrors,
    walkErrors,
    dirErrors,
    truncated: truncatedValue === "1",
  };
}

/**
 * One sidecar process per root. The source validates and normalizes protocol
 * output; DB reconciliation stays in `discovery.ts`.
 */
export function createNativeDiscoverSource(
  deps: NativeDiscoverSourceDeps = {},
): NativeDiscoverSourceRuntime {
  const spawnSidecar =
    deps.spawn ??
    ((options: SidecarSpawnOptions) => SidecarProcess.spawn(options));
  const resolveBinary =
    deps.resolveBinary ??
    (() =>
      resolveSidecarBinary({
        overrideEnvVar: "FOLEYARD_NATIVE_DISCOVER_PATH",
        fileName: SIDECAR_FILE_NAME,
        devRelativeDir: SIDECAR_DEV_DIR,
      }));

  let resolved: SidecarResolvedBinary | null | undefined;

  const resolveOnce = (): SidecarResolvedBinary | null => {
    if (resolved === undefined) {
      const value = resolveBinary();
      resolved =
        typeof value === "string"
          ? { path: value, source: "env" }
          : value;
    }
    return resolved;
  };

  return {
    get available() {
      return resolveOnce() !== null;
    },
    get binaryPath() {
      return resolveOnce()?.path ?? null;
    },
    get binarySource() {
      return resolveOnce()?.source ?? null;
    },

    async *stream(
      root: string,
      options: NativeDiscoverStreamOptions,
    ): AsyncGenerator<NativeDiscoverBatch, NativeDiscoverSummary, void> {
      const binary = resolveOnce();
      if (!binary) {
        throw new NativeDiscoverError(
          "startup",
          "missing_binary",
          "Native discovery sidecar is not available",
        );
      }

      const batchSize = Math.max(
        1,
        Math.floor(options.batchSize ?? DEFAULT_BATCH_SIZE),
      );
      const maxDepth = Math.max(0, Math.floor(options.maxDepth ?? 128));
      const headerTimeoutMs = options.headerTimeoutMs ?? DEFAULT_HEADER_TIMEOUT_MS;
      const spawnStart = performance.now();

      let handle: SidecarHandle;
      try {
        handle = await spawnSidecar({
          binaryPath: binary.path,
          args: [
            "--protocol",
            String(NATIVE_DISCOVER_PROTOCOL),
            "--root",
            root,
            "--max-depth",
            String(maxDepth),
            "--extensions",
            options.extensions.join(","),
          ],
        });
      } catch (error) {
        throw new NativeDiscoverError(
          "startup",
          "spawn_failed",
          `Could not spawn native discovery sidecar: ${error instanceof Error ? error.message : String(error)}`,
          error,
        );
      }

      const iterator = handle.lines()[Symbol.asyncIterator]();
      let sawRecord = false;
      let sawZ = false;
      let pending: NativeDiscoverRecord[] = [];
      let observedRecords = 0;
      let observedStatErrors = 0;
      let observedWalkErrors = 0;
      let observedDirErrors = 0;
      let parseMs = 0;
      let summary: NativeDiscoverSummary | null = null;

      const release = () => {
        handle.closeStdin();
        handle.kill();
      };

      const fail = (
        preferred: "protocol" | "crash",
        code: string,
        message: string,
        cause?: unknown,
      ): NativeDiscoverError => {
        const phase: NativeDiscoverErrorPhase = sawRecord
          ? preferred
          : "startup";
        const stderr = handle.stderrTail().trim();
        return new NativeDiscoverError(
          phase,
          code,
          stderr ? `${message} (stderr: ${stderr})` : message,
          cause,
        );
      };

      try {
        let first: IteratorResult<string, void>;
        try {
          first = await withTimeout(
            iterator.next(),
            headerTimeoutMs,
            () =>
              new NativeDiscoverError(
                "startup",
                "header_timeout",
                `Sidecar did not emit a header within ${headerTimeoutMs}ms`,
              ),
          );
        } catch (error) {
          if (error instanceof NativeDiscoverError) throw error;
          throw new NativeDiscoverError(
            "startup",
            "header_failed",
            "Sidecar failed before emitting a header",
            error,
          );
        }
        if (first.done) {
          const stderr = handle.stderrTail().trim();
          throw new NativeDiscoverError(
            "startup",
            "no_header",
            stderr
              ? `Sidecar exited before emitting a header (stderr: ${stderr})`
              : "Sidecar exited before emitting a header",
          );
        }

        parseHeader(first.value);

        for (;;) {
          let step: IteratorResult<string, void>;
          try {
            step = await iterator.next();
          } catch (error) {
            throw fail(
              "crash",
              "stream_error",
              "Sidecar stdout failed mid-stream",
              error,
            );
          }
          if (step.done) break;

          const line = step.value;
          if (sawZ) {
            throw fail(
              "protocol",
              "data_after_z",
              "Sidecar emitted data after the Z summary",
            );
          }
          if (line.length === 0) {
            throw fail("protocol", "empty_line", "Sidecar emitted an empty line");
          }

          const parseStart = performance.now();
          try {
            switch (line[0]) {
              case "R": {
                const fields = splitFields(line, 4, "R");
                const relPath = unescapeNativeField(fields[1]);
                const size = parseSafeInteger(fields[2], "R size");
                const mtimeMs = parseSafeInteger(fields[3], "R mtimeMs", {
                  signed: true,
                });
                resolveRecordPath(root, relPath);
                pending.push({ kind: "file", relPath, size, mtimeMs });
                observedRecords += 1;
                sawRecord = true;
                break;
              }
              case "S": {
                const fields = splitFields(line, 3, "S");
                const relPath = unescapeNativeField(fields[1]);
                resolveRecordPath(root, relPath);
                pending.push({ kind: "seen", relPath });
                observedStatErrors += 1;
                sawRecord = true;
                break;
              }
              case "E": {
                const fields = splitFields(line, 5, "E");
                const scope = walkErrorScope(fields[1]);
                const code = unescapeNativeField(fields[2]) || "UNKNOWN";
                const relPath = unescapeNativeField(fields[3]);
                const message = unescapeNativeField(fields[4]);
                observedWalkErrors += 1;
                if (scope === "dir" || scope === "root") {
                  observedDirErrors += 1;
                }
                const walkError: NativeWalkError = {
                  scope,
                  relPath,
                  code,
                  message,
                };
                options.onWalkError?.(walkError);
                break;
              }
              case "Z": {
                const fields = splitFields(line, 7, "Z");
                summary = parseZLine(fields);
                sawZ = true;
                // The sidecar is done writing; release the liveness channel
                // now so a child that waits for stdin EOF can exit.
                handle.closeStdin();
                break;
              }
              default:
                throw new Error(
                  `Unknown protocol line prefix ${JSON.stringify(line[0])}`,
                );
            }
          } catch (error) {
            throw fail(
              "protocol",
              "line_invalid",
              `Invalid sidecar protocol line: ${error instanceof Error ? error.message : String(error)}`,
              error,
            );
          } finally {
            parseMs += performance.now() - parseStart;
          }

          if (pending.length >= batchSize) {
            const batch = { records: pending };
            pending = [];
            yield batch;
          }
        }

        if (!sawZ || !summary) {
          throw fail(
            "crash",
            "missing_z",
            "Sidecar stream ended without a Z summary",
          );
        }

        if (summary.records !== observedRecords) {
          throw fail(
            "protocol",
            "count_mismatch",
            `Z records=${summary.records} but observed ${observedRecords} R lines`,
          );
        }
        if (summary.statErrors !== observedStatErrors) {
          throw fail(
            "protocol",
            "count_mismatch",
            `Z statErrors=${summary.statErrors} but observed ${observedStatErrors} S lines`,
          );
        }
        if (summary.walkErrors < observedWalkErrors) {
          throw fail(
            "protocol",
            "count_mismatch",
            `Z walkErrors=${summary.walkErrors} is below the observed ${observedWalkErrors} E lines`,
          );
        }
        if (summary.dirErrors < observedDirErrors) {
          throw fail(
            "protocol",
            "count_mismatch",
            `Z dirErrors=${summary.dirErrors} is below the observed ${observedDirErrors} dir/root errors`,
          );
        }
        if (summary.dirErrors > summary.walkErrors) {
          throw fail(
            "protocol",
            "count_mismatch",
            `Z dirErrors=${summary.dirErrors} exceeds walkErrors=${summary.walkErrors}`,
          );
        }
        if (
          summary.status === "ok" &&
          (summary.walkErrors > 0 || summary.statErrors > 0)
        ) {
          throw fail(
            "protocol",
            "count_mismatch",
            "Z status=ok but error counts are nonzero",
          );
        }

        if (pending.length > 0) {
          const batch = { records: pending };
          pending = [];
          yield batch;
        }

        handle.closeStdin();
        let exit;
        try {
          exit = await withTimeout(
            handle.exit,
            POST_SUMMARY_EXIT_TIMEOUT_MS,
            () =>
              new NativeDiscoverError(
                "crash",
                "exit_timeout",
                "Sidecar did not exit after the Z summary",
              ),
          );
        } catch (error) {
          throw error instanceof NativeDiscoverError
            ? error
            : fail(
                "crash",
                "exit_failed",
                "Could not wait for the sidecar to exit",
                error,
              );
        }
        if (exit.code !== 0) {
          throw fail(
            "crash",
            "nonzero_exit",
            `Sidecar exited with code ${String(exit.code)} signal ${String(exit.signal)}`,
          );
        }

        const withTimings = summary as NativeDiscoverSummaryWithTimings;
        withTimings.nativeMs = performance.now() - spawnStart;
        withTimings.parseMs = parseMs;
        return summary;
      } finally {
        release();
      }
    },
  };
}

/** Format one structured scan log line. */
export function formatNativeDiscoverLog(
  fields: Record<string, string | number | boolean | null | undefined>,
): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string") {
      parts.push(
        /^[A-Za-z0-9_.:\\/-]+$/.test(value)
          ? `${key}=${value}`
          : `${key}=${JSON.stringify(value)}`,
      );
    } else {
      parts.push(`${key}=${String(value)}`);
    }
  }
  return `native_discover ${parts.join(" ")}`;
}

function defaultLog(line: string): void {
  console.info(line);
}

/**
 * Process-wide capability cache. Availability is probed once, the flag is read
 * once, and a single disable sticks for the rest of the process.
 */
export function createNativeDiscoverController(
  deps: NativeDiscoverControllerDeps = {},
): NativeDiscoverControllerRuntime {
  const env = deps.env ?? process.env;
  const log = deps.log ?? defaultLog;
  const source =
    deps.source ??
    createNativeDiscoverSource({
      resolveBinary: deps.resolveBinary,
      spawn: deps.spawn,
      log,
    });
  const platform = deps.platform ?? process.platform;
  const arch = deps.arch ?? process.arch;
  const mode: NativeDiscoverMode = readNativeDiscoverMode(env);
  const platformSupported = platform === "win32" && arch === "x64";

  let availability: boolean | null = null;
  const isAvailable = (): boolean => {
    if (availability === null) {
      availability = source.available;
    }
    return availability;
  };

  let disabledReason: string | null = null;

  const controller: NativeDiscoverControllerRuntime = {
    get mode() {
      return mode;
    },
    get available() {
      return isAvailable();
    },
    get disabledReason() {
      return disabledReason;
    },
    get binaryPath() {
      return source.binaryPath;
    },
    enabledFor(root: string): boolean {
      return (
        mode !== "off" &&
        isAvailable() &&
        platformSupported &&
        disabledReason === null &&
        !isUncRoot(root)
      );
    },
    disable(reason: string): void {
      if (disabledReason !== null) return;
      disabledReason = reason;
      log(`native_discover disabled reason=${JSON.stringify(reason)}`);
    },
    stream(root: string, options: NativeDiscoverStreamOptions) {
      return source.stream(root, options);
    },
    log(line: string): void {
      log(line);
    },
  };

  return controller;
}

/** Extensions in the wire spelling: lowercase, no dots. */
export function nativeDiscoverExtensions(): string[] {
  return SUPPORTED_AUDIO_EXTENSIONS.map((extension) =>
    extension.replace(/^\./, "").toLowerCase(),
  );
}
