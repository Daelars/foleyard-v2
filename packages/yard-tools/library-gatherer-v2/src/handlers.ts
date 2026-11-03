import {
  extendedOperationsOf,
  immediateV2Result,
  isV2JobCancellation,
  V2_SHELF_MAX_LABEL_LENGTH,
  V2_SHELF_MAX_VALUE_LENGTH,
  V2OperationError,
  type ExtensionV2Host,
  type V2HandlerContext,
  type V2ShelfPage,
} from "yard-core";

import {
  LIBRARY_GATHERER_V2_DISMISS_SOURCE,
  LIBRARY_GATHERER_V2_GATHER,
  LIBRARY_GATHERER_V2_ID,
  LIBRARY_GATHERER_V2_LIST_SHELF,
  LIBRARY_GATHERER_V2_PREVIEW,
} from "./definition";
import {
  audioExtensionSet,
  baseName,
  clippedText,
  extensionOf,
  formatBytes,
  isAudioFile,
  MAX_GATHER_FILES,
  MAX_SOURCE_LISTINGS,
  parentPath,
  plannedOutputName,
  reserveUniqueName,
  sourceRowId,
  type PlannedGatherFile,
} from "./policy";

/**
 * Library Gatherer v2 command handlers (Yard Tools context, G5 #180).
 *
 * `preview-gather` lists readable source grants (bounded, cancellable),
 * filters audio files, and plans flat output names — no side effects.
 * `gather` copies each planned file into the destination grant through
 * the source-copy op (never overwrites: a name that already exists is
 * skipped or fails with a reason, per the skip-duplicates setting) and
 * inserts index records via the library-mutation op. Cancellation
 * disposes job-owned copies and settles honestly. No v1 imports, no
 * direct filesystem imports, no recursive copy — every effect goes
 * through the E1 #176 operation services.
 *
 * `list-shelf` reads the folders recorded by the latest preview/gather
 * walk from the extension's own state (no watcher, no grant scan of its
 * own): the shelf shows real scan output, and a gather run removes the
 * folders it finished. `dismiss-source` hides a folder for the scan it
 * came from; a newer scan brings it back, so dismissal is never a
 * permanent hidden record. There is no background folder watcher and no
 * "new since last scan" diff; the count is every audio file the latest
 * walk would gather.
 */

export type LibraryGathererV2PreviewResult = {
  candidates: number;
  sourcePaths: string[];
  outputNames: string[];
  sizes: string[];
  truncated: boolean;
};

export type LibraryGathererV2GatherResult = {
  copied: number;
  inserted: number;
  skipped: number;
  copiedPaths: string[];
  skippedSources: string[];
  skippedReasons: string[];
  failedSources: string[];
  failedReasons: string[];
};

type GatherSettings = {
  preserveFolderNames: boolean;
  skipDuplicates: boolean;
};

function readRawInput(ctx: V2HandlerContext): Record<string, unknown> {
  return typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
    ? (ctx.invocation.input as Record<string, unknown>)
    : {};
}

function readInput(ctx: V2HandlerContext): {
  sourceGrantIds: string[];
  destGrantId: string | null;
  settings: GatherSettings;
} {
  const raw =
    typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
      ? (ctx.invocation.input as Record<string, unknown>)
      : {};
  const sourceGrantIds = Array.isArray(raw.sourceGrantIds)
    ? raw.sourceGrantIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  if (sourceGrantIds.length === 0) {
    throw new V2OperationError(
      "input-invalid",
      "Choose at least one source folder to gather from.",
    );
  }
  const settingPreserve = ctx.operations.settings.get(
    "library-gatherer-v2.preserve-folder-names",
    true,
  );
  const settingSkip = ctx.operations.settings.get("library-gatherer-v2.skip-duplicates", true);
  const preserveFolderNames =
    typeof raw.preserveFolderNames === "boolean"
      ? raw.preserveFolderNames
      : typeof settingPreserve === "boolean"
        ? settingPreserve
        : true;
  const skipDuplicates =
    typeof raw.skipDuplicates === "boolean"
      ? raw.skipDuplicates
      : typeof settingSkip === "boolean"
        ? settingSkip
        : true;
  return {
    sourceGrantIds,
    destGrantId: typeof raw.destGrantId === "string" && raw.destGrantId.trim() ? raw.destGrantId : null,
    settings: { preserveFolderNames, skipDuplicates },
  };
}

async function collectSourceFiles(
  ctx: V2HandlerContext,
  grantId: string,
  allowed: Set<string>,
  budget: { remaining: number },
): Promise<{
  files: Array<{ sourcePath: string; filename: string; size: number }>;
  rootPath: string;
  rootName: string;
  complete: boolean;
}> {
  const { folders } = extendedOperationsOf(ctx);
  const files: Array<{ sourcePath: string; filename: string; size: number }> = [];
  const queue: Array<string | undefined> = [undefined];
  let rootPath = "";
  let rootName = "";
  let complete = true;
  while (queue.length > 0) {
    const dir = queue.shift();
    let cursor: number | undefined = 0;
    do {
      if (budget.remaining <= 0) {
        complete = false;
        break;
      }
      budget.remaining -= 1;
      ctx.operations.jobs.throwIfCancelled();
      let page;
      try {
        page = await folders.listFolder(
          dir === undefined
            ? { grantId, cursor, withSizes: true }
            : { grantId, path: dir, cursor, withSizes: true },
        );
      } catch {
        complete = false;
        break;
      }
      if (dir === undefined && !rootPath) {
        rootPath = page.root;
        rootName = baseName(page.root);
      }
      for (const entry of page.entries) {
        if (entry.kind === "file") {
          if (isAudioFile(entry.name, allowed)) {
            files.push({ sourcePath: entry.path, filename: entry.name, size: entry.size ?? 0 });
          }
        } else {
          queue.push(entry.path);
        }
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
  }
  return { files, rootPath, rootName, complete };
}

/** One source folder discovered by the latest preview or gather walk. */
type GatherScanSource = {
  grantId: string;
  rootPath: string;
  rootName: string;
  files: number;
  bytes: number;
  truncated: boolean;
};

async function planGather(
  ctx: V2HandlerContext,
  sourceGrantIds: string[],
  settings: GatherSettings,
): Promise<{ planned: PlannedGatherFile[]; truncated: boolean; sources: GatherScanSource[] }> {
  const allowed = audioExtensionSet();
  const budget = { remaining: MAX_SOURCE_LISTINGS };
  const used = new Set<string>();
  const planned: PlannedGatherFile[] = [];
  const sources: GatherScanSource[] = [];
  let truncated = false;
  for (const grantId of sourceGrantIds) {
    const { files, rootPath, rootName, complete } = await collectSourceFiles(
      ctx,
      grantId,
      allowed,
      budget,
    );
    if (!complete) truncated = true;
    let plannedFiles = 0;
    let plannedBytes = 0;
    for (const file of files) {
      if (planned.length >= MAX_GATHER_FILES) {
        truncated = true;
        break;
      }
      const outputName = reserveUniqueName(
        used,
        plannedOutputName(file.filename, rootName, settings.preserveFolderNames),
      );
      planned.push({
        sourceGrantId: grantId,
        sourcePath: file.sourcePath,
        outputName,
        size: file.size,
      });
      plannedFiles += 1;
      plannedBytes += file.size;
    }
    // A folder with no audio is not a shelf candidate; the shelf lists
    // folders that would actually give the Library new sounds.
    if (rootPath && plannedFiles > 0) {
      sources.push({
        grantId,
        rootPath,
        rootName,
        files: plannedFiles,
        bytes: plannedBytes,
        truncated: !complete,
      });
    }
    if (planned.length >= MAX_GATHER_FILES) break;
  }
  return { planned, truncated, sources };
}

// --- Latest-scan shelf state ----------------------------------------------
//
// Library Gatherer has no persistent watcher and source grants expire on
// restart, so the shelf cannot discover folders by itself. Every preview
// and gather walk records the folders it actually saw (path, grant id,
// audio count and size) in the extension's own state, and the list-shelf
// command reads that latest scan. This is the same "latest run held by
// the tool" rule Auto Tag uses for its candidate queue: the shelf shows
// real scan output, never prototype fixtures.

const SOURCE_SCAN_KEY = "latest-source-scan";
const DISMISSED_SOURCES_KEY = "dismissed-sources";
const LAST_DESTINATION_KEY = "last-destination";
const MAX_SHELF_CANDIDATES = 100;
const MAX_STORED_PATH_LENGTH = 500;
const MAX_DISMISSED_SOURCES = 100;

type ShelfSourceCandidate = {
  grantId: string;
  path: string;
  files: number;
  bytes: number;
  truncated: boolean;
  duplicates: number;
  scannedAt: string;
};

type SourceScanState = {
  scannedAt: string;
  candidates: ShelfSourceCandidate[];
};

type DismissedSource = { path: string; dismissedAt: string };

type LastDestination = { grantId: string; path: string; recordedAt: string };

function readSourceScan(ctx: V2HandlerContext): SourceScanState | null {
  const raw = ctx.operations.state.read(SOURCE_SCAN_KEY);
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.candidates)) return null;
  const candidates: ShelfSourceCandidate[] = [];
  for (const entry of record.candidates) {
    if (typeof entry !== "object" || entry === null) continue;
    const candidate = entry as Record<string, unknown>;
    if (
      typeof candidate.grantId !== "string" ||
      typeof candidate.path !== "string" ||
      typeof candidate.files !== "number" ||
      typeof candidate.bytes !== "number" ||
      typeof candidate.truncated !== "boolean" ||
      typeof candidate.duplicates !== "number" ||
      typeof candidate.scannedAt !== "string"
    ) {
      continue;
    }
    candidates.push({
      grantId: candidate.grantId,
      path: candidate.path,
      files: Math.max(0, Math.floor(candidate.files)),
      bytes: Math.max(0, Math.floor(candidate.bytes)),
      truncated: candidate.truncated,
      duplicates: Math.max(0, Math.floor(candidate.duplicates)),
      scannedAt: candidate.scannedAt,
    });
  }
  return {
    scannedAt: typeof record.scannedAt === "string" ? record.scannedAt : "",
    candidates,
  };
}

function sortAndBoundCandidates(
  candidates: Iterable<ShelfSourceCandidate>,
): ShelfSourceCandidate[] {
  return [...candidates]
    .sort((left, right) => left.path.localeCompare(right.path))
    .slice(0, MAX_SHELF_CANDIDATES);
}

/** Fold a preview walk into the shelf state; other known folders survive. */
function recordPreviewScan(ctx: V2HandlerContext, sources: GatherScanSource[]): void {
  const previous = readSourceScan(ctx)?.candidates ?? [];
  const byPath = new Map(previous.map((candidate) => [candidate.path, candidate]));
  const scannedAt = new Date().toISOString();
  for (const source of sources) {
    const path = clippedText(source.rootPath, MAX_STORED_PATH_LENGTH);
    byPath.set(path, {
      grantId: source.grantId,
      path,
      files: source.files,
      bytes: source.bytes,
      truncated: source.truncated,
      duplicates: 0,
      scannedAt,
    });
  }
  ctx.operations.state.write(SOURCE_SCAN_KEY, {
    scannedAt,
    candidates: sortAndBoundCandidates(byPath.values()),
  } satisfies SourceScanState);
}

/**
 * Fold a gather run's real outcome into the shelf state. A folder whose
 * planned files were all copied or skipped as duplicates is no longer a
 * candidate; a folder with failures keeps the remaining count so the
 * shelf stays honest instead of hiding work that still needs doing.
 */
function recordGatherScan(
  ctx: V2HandlerContext,
  sources: GatherScanSource[],
  copiedByGrant: Map<string, number>,
  duplicatesByGrant: Map<string, number>,
  truncated: boolean,
): void {
  const previous = readSourceScan(ctx)?.candidates ?? [];
  const byPath = new Map(previous.map((candidate) => [candidate.path, candidate]));
  const scannedAt = new Date().toISOString();
  for (const source of sources) {
    const path = clippedText(source.rootPath, MAX_STORED_PATH_LENGTH);
    const copied = copiedByGrant.get(source.grantId) ?? 0;
    const duplicates = duplicatesByGrant.get(source.grantId) ?? 0;
    const remaining = source.files - copied - duplicates;
    // A capped walk did not see every file, so the folder stays a
    // candidate even when this run copied everything it planned.
    if (remaining <= 0 && !source.truncated && !truncated) {
      byPath.delete(path);
      continue;
    }
    const previousCandidate = byPath.get(path);
    byPath.set(path, {
      grantId: source.grantId,
      path,
      files: remaining > 0 ? remaining : source.files,
      bytes: previousCandidate?.bytes ?? source.bytes,
      truncated: source.truncated || truncated,
      duplicates,
      scannedAt,
    });
  }
  ctx.operations.state.write(SOURCE_SCAN_KEY, {
    scannedAt,
    candidates: sortAndBoundCandidates(byPath.values()),
  } satisfies SourceScanState);
}

function readDismissedSources(ctx: V2HandlerContext): DismissedSource[] {
  const raw = ctx.operations.state.read(DISMISSED_SOURCES_KEY);
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const dismissed: DismissedSource[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.path !== "string" || typeof record.dismissedAt !== "string") {
      continue;
    }
    if (seen.has(record.path)) continue;
    seen.add(record.path);
    dismissed.push({ path: record.path, dismissedAt: record.dismissedAt });
  }
  return dismissed.slice(-MAX_DISMISSED_SOURCES);
}

function readLastDestination(ctx: V2HandlerContext): LastDestination | null {
  const raw = ctx.operations.state.read(LAST_DESTINATION_KEY);
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.grantId !== "string" || typeof record.path !== "string") {
    return null;
  }
  return {
    grantId: record.grantId,
    path: record.path,
    recordedAt: typeof record.recordedAt === "string" ? record.recordedAt : "",
  };
}

function writeLastDestination(
  ctx: V2HandlerContext,
  grantId: string,
  path: string,
): void {
  ctx.operations.state.write(LAST_DESTINATION_KEY, {
    grantId,
    path: clippedText(path, MAX_STORED_PATH_LENGTH),
    recordedAt: new Date().toISOString(),
  } satisfies LastDestination);
}

export async function runPreviewGather(ctx: V2HandlerContext) {
  const { sourceGrantIds, settings } = readInput(ctx);
  const { planned, truncated, sources } = await planGather(ctx, sourceGrantIds, settings);
  recordPreviewScan(ctx, sources);
  return immediateV2Result({
    candidates: planned.length,
    sourcePaths: planned.map((file) => file.sourcePath),
    outputNames: planned.map((file) => file.outputName),
    sizes: planned.map((file) => String(file.size)),
    truncated,
  } satisfies LibraryGathererV2PreviewResult);
}

export async function runGather(ctx: V2HandlerContext) {
  const { sourceGrantIds, destGrantId, settings } = readInput(ctx);
  if (!destGrantId) {
    throw new V2OperationError(
      "input-invalid",
      "Choose a destination library folder to gather into.",
    );
  }
  const { planned, truncated, sources } = await planGather(ctx, sourceGrantIds, settings);
  const previousDestination = readLastDestination(ctx);

  const copiedPaths: string[] = [];
  const skippedSources: string[] = [];
  const skippedReasons: string[] = [];
  const failedSources: string[] = [];
  const failedReasons: string[] = [];
  const insertRecords: Array<{ path: string; filename: string; fileSize: number }> = [];
  const copiedByGrant = new Map<string, number>();
  const duplicatesByGrant = new Map<string, number>();

  const now = new Date().toISOString();
  const nowMs = Date.now();
  const total = planned.length;
  let done = 0;

  try {
    for (const file of planned) {
      ctx.operations.jobs.throwIfCancelled();
      try {
        const created = await ctx.operations.files.copyFromSource(
          file.sourceGrantId,
          file.sourcePath,
          file.outputName,
          destGrantId,
        );
        copiedPaths.push(created.path);
        copiedByGrant.set(
          file.sourceGrantId,
          (copiedByGrant.get(file.sourceGrantId) ?? 0) + 1,
        );
        insertRecords.push({ path: created.path, filename: file.outputName, fileSize: file.size });
      } catch (error) {
        if (isV2JobCancellation(error)) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        // The source-copy op never overwrites: an existing destination
        // name reports as a skipped duplicate (skip-duplicates on) or a
        // failure with a reason (skip-duplicates off), never a silent
        // overwrite.
        if (/already exists/i.test(reason)) {
          if (settings.skipDuplicates) {
            skippedSources.push(file.sourcePath);
            skippedReasons.push("A file with that name already exists in the destination.");
            duplicatesByGrant.set(
              file.sourceGrantId,
              (duplicatesByGrant.get(file.sourceGrantId) ?? 0) + 1,
            );
          } else {
            failedSources.push(file.sourcePath);
            failedReasons.push(reason);
          }
        } else {
          failedSources.push(file.sourcePath);
          failedReasons.push(reason);
        }
      }
      done += 1;
      ctx.operations.jobs.reportProgress(done, total);
    }
  } catch (error) {
    // Cancellation removes the job-owned copies made so far, then
    // rethrows so the job settles as cancelled (never a partial success).
    if (isV2JobCancellation(error)) {
      await ctx.operations.workspace.dispose();
      throw error;
    }
    throw error;
  }

  // Index the successful copies. insertGathered is bounded per call, so
  // insert in chunks; a chunk failure is reported without discarding the
  // copies that did land.
  const { libraryMutations } = extendedOperationsOf(ctx);
  let inserted = 0;
  for (let start = 0; start < insertRecords.length; start += MAX_GATHER_FILES) {
    const chunk = insertRecords.slice(start, start + MAX_GATHER_FILES);
    try {
      const result = libraryMutations.insertGathered(
        chunk.map((record) => ({
          path: record.path,
          filename: record.filename,
          libraryRoot: null,
          directory: null,
          format: extensionOf(record.filename) || null,
          codec: null,
          duration: null,
          sampleRate: null,
          bitDepth: null,
          channels: null,
          fileSize: record.fileSize,
          mtimeMs: nowMs,
          removedAt: null,
          lastScannedAt: now,
        })),
      );
      inserted += result.inserted;
    } catch (error) {
      for (const record of chunk) {
        failedSources.push(record.path);
        failedReasons.push(
          `Copied but not indexed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  if (truncated) {
    failedReasons.push(
      `Gather was capped at ${MAX_GATHER_FILES} files; narrow the sources and gather again for the rest.`,
    );
    failedSources.push("(gather truncated)");
  }

  // The shelf shows what the latest real run did: a folder whose files
  // all landed (or already existed) leaves the list; a folder with
  // failures keeps its remaining count. The destination is remembered so
  // the shelf's Gather verb can reuse the last chosen grant; grants are
  // session-scoped, so after a restart the command says to choose again.
  recordGatherScan(ctx, sources, copiedByGrant, duplicatesByGrant, truncated);
  const destinationPath =
    copiedPaths.length > 0
      ? parentPath(copiedPaths[0]!)
      : previousDestination?.grantId === destGrantId
        ? previousDestination.path
        : "";
  if (destinationPath) writeLastDestination(ctx, destGrantId, destinationPath);

  return immediateV2Result({
    copied: copiedPaths.length,
    inserted,
    skipped: skippedSources.length,
    copiedPaths,
    skippedSources,
    skippedReasons,
    failedSources,
    failedReasons,
  } satisfies LibraryGathererV2GatherResult);
}

function displayScanTime(iso: string): string {
  return iso.length >= 19 ? `${iso.slice(0, 10)} ${iso.slice(11, 19)}Z` : iso;
}

function isDismissed(
  candidate: ShelfSourceCandidate,
  dismissed: DismissedSource[],
): boolean {
  return dismissed.some(
    (entry) =>
      entry.path === candidate.path && entry.dismissedAt >= candidate.scannedAt,
  );
}

export type LibraryGathererV2DismissSourceResult = {
  path: string;
  dismissed: boolean;
};

/**
 * The gather shelf: source folders recorded by the latest preview/gather
 * walk. Gather reuses the last destination grant the tool actually wrote
 * to (the shelf cannot open the desktop picker); without one the command
 * reports that the destination still has to be chosen. Dismiss hides a
 * folder for the scan it came from; the next scan records a newer
 * timestamp and the folder returns, so dismissal is never a permanent,
 * uninspectable state.
 */
export function runListShelf(ctx: V2HandlerContext) {
  const raw = readRawInput(ctx);
  const limit = Math.max(
    1,
    Math.min(
      MAX_SHELF_CANDIDATES,
      typeof raw.limit === "number" ? Math.floor(raw.limit) : MAX_SHELF_CANDIDATES,
    ),
  );
  const scan = readSourceScan(ctx);
  const dismissed = readDismissedSources(ctx);
  const destination = readLastDestination(ctx);
  const preserveFolderNames =
    ctx.operations.settings.get("library-gatherer-v2.preserve-folder-names", true) !== false;
  const candidates = (scan?.candidates ?? []).filter(
    (candidate) => !isDismissed(candidate, dismissed),
  );
  const usedIds = new Set<string>();
  const items = candidates.slice(0, limit).map((candidate) => {
    let id = sourceRowId(candidate.path);
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${sourceRowId(candidate.path)}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    return {
      id,
      label: clippedText(candidate.path, V2_SHELF_MAX_LABEL_LENGTH),
      status: {
        tone: candidate.truncated ? ("warn" as const) : ("info" as const),
        label: `${candidate.files.toLocaleString("en-US")} file${
          candidate.files === 1 ? "" : "s"
        }`,
      },
      lines: [
        {
          id: "into",
          label: "Into",
          value: clippedText(
            destination?.path ?? "Choose in Library Gatherer",
            V2_SHELF_MAX_VALUE_LENGTH,
          ),
        },
        {
          id: "names",
          label: "Folder names",
          value: preserveFolderNames ? "kept" : "dropped",
        },
        {
          id: "size",
          label: "Size",
          value: formatBytes(candidate.bytes),
        },
        {
          id: "duplicates",
          label: "Duplicates",
          value:
            candidate.duplicates > 0
              ? `${candidate.duplicates.toLocaleString("en-US")} skipped`
              : "not checked",
        },
        {
          id: "scanned",
          label: "Scanned",
          value: displayScanTime(candidate.scannedAt),
        },
        ...(candidate.truncated
          ? [
              {
                id: "truncated",
                label: "Capped at",
                value: "5,000 listings or 500 files",
                tone: "warn" as const,
              },
            ]
          : []),
      ],
      verbs: [
        {
          commandId: LIBRARY_GATHERER_V2_GATHER,
          input: {
            sourceGrantIds: [candidate.grantId],
            ...(destination ? { destGrantId: destination.grantId } : {}),
          },
        },
        {
          commandId: LIBRARY_GATHERER_V2_DISMISS_SOURCE,
          input: { path: candidate.path },
        },
      ],
    };
  });
  return immediateV2Result({
    items,
    total: candidates.length,
  } satisfies V2ShelfPage);
}

export function runDismissSource(ctx: V2HandlerContext) {
  const raw = readRawInput(ctx);
  const path = typeof raw.path === "string" ? raw.path.trim() : "";
  if (!path) {
    throw new V2OperationError(
      "input-invalid",
      "Choose a scanned source folder to dismiss.",
    );
  }
  const scan = readSourceScan(ctx);
  if (!scan?.candidates.some((candidate) => candidate.path === path)) {
    throw new V2OperationError(
      "input-invalid",
      `Folder ${JSON.stringify(path)} is not in the latest scan; run Preview Library Gather again and retry.`,
    );
  }
  const currentPaths = new Set(scan.candidates.map((candidate) => candidate.path));
  const dismissed = readDismissedSources(ctx).filter(
    (entry) => entry.path !== path && currentPaths.has(entry.path),
  );
  const next = [...dismissed, { path, dismissedAt: new Date().toISOString() }];
  ctx.operations.state.write(
    DISMISSED_SOURCES_KEY,
    next.slice(-MAX_DISMISSED_SOURCES),
  );
  return immediateV2Result({
    path,
    dismissed: true,
  } satisfies LibraryGathererV2DismissSourceResult);
}

/** Register every gather command on a v2 host. */
export function registerLibraryGathererV2Handlers(host: ExtensionV2Host): void {
  host.registerHandler(LIBRARY_GATHERER_V2_ID, LIBRARY_GATHERER_V2_PREVIEW, runPreviewGather);
  host.registerHandler(LIBRARY_GATHERER_V2_ID, LIBRARY_GATHERER_V2_GATHER, runGather);
  host.registerHandler(LIBRARY_GATHERER_V2_ID, LIBRARY_GATHERER_V2_LIST_SHELF, runListShelf);
  host.registerHandler(
    LIBRARY_GATHERER_V2_ID,
    LIBRARY_GATHERER_V2_DISMISS_SOURCE,
    runDismissSource,
  );
}
