import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Generic sidecar process transport.
 *
 * Discovery is the first command on this transport; the later native-peaks PR
 * reuses the same lifecycle. A command can keep stdin open as a liveness
 * channel (`writeLine` for framed JSON requests) and read stdout with
 * `lines()`; stderr is bounded diagnostics only and is never parsed.
 */

export type SidecarBinarySource = "env" | "packaged" | "dev";

export type SidecarResolvedBinary = {
  path: string;
  source: SidecarBinarySource;
};

export type ResolveSidecarBinaryOptions = {
  /** e.g. `FOLEYARD_NATIVE_DISCOVER_PATH`. Empty/unset falls through. */
  overrideEnvVar: string;
  /** e.g. `foleyard-discover.exe`. */
  fileName: string;
  /** Repo-relative development directory, e.g. `native/bin/win32-x64`. */
  devRelativeDir: string;
};

/**
 * Resolution order: env override, packaged resources, then the development
 * checkout. Returns null on any platform other than Windows x64, which is the
 * only shipping target; the Node walker is the portable fallback.
 */
export function resolveSidecarBinary(
  options: ResolveSidecarBinaryOptions,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
  arch: string = process.arch,
): SidecarResolvedBinary | null {
  if (platform !== "win32" || arch !== "x64") {
    return null;
  }

  const candidates: SidecarResolvedBinary[] = [];
  const override = env[options.overrideEnvVar]?.trim();
  if (override) {
    candidates.push({ path: override, source: "env" });
  }

  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string })
    .resourcesPath;
  if (resourcesPath) {
    candidates.push({
      path: path.join(resourcesPath, "native", options.fileName),
      source: "packaged",
    });
  }

  candidates.push({
    path: path.join(process.cwd(), options.devRelativeDir, options.fileName),
    source: "dev",
  });

  for (const candidate of candidates) {
    if (existsSync(candidate.path)) {
      return candidate;
    }
  }

  return null;
}

export type SidecarSpawnOptions = {
  binaryPath: string;
  args: readonly string[];
  env?: NodeJS.ProcessEnv;
  cwd?: string;
};

export type SidecarExit = {
  code: number | null;
  signal: NodeJS.Signals | null;
};

/**
 * Minimal process surface the discovery adapter depends on. Tests provide a
 * fake implementation; native peaks should use `SidecarProcess` directly.
 */
export interface SidecarHandle {
  /** Yields complete stdout lines. Only one consumer is allowed. */
  lines(): AsyncGenerator<string, void, void>;
  /** Last bytes of stderr, bounded for diagnostics. */
  stderrTail(maxBytes?: number): string;
  /** Resolves once the process exits (or the spawn error settles it). */
  readonly exit: Promise<SidecarExit>;
  /** Writes one line to stdin. EPIPE is swallowed. */
  writeLine(line: string): void;
  /** Closes stdin, which is the sidecar's liveness EOF signal. */
  closeStdin(): void;
  /** Terminates the process; safe to call more than once. */
  kill(): void;
}

const STDERR_STORE_LIMIT = 64 * 1024;

const activeSidecars = new Set<SidecarProcess>();
let exitHookInstalled = false;

function registerForProcessExit(instance: SidecarProcess) {
  activeSidecars.add(instance);
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    // Electron does not kill children when the main process dies. The child
    // also exits on stdin EOF, but a synchronous kill at exit is the backstop.
    process.once("exit", () => {
      for (const sidecar of activeSidecars) {
        sidecar.kill();
      }
      activeSidecars.clear();
    });
  }
  instance.exit.then(
    () => activeSidecars.delete(instance),
    () => activeSidecars.delete(instance),
  );
}

export class SidecarProcess implements SidecarHandle {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly stderrChunks: Buffer[] = [];
  private stderrStored = 0;
  private linesClaimed = false;
  private stdinClosed = false;
  private killed = false;
  readonly exit: Promise<SidecarExit>;

  private constructor(child: ChildProcessWithoutNullStreams) {
    this.child = child;
    this.child.stdout.setEncoding("utf8");
    // A sidecar writing after the parent stopped reading must not crash the
    // host with an unhandled EPIPE.
    this.child.stdin.on("error", () => {});
    this.child.stderr.on("data", (chunk: Buffer | string) => {
      const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      this.stderrChunks.push(buffer);
      this.stderrStored += buffer.length;
      while (this.stderrStored > STDERR_STORE_LIMIT && this.stderrChunks.length > 0) {
        const removed = this.stderrChunks.shift();
        this.stderrStored -= removed?.length ?? 0;
      }
    });
    this.exit = new Promise<SidecarExit>((resolve) => {
      this.child.once("exit", (code, signal) => resolve({ code, signal }));
      // `error` after a successful spawn has no exit event; settle so callers
      // never hang on a broken child.
      this.child.once("error", () => resolve({ code: null, signal: null }));
    });
    registerForProcessExit(this);
  }

  /** Async spawn only; never blocks the event loop like `spawnSync`. */
  static spawn(options: SidecarSpawnOptions): Promise<SidecarProcess> {
    return new Promise<SidecarProcess>((resolve, reject) => {
      const child = spawn(options.binaryPath, [...options.args], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: options.env,
        cwd: options.cwd,
      });

      const onError = (error: Error) => {
        child.removeListener("spawn", onSpawn);
        reject(error);
      };
      const onSpawn = () => {
        child.removeListener("error", onError);
        resolve(new SidecarProcess(child));
      };

      child.once("error", onError);
      child.once("spawn", onSpawn);
    });
  }

  async *lines(): AsyncGenerator<string, void, void> {
    if (this.linesClaimed) {
      throw new Error("Sidecar stdout has already been consumed");
    }
    this.linesClaimed = true;

    let buffer = "";
    for await (const chunk of this.child.stdout) {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      for (;;) {
        const newline = buffer.indexOf("\n");
        if (newline < 0) break;
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        yield line.endsWith("\r") ? line.slice(0, -1) : line;
      }
    }

    if (buffer.length > 0) {
      yield buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer;
    }
  }

  stderrTail(maxBytes = 8192): string {
    const text = Buffer.concat(this.stderrChunks).toString("utf8");
    if (maxBytes <= 0 || text.length <= maxBytes) {
      return text;
    }
    return text.slice(-maxBytes);
  }

  writeLine(line: string): void {
    if (this.stdinClosed || this.killed) {
      return;
    }
    try {
      this.child.stdin.write(`${line}\n`, () => {});
    } catch {
      // EPIPE: the child is gone; the exit promise carries the real result.
    }
  }

  closeStdin(): void {
    if (this.stdinClosed) {
      return;
    }
    this.stdinClosed = true;
    try {
      this.child.stdin.end();
    } catch {
      // Already closed by the peer.
    }
  }

  kill(): void {
    if (this.killed) {
      return;
    }
    this.killed = true;
    this.closeStdin();
    try {
      this.child.kill();
    } catch {
      // Already exited.
    }
  }
}
