import {
  immediateV2Result,
  isV2JobCancellation,
  reviewV2Result,
  V2OperationError,
  type ExtensionV2Host,
  type V2HandlerContext,
  type V2ShelfPage,
} from "yard-core";

import {
  DROP_RULES_V2_APPLY,
  DROP_RULES_V2_ID,
  DROP_RULES_V2_LIST_SHELF,
  DROP_RULES_V2_OPEN_SETTINGS,
  DROP_RULES_V2_PREPARE_DRAG,
  DROP_RULES_V2_PREVIEW,
  DROP_RULES_V2_SETTINGS,
  DROP_RULES_V2_UNDO_DROP,
} from "./definition";
import {
  DEFAULT_RENAME_PATTERN,
  MAX_DROP_FILES,
  planDropNames,
  type DropRuleSettings,
} from "./policy";

/**
 * Drop Rules v2 command handlers (Yard Tools context, D6 #181).
 *
 * Control what happens when a sound leaves Foleyard. The drop payload
 * (Library IDs + destination/staging grants) arrives as command input;
 * drop-scope availability (a validated OS drop) is enforced by the host
 * before the handler runs, and the declared `drop:read`/`drop:modify`
 * permissions gate execution the same way.
 *
 * - `preview` settles immediately: plans output names, no side effects.
 * - `apply` in `direct` mode returns a review plan; `apply`/`job` copy
 *   each planned file into the destination grant (never overwrites: a
 *   colliding name fails with a reason) and write the used-sounds
 *   report when `mark-used` is on. Cancellation disposes job-owned
 *   partials and rethrows so the job settles cancelled, never as a
 *   misleading success.
 * - `prepare-drag` stages the dragged sounds into the staging grant for
 *   drag-out, in one batch; when no copy or rename is needed for a file
 *   it hands back the Library path unstaged, and when staging is needed
 *   but no grant arrived it reports `needsStaging` so the caller can
 *   mint one and retry. One grant can serve many drags: each drag names
 *   its own `stagingSubdirectory` folder inside the granted root.
 * - `open-settings` settles immediately with the settings surface.
 * - `list-shelf` reads the bounded recent-drop history as a
 *   `V2ShelfPage`; `undo-drop` deletes one copy the tool made through
 *   the authorized output-delete op and forgets the entry.
 *
 * No v1 imports, no direct filesystem access, no raw staging paths:
 * every effect runs through the invocation's v2 operation services.
 */

export type DropRulesV2PreviewResult = {
  fileIds: string[];
  outputNames: string[];
  warnings: string[];
  missing: string[];
};

export type DropRulesV2ApplyResult = {
  copied: number;
  skipped: string[];
  missing: string[];
  failedFiles: string[];
  failedReasons: string[];
  usedReportWritten: boolean;
  warnings: string[];
};

export type DropRulesV2PrepareDragResult = {
  /** Prepared file ids, in drag order; `dragPaths` and `outputNames` align by index. */
  fileIds: string[];
  outputNames: string[];
  dragPaths: string[];
  /** How many drag paths are staged copies; the rest are Library sources. */
  staged: number;
  /**
   * True only when the configured rules would stage copies and the call
   * carried no staging grant: nothing was prepared, and the caller retries
   * with `stagingGrantId` (plus `stagingSubdirectory` for its own folder).
   * A drag that needs no staging, or that staged, reports false.
   */
  needsStaging: boolean;
  missing: string[];
  failed: string[];
  failedReasons: string[];
};

function readSettings(ctx: V2HandlerContext): DropRuleSettings {
  const get = ctx.operations.settings.get.bind(ctx.operations.settings);
  const copyOnDrop = get("drop-rules-v2.copy-on-drop", true);
  const renameOnDrop = get("drop-rules-v2.rename-on-drop", true);
  const renamePattern = get("drop-rules-v2.rename-pattern", DEFAULT_RENAME_PATTERN);
  const markUsed = get("drop-rules-v2.mark-used", true);
  return {
    copyOnDrop: typeof copyOnDrop === "boolean" ? copyOnDrop : true,
    renameOnDrop: typeof renameOnDrop === "boolean" ? renameOnDrop : true,
    renamePattern:
      typeof renamePattern === "string" && renamePattern.length > 0
        ? renamePattern
        : DEFAULT_RENAME_PATTERN,
    markUsed: typeof markUsed === "boolean" ? markUsed : true,
  };
}

function readDropInput(ctx: V2HandlerContext): {
  fileIds: string[];
  destGrantId: string | null;
  settings: DropRuleSettings;
} {
  const raw =
    typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
      ? (ctx.invocation.input as Record<string, unknown>)
      : {};
  const seen = new Set<string>();
  const fileIds: string[] = [];
  for (const id of Array.isArray(raw.fileIds) ? raw.fileIds : []) {
    if (typeof id === "string" && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      fileIds.push(id);
    }
  }
  if (fileIds.length === 0) {
    throw new V2OperationError(
      "input-invalid",
      "No dropped sounds were provided; drop sounds onto the target and retry.",
    );
  }
  if (fileIds.length > MAX_DROP_FILES) {
    throw new V2OperationError(
      "input-invalid",
      `This drop holds ${fileIds.length} sounds; the limit is ${MAX_DROP_FILES}. Drop fewer sounds and retry.`,
    );
  }
  const stored = readSettings(ctx);
  return {
    fileIds,
    destGrantId:
      typeof raw.destGrantId === "string" && raw.destGrantId.trim().length > 0
        ? raw.destGrantId
        : null,
    settings: {
      copyOnDrop: typeof raw.copyOnDrop === "boolean" ? raw.copyOnDrop : stored.copyOnDrop,
      renameOnDrop: typeof raw.renameOnDrop === "boolean" ? raw.renameOnDrop : stored.renameOnDrop,
      renamePattern:
        typeof raw.renamePattern === "string" && raw.renamePattern.length > 0
          ? raw.renamePattern
          : stored.renamePattern,
      markUsed: typeof raw.markUsed === "boolean" ? raw.markUsed : stored.markUsed,
    },
  };
}

type LiveDropFile = {
  fileId: string;
  sourcePath: string;
  filename: string;
  format: string | null;
};

/** Resolve dropped IDs against the Library index; unknown IDs report as missing, never silent. */
function resolveLiveFiles(ctx: V2HandlerContext, fileIds: string[]): { live: LiveDropFile[]; missing: string[] } {
  const live: LiveDropFile[] = [];
  const missing: string[] = [];
  for (const id of fileIds) {
    const record = ctx.operations.library.getFile(id);
    if (!record) {
      missing.push(id);
      continue;
    }
    live.push({
      fileId: record.id,
      sourcePath: record.path,
      filename: record.filename || `${record.id}.bin`,
      format: record.format ?? null,
    });
  }
  return { live, missing };
}

function failInvalid(message: string): never {
  throw new V2OperationError("input-invalid", message);
}

function inputRecord(ctx: V2HandlerContext): Record<string, unknown> {
  return typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
    ? (ctx.invocation.input as Record<string, unknown>)
    : {};
}

export type DropRulesV2RecentDrop = {
  id: string;
  fileId: string;
  filename: string;
  outputName: string;
  /** copied = same-name copy; renamed = the output name differs. */
  kind: "copied" | "renamed";
  /** Destination grant the copy was written to; undo needs it live. */
  destGrantId: string;
  usedReportWritten: boolean;
  at: string;
};

/**
 * Recent drops live in extension state (the settings table, namespaced by
 * extension) so the shelf survives a restart. Grants do not: the stored
 * grant ID is only usable while that grant is live in this process, so
 * an undo after a restart fails with the grant's own typed reason while
 * the row stays visible. Bounded oldest-dropped-first.
 */
export const RECENT_DROPS_KEY = "recent-drops";
export const MAX_RECENT_DROPS = 20;

function readRecentDrops(ctx: V2HandlerContext): DropRulesV2RecentDrop[] {
  const raw = ctx.operations.state.read(RECENT_DROPS_KEY);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is DropRulesV2RecentDrop => {
      if (typeof entry !== "object" || entry === null) return false;
      const value = entry as Partial<DropRulesV2RecentDrop>;
      return (
        typeof value.id === "string" &&
        value.id.length > 0 &&
        typeof value.fileId === "string" &&
        typeof value.filename === "string" &&
        value.filename.length > 0 &&
        typeof value.outputName === "string" &&
        value.outputName.length > 0 &&
        (value.kind === "copied" || value.kind === "renamed") &&
        typeof value.destGrantId === "string" &&
        value.destGrantId.length > 0 &&
        typeof value.usedReportWritten === "boolean" &&
        typeof value.at === "string"
      );
    })
    .slice(0, MAX_RECENT_DROPS);
}

function writeRecentDrops(
  ctx: V2HandlerContext,
  drops: DropRulesV2RecentDrop[],
): void {
  ctx.operations.state.write(RECENT_DROPS_KEY, drops.slice(0, MAX_RECENT_DROPS));
}

/** Record one successful execution batch, newest first, bounded. */
function recordRecentDrops(
  ctx: V2HandlerContext,
  copied: Array<{ fileId: string; filename: string; outputName: string }>,
  destGrantId: string,
  usedReportWritten: boolean,
): void {
  if (copied.length === 0) return;
  const at = new Date().toISOString();
  const entries: DropRulesV2RecentDrop[] = copied.map((file, index) => ({
    id: `${ctx.invocation.invocationId}:${index}`,
    fileId: file.fileId,
    filename: file.filename,
    outputName: file.outputName,
    kind: file.outputName === file.filename ? "copied" : "renamed",
    destGrantId,
    usedReportWritten,
    at,
  }));
  writeRecentDrops(ctx, [...entries, ...readRecentDrops(ctx)]);
}

export function runPreview(ctx: V2HandlerContext) {
  const { fileIds, settings } = readDropInput(ctx);
  const { live, missing } = resolveLiveFiles(ctx, fileIds);
  if (live.length === 0) {
    failInvalid(
      `None of the dropped sounds are still in the Library (${missing.length} missing); refresh the drop and retry.`,
    );
  }
  const planned = planDropNames(
    live.map((file) => ({
      fileId: file.fileId,
      sourcePath: file.sourcePath,
      filename: file.filename,
      format: file.format,
    })),
    settings,
  );
  return immediateV2Result({
    fileIds: planned.map((file) => file.fileId),
    outputNames: planned.map((file) => file.outputName),
    warnings: missing.map((id) => `Sound "${id}" is no longer in the Library and is skipped.`),
    missing,
  } satisfies DropRulesV2PreviewResult);
}

export async function runApply(ctx: V2HandlerContext) {
  const { fileIds, destGrantId, settings } = readDropInput(ctx);
  const { live, missing } = resolveLiveFiles(ctx, fileIds);
  if (live.length === 0) {
    failInvalid(
      `None of the dropped sounds are still in the Library (${missing.length} missing); refresh the drop and retry.`,
    );
  }
  const planned = planDropNames(
    live.map((file) => ({
      fileId: file.fileId,
      sourcePath: file.sourcePath,
      filename: file.filename,
      format: file.format,
    })),
    settings,
  );

  if (ctx.runMode === "direct") {
    const summary = `Drop ${live.length} sound${live.length === 1 ? "" : "s"} with Drop Rules`;
    const prepared = ctx.operations.plans.prepare({
      targets: { fileIds: live.map((file) => file.fileId) },
      options: {
        fileIds,
        destGrantId,
        copyOnDrop: settings.copyOnDrop,
        renameOnDrop: settings.renameOnDrop,
        renamePattern: settings.renamePattern,
        markUsed: settings.markUsed,
      },
      ...(destGrantId ? { grantIds: [destGrantId] } : {}),
      preview: {
        summary,
        tables: [
          {
            id: "drops",
            title: "Drops",
            columns: ["Sound", "Drop name", "Status"],
            rows: planned.map((file) => [file.filename, file.outputName, "ready"]),
          },
        ],
        notices: [
          ...missing.map((id) => ({
            tone: "warning" as const,
            message: `Sound "${id}" is no longer in the Library and is skipped.`,
          })),
          {
            tone: "info" as const,
            message:
              "Existing destination files are never overwritten: colliding names fail with a reason instead.",
          },
        ],
        details: {
          sources: planned.map((file) => file.fileId),
          names: planned.map((file) => file.outputName),
          destination: destGrantId,
          conflicts: [] as string[],
          missing,
        },
        reversibility: "irreversible-files" as const,
        reversibilityNote:
          "Dropped copies stay in the destination. Cancelling removes only unfinished job-owned output; unrelated files are never deleted.",
      },
    });
    return reviewV2Result(prepared.planId, summary, prepared.expiresAt);
  }

  const applyOptions = ctx.plan?.options as
    | { fileIds?: unknown; destGrantId?: unknown }
    | undefined;
  const grantId =
    (typeof applyOptions?.destGrantId === "string" && applyOptions.destGrantId) || destGrantId;
  if (!grantId) {
    failInvalid("Choose a destination folder for the drop: run the preview again with a destination grant.");
  }

  const skipped: string[] = [];
  const failedFiles: string[] = [];
  const failedReasons: string[] = [];
  const copied: Array<{
    fileId: string;
    sourcePath: string;
    outputPath: string;
    filename: string;
    outputName: string;
  }> = [];
  let done = 0;
  const total = planned.length + (settings.markUsed ? 1 : 0);

  const cancelled = async (error: unknown): Promise<never> => {
    await ctx.operations.workspace.dispose();
    throw error;
  };

  try {
    for (const file of planned) {
      try {
        ctx.operations.jobs.throwIfCancelled();
      } catch (error) {
        await cancelled(error);
      }
      const record = ctx.operations.library.getFile(file.fileId);
      if (!record) {
        missing.push(file.fileId);
        done += 1;
        ctx.operations.jobs.reportProgress(done, total);
        continue;
      }
      const shouldCopy = settings.copyOnDrop || file.outputName !== file.filename;
      if (!shouldCopy) {
        skipped.push(file.filename);
        done += 1;
        ctx.operations.jobs.reportProgress(done, total);
        continue;
      }
      try {
        const created = await ctx.operations.files.copyToOutput(file.fileId, file.outputName, grantId);
        copied.push({
          fileId: file.fileId,
          sourcePath: file.sourcePath,
          outputPath: created.path,
          filename: file.filename,
          outputName: file.outputName,
        });
      } catch (error) {
        if (isV2JobCancellation(error)) await cancelled(error);
        const reason = error instanceof Error ? error.message : String(error);
        if (/not in the Library index/i.test(reason)) {
          missing.push(file.fileId);
        } else {
          failedFiles.push(file.filename);
          failedReasons.push(`"${file.filename}": ${reason}`);
        }
      }
      done += 1;
      ctx.operations.jobs.reportProgress(done, total);
    }

    let usedReportWritten = false;
    if (settings.markUsed) {
      try {
        ctx.operations.jobs.throwIfCancelled();
      } catch (error) {
        await cancelled(error);
      }
      const report = JSON.stringify(
        { updatedAt: new Date().toISOString(), files: copied },
        null,
        2,
      );
      try {
        await ctx.operations.files.createOutputText(grantId, "foleyard-used.json", report);
        usedReportWritten = true;
      } catch (error) {
        // The used report is bookkeeping: a collision on a previous
        // report never fails the drop itself.
        skipped.push("foleyard-used.json");
        failedReasons.push(
          `"foleyard-used.json": used report not written: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      done += 1;
      ctx.operations.jobs.reportProgress(done, total);
    }

    recordRecentDrops(ctx, copied, grantId, usedReportWritten);
    return immediateV2Result({
      copied: copied.length,
      skipped,
      missing,
      failedFiles,
      failedReasons,
      usedReportWritten,
      warnings: missing.map((id) => `Sound "${id}" is no longer in the Library and is skipped.`),
    } satisfies DropRulesV2ApplyResult);
  } catch (error) {
    if (isV2JobCancellation(error)) await cancelled(error);
    throw error;
  }
}

/** One prepare-drag run: batch `fileIds`, or the legacy single `fileId`. */
function readPrepareDragFileIds(raw: Record<string, unknown>): string[] {
  const seen = new Set<string>();
  const fileIds: string[] = [];
  const push = (id: unknown): void => {
    if (typeof id === "string" && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      fileIds.push(id);
    }
  };
  if (Array.isArray(raw.fileIds)) {
    for (const id of raw.fileIds) push(id);
  }
  push(raw.fileId);
  return fileIds;
}

export async function runPrepareDrag(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const fileIds = readPrepareDragFileIds(raw);
  if (fileIds.length === 0) {
    failInvalid("No sound was provided for drag-out; drop a sound onto the target and retry.");
  }
  if (fileIds.length > MAX_DROP_FILES) {
    failInvalid(
      `This drag holds ${fileIds.length} sounds; the limit is ${MAX_DROP_FILES}. Drag fewer sounds and retry.`,
    );
  }
  const stagingGrantId =
    typeof raw.stagingGrantId === "string" && raw.stagingGrantId.trim().length > 0
      ? raw.stagingGrantId
      : null;
  // Optional single folder inside the staging grant, so one session grant can
  // hold one folder per drag and staged names never collide across drags.
  const stagingSubdirectory =
    typeof raw.stagingSubdirectory === "string" && raw.stagingSubdirectory.trim().length > 0
      ? raw.stagingSubdirectory.trim()
      : null;
  const stored = readSettings(ctx);
  const settings: DropRuleSettings = {
    copyOnDrop: typeof raw.copyOnDrop === "boolean" ? raw.copyOnDrop : stored.copyOnDrop,
    renameOnDrop: typeof raw.renameOnDrop === "boolean" ? raw.renameOnDrop : stored.renameOnDrop,
    renamePattern:
      typeof raw.renamePattern === "string" && raw.renamePattern.length > 0
        ? raw.renamePattern
        : stored.renamePattern,
    markUsed: typeof raw.markUsed === "boolean" ? raw.markUsed : stored.markUsed,
  };
  const { live, missing } = resolveLiveFiles(ctx, fileIds);
  if (live.length === 0) {
    failInvalid(
      `None of the dragged sounds are still in the Library (${missing.length} missing); refresh the selection and retry.`,
    );
  }
  const planned = planDropNames(
    live.map((file) => ({
      fileId: file.fileId,
      sourcePath: file.sourcePath,
      filename: file.filename,
      format: file.format,
    })),
    settings,
  );
  // The unstaged fast path copies nothing, so a staging grant is only
  // required when at least one file needs a stage. Without one, report that
  // need as a result so a caller that can mint a grant (the desktop app)
  // retries instead of treating a normal drag as an error.
  const needsStaging = planned.some(
    (file) => settings.copyOnDrop || file.outputName !== file.filename,
  );
  if (needsStaging && !stagingGrantId) {
    return immediateV2Result({
      fileIds: [],
      outputNames: [],
      dragPaths: [],
      staged: 0,
      needsStaging: true,
      missing,
      failed: [],
      failedReasons: [],
    } satisfies DropRulesV2PrepareDragResult);
  }

  const prepared: DropRulesV2PrepareDragResult = {
    fileIds: [],
    outputNames: [],
    dragPaths: [],
    staged: 0,
    needsStaging: false,
    missing,
    failed: [],
    failedReasons: [],
  };

  for (const [index, file] of planned.entries()) {
    const source = live[index]!;
    if (!settings.copyOnDrop && file.outputName === source.filename) {
      prepared.fileIds.push(file.fileId);
      prepared.outputNames.push(file.outputName);
      prepared.dragPaths.push(file.sourcePath);
      continue;
    }
    try {
      const created = await ctx.operations.files.copyToOutput(
        file.fileId,
        file.outputName,
        stagingGrantId!,
        stagingSubdirectory ? { subdirectory: stagingSubdirectory } : undefined,
      );
      prepared.fileIds.push(file.fileId);
      prepared.outputNames.push(file.outputName);
      prepared.dragPaths.push(created.path);
      prepared.staged += 1;
    } catch (error) {
      if (isV2JobCancellation(error)) {
        await ctx.operations.workspace.dispose();
        throw error;
      }
      // One failed stage never strands the drag: the caller falls back to
      // the raw indexed path for this file and still drags every other one.
      prepared.failed.push(file.fileId);
      prepared.failedReasons.push(
        `"${file.filename}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return immediateV2Result(prepared);
}

export type DropRulesV2UndoDropResult = {
  removed: number;
  outputName: string;
};

/**
 * The Drop Rules shelf: recent successful drops as rows. Copy and rename
 * are the tool's only real outcomes, so the status word is "Copied" or
 * "Renamed"; "Delete copy" maps to `undo-drop`, which deletes the copy
 * through the authorized output-delete op. `total` is the whole bounded
 * history so the badge and "Show N more" agree.
 */
export function runListShelf(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const limit = Math.max(
    1,
    Math.min(
      MAX_RECENT_DROPS,
      typeof raw.limit === "number" ? Math.floor(raw.limit) : MAX_RECENT_DROPS,
    ),
  );
  const history = readRecentDrops(ctx);
  const items = history.slice(0, limit).map((entry) => ({
    id: entry.id,
    label: entry.filename,
    status:
      entry.kind === "copied"
        ? { tone: "success" as const, label: "Copied" }
        : { tone: "muted" as const, label: "Renamed" },
    lines: [
      { id: "as", label: "As", value: entry.outputName },
      { id: "at", label: "Dropped", value: entry.at },
      {
        id: "used",
        label: "Marked used",
        value: entry.usedReportWritten ? "yes" : "no",
      },
    ],
    verbs: [
      {
        commandId: DROP_RULES_V2_UNDO_DROP,
        input: { dropId: entry.id, destGrantId: entry.destGrantId },
      },
    ],
  }));
  return immediateV2Result({ items, total: history.length } satisfies V2ShelfPage);
}

export async function runUndoDrop(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const dropId = typeof raw.dropId === "string" ? raw.dropId.trim() : "";
  if (!dropId) {
    failInvalid("Choose a recent drop to undo; the shelf row supplies its id.");
  }
  const destGrantId =
    typeof raw.destGrantId === "string" ? raw.destGrantId.trim() : "";
  if (!destGrantId) {
    failInvalid(
      "This row has no destination grant, so its copy cannot be deleted; refresh the shelf and retry.",
    );
  }
  const history = readRecentDrops(ctx);
  const entry = history.find((candidate) => candidate.id === dropId);
  if (!entry) {
    failInvalid(
      `Drop ${JSON.stringify(dropId)} is no longer in the recent drops list; refresh the shelf and retry.`,
    );
  }
  if (entry.destGrantId !== destGrantId) {
    failInvalid(
      "The destination grant does not match this drop; refresh the shelf and retry.",
    );
  }
  await ctx.operations.files.deleteOutput(destGrantId, entry.outputName);
  writeRecentDrops(
    ctx,
    history.filter((candidate) => candidate.id !== dropId),
  );
  return immediateV2Result({
    removed: 1,
    outputName: entry.outputName,
  } satisfies DropRulesV2UndoDropResult);
}

export function runOpenSettings(): ReturnType<typeof immediateV2Result> {
  return immediateV2Result({ settings: [...DROP_RULES_V2_SETTINGS] });
}

/** Register all four drop-rules commands on a v2 host. */
export function registerDropRulesV2Handlers(host: ExtensionV2Host): void {
  host.registerHandler(DROP_RULES_V2_ID, DROP_RULES_V2_PREVIEW, runPreview);
  host.registerHandler(DROP_RULES_V2_ID, DROP_RULES_V2_APPLY, (ctx) => runApply(ctx));
  host.registerHandler(DROP_RULES_V2_ID, DROP_RULES_V2_PREPARE_DRAG, (ctx) => runPrepareDrag(ctx));
  host.registerHandler(DROP_RULES_V2_ID, DROP_RULES_V2_OPEN_SETTINGS, runOpenSettings);
  host.registerHandler(DROP_RULES_V2_ID, DROP_RULES_V2_LIST_SHELF, runListShelf);
  host.registerHandler(DROP_RULES_V2_ID, DROP_RULES_V2_UNDO_DROP, (ctx) => runUndoDrop(ctx));
}
