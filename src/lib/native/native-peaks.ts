import {
  SidecarProcess,
  resolveSidecarBinary,
  type SidecarHandle,
  type SidecarResolvedBinary,
  type SidecarSpawnOptions,
} from "./sidecar";
import {
  NATIVE_PEAKS_PROTOCOL,
  readNativePeaksMode,
  type NativePeaksMode,
  type NativePeaksResult,
} from "./native-peaks-contract";

export const NATIVE_PEAKS_PROGRAM = "foleyard-peaks";
export const NATIVE_PEAKS_PEAK_COUNT = 512;

const DEFAULT_HEADER_TIMEOUT_MS = 10_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
const SIDECAR_FILE_NAME = "foleyard-peaks.exe";
const SIDECAR_DEV_DIR = "native/bin/win32-x64";

export type NativePeaksErrorPhase = "startup" | "protocol" | "crash";

export class NativePeaksError extends Error {
  readonly phase: NativePeaksErrorPhase;
  readonly code: string;

  constructor(
    phase: NativePeaksErrorPhase,
    code: string,
    message: string,
    cause?: unknown,
  ) {
    super(message);
    this.name = "NativePeaksError";
    this.phase = phase;
    this.code = code;
    if (cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = cause;
    }
  }
}

export interface NativePeaksClient {
  request(filePath: string): Promise<NativePeaksResult>;
  close(): void;
}

export type NativePeaksClientOptions = {
  binaryPath: string;
  spawn?: (
    options: SidecarSpawnOptions,
  ) => SidecarHandle | Promise<SidecarHandle>;
  headerTimeoutMs?: number;
  requestTimeoutMs?: number;
  log?: (line: string) => void;
};

type PendingRequest = {
  resolve: (result: NativePeaksResult) => void;
  reject: (error: NativePeaksError) => void;
  timer: ReturnType<typeof setTimeout>;
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => NativePeaksError,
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

function parseHeader(line: string): void {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    throw new NativePeaksError(
      "startup",
      "header_invalid",
      "Sidecar header is not valid JSON",
      error,
    );
  }
  if (value === null || typeof value !== "object") {
    throw new NativePeaksError(
      "startup",
      "header_invalid",
      "Sidecar header is not an object",
    );
  }
  const header = value as Record<string, unknown>;
  if (header.kind !== "header") {
    throw new NativePeaksError(
      "startup",
      "header_invalid",
      `Unexpected first line kind: ${String(header.kind)}`,
    );
  }
  if (header.protocol !== NATIVE_PEAKS_PROTOCOL) {
    throw new NativePeaksError(
      "startup",
      "protocol_mismatch",
      `Unsupported sidecar protocol ${String(header.protocol)}`,
    );
  }
  if (header.program !== NATIVE_PEAKS_PROGRAM) {
    throw new NativePeaksError(
      "startup",
      "program_mismatch",
      `Unexpected sidecar program ${String(header.program)}`,
    );
  }
}

function validateResponse(
  response: Record<string, unknown>,
): NativePeaksResult {
  if (typeof response.supported !== "boolean") {
    throw new NativePeaksError(
      "protocol",
      "malformed_response",
      "Sidecar response supported is not a boolean",
    );
  }
  const peaks = response.peaks;
  if (!Array.isArray(peaks) || peaks.length !== NATIVE_PEAKS_PEAK_COUNT) {
    throw new NativePeaksError(
      "protocol",
      "malformed_response",
      `Sidecar response must contain exactly ${NATIVE_PEAKS_PEAK_COUNT} peaks`,
    );
  }
  for (const peak of peaks) {
    if (
      typeof peak !== "number" ||
      !Number.isFinite(peak) ||
      peak < 0 ||
      peak > 1
    ) {
      throw new NativePeaksError(
        "protocol",
        "malformed_response",
        "Sidecar response peaks must be finite numbers in 0..1",
      );
    }
  }
  return { peaks: peaks as number[], supported: response.supported };
}

/**
 * One sidecar process per client, spawned lazily on the first request.
 *
 * Requests are framed as one NDJSON line on stdin and matched to stdout lines
 * by a monotonically increasing id, so responses may arrive out of order. Any
 * transport or protocol failure is fatal: pending requests are rejected and
 * later requests reject immediately until a new client is created.
 */
export function createNativePeaksClient(
  options: NativePeaksClientOptions,
): NativePeaksClient {
  const spawnSidecar =
    options.spawn ??
    ((spawnOptions: SidecarSpawnOptions) => SidecarProcess.spawn(spawnOptions));
  const headerTimeoutMs = options.headerTimeoutMs ?? DEFAULT_HEADER_TIMEOUT_MS;
  const requestTimeoutMs =
    options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const log = options.log ?? (() => {});
  const spawnOptions: SidecarSpawnOptions = {
    binaryPath: options.binaryPath,
    args: ["--protocol", String(NATIVE_PEAKS_PROTOCOL)],
  };

  let handle: SidecarHandle | null = null;
  let startup: Promise<SidecarHandle> | null = null;
  let dead: NativePeaksError | null = null;
  let closed = false;
  let nextId = 1;
  const pending = new Map<number, PendingRequest>();

  const failure = (
    phase: NativePeaksErrorPhase,
    code: string,
    message: string,
    cause?: unknown,
  ): NativePeaksError => {
    const stderr = handle?.stderrTail().trim();
    const detailed =
      stderr && !message.includes(stderr)
        ? `${message} (stderr: ${stderr})`
        : message;
    return new NativePeaksError(phase, code, detailed, cause);
  };

  const killQuietly = (target: SidecarHandle | null): void => {
    if (!target) return;
    try {
      target.closeStdin();
    } catch {
      // Already shut down.
    }
    try {
      target.kill();
    } catch {
      // Already exited.
    }
  };

  const failFatal = (error: NativePeaksError): void => {
    if (dead) return;
    dead = error;
    log(`native_peaks ${error.phase} ${error.code}: ${error.message}`);
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
    killQuietly(handle);
  };

  const handleLine = (line: string): void => {
    if (dead || closed) return;

    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (error) {
      failFatal(
        failure(
          "protocol",
          "malformed_json",
          "Sidecar emitted malformed JSON",
          error,
        ),
      );
      return;
    }
    if (value === null || typeof value !== "object") {
      failFatal(
        failure(
          "protocol",
          "malformed_response",
          "Sidecar response is not an object",
        ),
      );
      return;
    }

    const response = value as Record<string, unknown>;
    const id = response.id;
    if (typeof id !== "number" || !Number.isInteger(id)) {
      failFatal(
        failure(
          "protocol",
          "malformed_response",
          "Sidecar response has no integer id",
        ),
      );
      return;
    }

    const entry = pending.get(id);
    if (!entry) {
      failFatal(
        failure(
          "protocol",
          "unknown_id",
          `Sidecar responded to unknown id ${id}`,
        ),
      );
      return;
    }

    if (response.ok === false) {
      const detail =
        typeof response.error === "string" && response.error.length > 0
          ? response.error
          : "Sidecar reported failure";
      failFatal(
        failure(
          "protocol",
          "request_failed",
          `Native peaks request ${id} failed: ${detail}`,
        ),
      );
      return;
    }

    pending.delete(id);
    clearTimeout(entry.timer);

    if (response.ok !== true) {
      entry.reject(
        failure(
          "protocol",
          "malformed_response",
          `Sidecar response ${id} has no boolean ok`,
        ),
      );
      return;
    }

    try {
      entry.resolve(validateResponse(response));
    } catch (error) {
      entry.reject(
        error instanceof NativePeaksError
          ? error
          : failure(
              "protocol",
              "malformed_response",
              "Invalid sidecar response",
              error,
            ),
      );
    }
  };

  const dispatch = async (iterator: AsyncIterator<string, void, void>) => {
    try {
      for (;;) {
        const step = await iterator.next();
        if (step.done) break;
        handleLine(step.value);
        if (dead) break;
      }
      if (!closed && !dead) {
        failFatal(failure("crash", "eof", "Sidecar stdout ended"));
      }
    } catch (error) {
      if (!closed && !dead) {
        failFatal(
          failure(
            "crash",
            "stream_error",
            "Sidecar stdout failed",
            error,
          ),
        );
      }
    }
  };

  const start = async (): Promise<SidecarHandle> => {
    let spawned: SidecarHandle;
    try {
      spawned = await spawnSidecar(spawnOptions);
    } catch (error) {
      const error_ = new NativePeaksError(
        "startup",
        "spawn_failed",
        `Could not spawn native peaks sidecar: ${describeError(error)}`,
        error,
      );
      failFatal(error_);
      throw error_;
    }

    if (closed) {
      killQuietly(spawned);
      throw new NativePeaksError(
        "startup",
        "closed",
        "Native peaks client is closed",
      );
    }
    handle = spawned;

    const iterator = spawned.lines()[Symbol.asyncIterator]();
    let first: IteratorResult<string, void>;
    try {
      first = await withTimeout(
        iterator.next(),
        headerTimeoutMs,
        () =>
          new NativePeaksError(
            "startup",
            "header_timeout",
            `Sidecar did not emit a header within ${headerTimeoutMs}ms`,
          ),
      );
    } catch (error) {
      const base =
        error instanceof NativePeaksError
          ? error
          : new NativePeaksError(
              "startup",
              "header_failed",
              "Sidecar failed before emitting a header",
              error,
            );
      const annotated = failure(base.phase, base.code, base.message, base);
      failFatal(annotated);
      throw annotated;
    }

    if (first.done) {
      const error_ = failure(
        "startup",
        "no_header",
        "Sidecar exited before emitting a header",
      );
      failFatal(error_);
      throw error_;
    }

    try {
      parseHeader(first.value);
    } catch (error) {
      const base =
        error instanceof NativePeaksError
          ? error
          : new NativePeaksError(
              "startup",
              "header_invalid",
              "Invalid sidecar header",
              error,
            );
      const annotated = failure(base.phase, base.code, base.message, base);
      failFatal(annotated);
      throw annotated;
    }

    spawned.exit.then(
      (exit) => {
        if (closed || dead) return;
        failFatal(
          failure(
            "crash",
            "exited",
            `Sidecar exited with code ${String(exit.code)} signal ${String(exit.signal)}`,
          ),
        );
      },
      (error: unknown) => {
        if (closed || dead) return;
        failFatal(
          failure(
            "crash",
            "exit_failed",
            "Could not wait for the sidecar to exit",
            error,
          ),
        );
      },
    );

    void dispatch(iterator);
    return spawned;
  };

  const ensureStarted = (): Promise<SidecarHandle> => {
    if (closed) {
      return Promise.reject(
        new NativePeaksError(
          "startup",
          "closed",
          "Native peaks client is closed",
        ),
      );
    }
    if (dead) return Promise.reject(dead);
    if (handle) return Promise.resolve(handle);
    if (!startup) startup = start();
    return startup;
  };

  const request = (filePath: string): Promise<NativePeaksResult> => {
    if (closed) {
      return Promise.reject(
        new NativePeaksError(
          "startup",
          "closed",
          "Native peaks client is closed",
        ),
      );
    }
    if (dead) return Promise.reject(dead);

    return (async () => {
      const current = await ensureStarted();
      if (dead) throw dead;
      if (closed) {
        throw new NativePeaksError(
          "startup",
          "closed",
          "Native peaks client is closed",
        );
      }

      const id = nextId++;
      return new Promise<NativePeaksResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          failFatal(
            failure(
              "crash",
              "request_timeout",
              `Native peaks request ${id} timed out after ${requestTimeoutMs}ms`,
            ),
          );
        }, requestTimeoutMs);

        pending.set(id, { resolve, reject, timer });

        try {
          current.writeLine(
            JSON.stringify({ id, method: "peaks", path: filePath }),
          );
        } catch (error) {
          failFatal(
            failure(
              "protocol",
              "write_failed",
              "Could not write native peaks request",
              error,
            ),
          );
        }
      });
    })();
  };

  const close = (): void => {
    if (closed) return;
    closed = true;
    startup = null;
    const error = new NativePeaksError(
      "startup",
      "closed",
      "Native peaks client is closed",
    );
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
    const current = handle;
    handle = null;
    killQuietly(current);
  };

  return { request, close };
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

export interface NativePeaksController {
  readonly mode: NativePeaksMode;
  readonly available: boolean;
  readonly disabledReason: string | null;
  enabled(): boolean;
  disable(reason: string): void;
  request(filePath: string): Promise<NativePeaksResult>;
  close(): void;
}

export type NativePeaksBinaryResolver = () =>
  | SidecarResolvedBinary
  | string
  | null;

export type NativePeaksControllerDeps = {
  env?: NodeJS.ProcessEnv;
  resolveBinary?: NativePeaksBinaryResolver;
  spawn?: (
    options: SidecarSpawnOptions,
  ) => SidecarHandle | Promise<SidecarHandle>;
  log?: (line: string) => void;
  platform?: string;
  arch?: string;
  /** Test seam: an already-constructed client replaces binary resolution. */
  client?: NativePeaksClient;
};

function defaultLog(line: string): void {
  console.info(line);
}

/**
 * Process-wide capability cache. The flag is read once, the binary is resolved
 * once, and a disable sticks for the life of the controller.
 */
export function createNativePeaksController(
  deps: NativePeaksControllerDeps = {},
): NativePeaksController {
  const env = deps.env ?? process.env;
  const log = deps.log ?? defaultLog;
  const platform = deps.platform ?? process.platform;
  const arch = deps.arch ?? process.arch;
  const platformSupported = platform === "win32" && arch === "x64";
  const mode = readNativePeaksMode(env);

  let client: NativePeaksClient | null = deps.client ?? null;
  let resolvedBinary: SidecarResolvedBinary | null | undefined;
  let availability: boolean | null = null;
  let disabledReason: string | null = null;
  let closed = false;

  const resolveBinaryOnce = (): SidecarResolvedBinary | null => {
    if (resolvedBinary !== undefined) return resolvedBinary;
    const resolver =
      deps.resolveBinary ??
      (() =>
        resolveSidecarBinary(
          {
            overrideEnvVar: "FOLEYARD_NATIVE_PEAKS_PATH",
            fileName: SIDECAR_FILE_NAME,
            devRelativeDir: SIDECAR_DEV_DIR,
          },
          env,
          platform,
          arch,
        ));
    const value = resolver();
    resolvedBinary = typeof value === "string" ? { path: value, source: "env" } : value;
    return resolvedBinary;
  };

  const isAvailable = (): boolean => {
    if (availability === null) {
      availability = client !== null || resolveBinaryOnce() !== null;
    }
    return availability;
  };

  const getClient = (): NativePeaksClient => {
    if (client) return client;
    const binary = resolveBinaryOnce();
    if (!binary) {
      throw new NativePeaksError(
        "startup",
        "missing_binary",
        "Native peaks sidecar is not available",
      );
    }
    client = createNativePeaksClient({
      binaryPath: binary.path,
      spawn: deps.spawn,
      log,
    });
    return client;
  };

  const enabled = (): boolean =>
    mode !== "off" &&
    isAvailable() &&
    platformSupported &&
    disabledReason === null;

  return {
    get mode() {
      return mode;
    },
    get available() {
      return isAvailable();
    },
    get disabledReason() {
      return disabledReason;
    },
    enabled,
    disable(reason: string): void {
      if (disabledReason !== null) return;
      disabledReason = reason;
      log(`native_peaks disabled reason=${JSON.stringify(reason)}`);
    },
    request(filePath: string): Promise<NativePeaksResult> {
      if (closed) {
        return Promise.reject(
          new NativePeaksError(
            "startup",
            "closed",
            "Native peaks controller is closed",
          ),
        );
      }
      if (!enabled()) {
        return Promise.reject(
          new NativePeaksError(
            "startup",
            "not_enabled",
            `Native peaks is not enabled (mode=${mode}, available=${isAvailable()}, platformSupported=${platformSupported}, disabledReason=${disabledReason ?? "null"})`,
          ),
        );
      }
      try {
        return getClient().request(filePath);
      } catch (error) {
        return Promise.reject(
          error instanceof NativePeaksError
            ? error
            : new NativePeaksError(
                "startup",
                "client_failed",
                "Could not create the native peaks client",
                error,
              ),
        );
      }
    },
    close(): void {
      if (closed) return;
      closed = true;
      const current = client;
      client = null;
      current?.close();
    },
  };
}

let singleton: NativePeaksController | null = null;

/** Process singleton, so the flag and binary are read once per process. */
export function getNativePeaksController(): NativePeaksController {
  if (singleton === null) {
    singleton = createNativePeaksController();
  }
  return singleton;
}

export function resetNativePeaksControllerForTests(): void {
  singleton?.close();
  singleton = null;
}
