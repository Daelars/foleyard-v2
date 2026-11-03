import {
  extendedOperationsOf,
  immediateV2Result,
  isV2JobCancellation,
  V2OperationError,
  type ExtensionV2Host,
  type IndexedAudioFile,
  type V2HandlerContext,
  type V2ShelfPage,
  type V2TagAttachment,
} from "yard-core";

import {
  AUTO_TAG_V2_CLAP_STATUS,
  AUTO_TAG_V2_COVERAGE_HISTORY,
  AUTO_TAG_V2_COVERAGE_SUMMARY,
  AUTO_TAG_V2_DISMISS_CANDIDATE,
  AUTO_TAG_V2_DOWNLOAD_MODEL,
  AUTO_TAG_V2_FIND_SIMILAR,
  AUTO_TAG_V2_ID,
  AUTO_TAG_V2_LIST_CANDIDATES,
  AUTO_TAG_V2_LIST_ORIGINS,
  AUTO_TAG_V2_LIST_SHELF,
  AUTO_TAG_V2_LATEST_ARRIVALS,
  AUTO_TAG_V2_MERGE_TAG,
  AUTO_TAG_V2_PREVIEW,
  AUTO_TAG_V2_PROMOTE_CANDIDATE,
  AUTO_TAG_V2_RECORD_COVERAGE,
  AUTO_TAG_V2_REMOVE_BY_ORIGIN,
  AUTO_TAG_V2_RENAME_TAG,
  AUTO_TAG_V2_REPAIR_PROMOTED_ORIGINS,
  AUTO_TAG_V2_TAG_FILES,
  AUTO_TAG_V2_TAG_SEMANTIC,
} from "./definition";
import { clapPrompt, CLAP_MODEL_ID, rankLabels } from "./semantic";
import {
  AUTO_TAG_ORIGIN,
  MAX_CANDIDATES,
  MAX_PROMOTE_FILES,
  MAX_QUEUE_FILES,
  MAX_TAG_FILES,
  SEED_RULES,
  cleanCandidateWord,
  filenameMatchesToken,
  tagsForFilename,
  unmatchedTokens,
} from "./rules";

/**
 * Auto Tag v2 command handlers (Yard Tools context, #190).
 *
 * Deterministic filename-rule tagging through the v2 tag operations, so
 * every write lands marked deterministic and manual tags stay
 * untouchable (the repository upgrades to manual, never away from it).
 *
 * - `preview` settles immediately: plan lines, untagged files, and the
 *   distinct uncovered words feeding the candidate queue. No writes.
 * - `tag-files` in `direct` mode tags synchronously and settles
 *   immediately; in `job` mode it walks the files with progress and
 *   honours cancellation, settling when the walk completes. Unknown IDs
 *   report as missing and per-file failures carry reasons; neither
 *   fails the whole run.
 */

export type AutoTagV2PreviewResult = {
  planned: string[];
  untaggedFileIds: string[];
  candidates: string[];
  missing: string[];
  taggedCount: number;
};

export type AutoTagV2TagFilesResult = {
  tagged: number;
  attached: number;
  skipped: string[];
  missing: string[];
  failedFiles: string[];
  failedReasons: string[];
  semanticTagged?: number;
  semanticAttached?: number;
};

function readFileIds(ctx: V2HandlerContext): string[] {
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
      "No sounds were provided; pass fileIds and retry.",
    );
  }
  if (fileIds.length > MAX_TAG_FILES) {
    throw new V2OperationError(
      "input-invalid",
      `This batch holds ${fileIds.length} sounds; the limit is ${MAX_TAG_FILES}. Tag fewer sounds and retry.`,
    );
  }
  return fileIds;
}

type LiveTagFile = { fileId: string; filename: string };

function inputRecord(ctx: V2HandlerContext): Record<string, unknown> {
  return typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
    ? (ctx.invocation.input as Record<string, unknown>)
    : {};
}

/**
 * Post-scan arrival jobs carry both a batch id and the scan start time. The
 * trigger records one coverage snapshot after every job in that batch has
 * settled, so per-job snapshots would multiply the same aggregate 32×.
 * Manual runs carry neither field and keep recording at the end of the run.
 */
function isScanArrivalJob(ctx: V2HandlerContext): boolean {
  const input = inputRecord(ctx);
  return typeof input.batchId === "string" && typeof input.scanStartedAt === "string";
}

const CUSTOM_RULES_KEY = "deterministic-rules";

function readRules(ctx: V2HandlerContext): Array<{ tok: string; tags: string[] }> {
  const raw = ctx.operations.state.read(CUSTOM_RULES_KEY);
  const custom = Array.isArray(raw)
    ? raw.filter(
        (entry): entry is { tok: string; tags: string[] } =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { tok?: unknown }).tok === "string" &&
          Array.isArray((entry as { tags?: unknown }).tags) &&
          (entry as { tags: unknown[] }).tags.every((tag) => typeof tag === "string"),
      )
    : [];
  const byToken = new Map(SEED_RULES.map((rule) => [rule.tok, { ...rule, tags: [...rule.tags] }]));
  for (const rule of custom) byToken.set(rule.tok, { tok: rule.tok, tags: [...rule.tags] });
  return [...byToken.values()];
}

/** Resolve IDs against the Library index; unknown IDs report as missing, never silent. */
function resolveLiveFiles(ctx: V2HandlerContext, fileIds: string[]): { live: LiveTagFile[]; missing: string[] } {
  const live: LiveTagFile[] = [];
  const missing: string[] = [];
  const byId = new Map(ctx.operations.library.getFiles(fileIds).map((record) => [record.id, record]));
  for (const id of fileIds) {
    const record = byId.get(id);
    if (!record) {
      missing.push(id);
      continue;
    }
    live.push({ fileId: record.id, filename: record.filename || `${record.id}.bin` });
  }
  return { live, missing };
}

/** Liveness the handler already resolved, so attach batches skip per-row lookups. */
function liveIdsOf(files: readonly LiveTagFile[]): ReadonlySet<string> {
  return new Set(files.map((file) => file.fileId));
}

export type PromoteTargetWalk = {
  targets: LiveTagFile[];
  scanned: number;
  truncated: boolean;
};

/**
 * Walk the whole library for a promotion token. Promotion is not bounded by
 * a selection, so the walk runs to the last page; `maxFiles` only stops a
 * runaway walk, and hitting it reports `truncated` instead of ending
 * silently. Exported so the bound is testable without a 50k-file fixture.
 */
export function collectPromoteTargets(
  listPage: (
    cursor: string | null,
    limit: number,
  ) => { files: IndexedAudioFile[]; nextCursor: string | null },
  token: string,
  maxFiles: number = MAX_PROMOTE_FILES,
): PromoteTargetWalk {
  const targets: LiveTagFile[] = [];
  let scanned = 0;
  let truncated = false;
  let cursor: string | null = null;
  do {
    const page = listPage(cursor, 500);
    scanned += page.files.length;
    for (const file of page.files) {
      if (file.removedAt !== null) continue;
      const filename = file.filename || `${file.id}.bin`;
      if (!filenameMatchesToken(filename, token)) continue;
      if (targets.length >= maxFiles) {
        // A further match exists beyond the bound: report it, do not hide it.
        truncated = true;
        break;
      }
      targets.push({ fileId: file.id, filename });
    }
    if (truncated) break;
    cursor = page.nextCursor;
  } while (cursor);
  return { targets, scanned, truncated };
}

export type AutoTagCandidateSource =
  | "filename_token"
  | "clap_suggestion"
  | "similar_audio_cluster";

export type AutoTagCandidateRecord = {
  id: string;
  label: string;
  source: AutoTagCandidateSource;
  confidence: number | null;
  exampleFileIds: string[];
  occurrenceCount: number;
  status: "pending" | "promoted" | "dismissed";
  createdAt: string;
  updatedAt: string;
};

const CANDIDATES_KEY = "candidates-v2";
const CANDIDATES_MINED_KEY = "candidates-mined";
const PROMOTED_TAGS_KEY = "promoted-tags";
const LATEST_ARRIVALS_KEY = "latest-arrivals";
const LAST_RUN_KEY = "latest-run";

/**
 * Tags a promotion created or attached, so the origin repair can find them
 * without guessing from the filename vocabulary. Older promotes predate
 * this record; the repair falls back to promoted candidates, stored rules
 * and an explicit `word`.
 */
export type PromotedTagRecord = { word: string; tagId: string; at: string };

function readPromotedTags(ctx: V2HandlerContext): PromotedTagRecord[] {
  const raw = ctx.operations.state.read(PROMOTED_TAGS_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is PromotedTagRecord => {
    if (typeof entry !== "object" || entry === null) return false;
    const value = entry as Partial<PromotedTagRecord>;
    return (
      typeof value.word === "string" &&
      typeof value.tagId === "string" &&
      typeof value.at === "string"
    );
  });
}

function recordPromotedTag(ctx: V2HandlerContext, word: string, tagId: string): void {
  const now = new Date().toISOString();
  const entries = readPromotedTags(ctx).filter((entry) => entry.word !== word);
  entries.push({ word, tagId, at: now });
  ctx.operations.state.write(PROMOTED_TAGS_KEY, entries.slice(-500));
}

export type LastRunSummary = {
  at: string;
  command: "tag-files" | "tag-semantic";
  tagged: number;
  attached: number;
  skipped: number;
  missing: number;
  failed: number;
};

function candidateId(source: AutoTagCandidateSource, label: string): string {
  return `${source}:${label}`;
}

/** What the most recent tagging run did, so the board can report counts jobs strip from HTTP. */
function recordLastRun(ctx: V2HandlerContext, summary: Omit<LastRunSummary, "at">): void {
  ctx.operations.state.write(LAST_RUN_KEY, { ...summary, at: new Date().toISOString() });
}

function readLastRun(ctx: V2HandlerContext): LastRunSummary | null {
  const raw = ctx.operations.state.read(LAST_RUN_KEY);
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (value.command !== "tag-files" && value.command !== "tag-semantic") return null;
  if (typeof value.at !== "string") return null;
  const count = (key: string): number =>
    typeof value[key] === "number" ? Math.max(0, Math.floor(value[key] as number)) : 0;
  return {
    at: value.at,
    command: value.command,
    tagged: count("tagged"),
    attached: count("attached"),
    skipped: count("skipped"),
    missing: count("missing"),
    failed: count("failed"),
  };
}

function readCandidates(ctx: V2HandlerContext): AutoTagCandidateRecord[] {
  const raw = ctx.operations.state.read(CANDIDATES_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is AutoTagCandidateRecord => {
    if (typeof entry !== "object" || entry === null) return false;
    const value = entry as Partial<AutoTagCandidateRecord>;
    return (
      typeof value.id === "string" &&
      typeof value.label === "string" &&
      (value.source === "filename_token" || value.source === "clap_suggestion" || value.source === "similar_audio_cluster") &&
      Array.isArray(value.exampleFileIds) &&
      typeof value.occurrenceCount === "number" &&
      (value.status === "pending" || value.status === "promoted" || value.status === "dismissed") &&
      typeof value.createdAt === "string" &&
      typeof value.updatedAt === "string"
    );
  });
}

function writeCandidates(ctx: V2HandlerContext, candidates: AutoTagCandidateRecord[]): void {
  ctx.operations.state.write(CANDIDATES_KEY, candidates.slice(0, MAX_CANDIDATES * 3));
}

function upsertCandidateSuggestions(
  ctx: V2HandlerContext,
  suggestions: Array<{
    label: string;
    source: AutoTagCandidateSource;
    confidence?: number | null;
    fileId: string;
  }>,
): void {
  if (suggestions.length === 0) return;
  const now = new Date().toISOString();
  const current = readCandidates(ctx);
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  for (const suggestion of suggestions) {
    const id = candidateId(suggestion.source, suggestion.label);
    const existing = byId.get(id);
    if (existing) {
      if (existing.status !== "pending") continue;
      existing.occurrenceCount += 1;
      if (!existing.exampleFileIds.includes(suggestion.fileId) && existing.exampleFileIds.length < 12) {
        existing.exampleFileIds.push(suggestion.fileId);
      }
      existing.confidence = Math.max(existing.confidence ?? 0, suggestion.confidence ?? 0) || null;
      existing.updatedAt = now;
      continue;
    }
    const record: AutoTagCandidateRecord = {
      id,
      label: suggestion.label,
      source: suggestion.source,
      confidence: suggestion.confidence ?? null,
      exampleFileIds: [suggestion.fileId],
      occurrenceCount: 1,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };
    current.push(record);
    byId.set(id, record);
  }
  writeCandidates(ctx, current);
}

function ensureFilenameCandidates(ctx: V2HandlerContext): void {
  if (readCandidates(ctx).length > 0) return;
  if (ctx.operations.state.read(CANDIDATES_MINED_KEY) === true) return;
  const rules = readRules(ctx);
  const suggestions: Array<{ label: string; source: "filename_token"; fileId: string }> = [];
  let cursor: string | null = null;
  let walked = 0;
  do {
    const page = ctx.operations.library.listPage(cursor, 500);
    const files = page.files
      .filter((file) => file.removedAt === null)
      .slice(0, MAX_QUEUE_FILES - walked);
    for (const file of files) {
      for (const label of unmatchedTokens(file.filename || `${file.id}.bin`, rules)) {
        suggestions.push({ label, source: "filename_token", fileId: file.id });
      }
    }
    walked += files.length;
    cursor = walked >= MAX_QUEUE_FILES ? null : page.nextCursor;
  } while (cursor);
  upsertCandidateSuggestions(ctx, suggestions);
  ctx.operations.state.write(CANDIDATES_MINED_KEY, true);
}

export function runPreview(ctx: V2HandlerContext) {
  const { live, missing } = resolveLiveFiles(ctx, readFileIds(ctx));
  const rules = readRules(ctx);
  const planned: string[] = [];
  const untaggedFileIds: string[] = [];
  const candidateSet = new Set<string>();
  for (const file of live) {
    const tags = tagsForFilename(file.filename, rules);
    if (tags.length === 0) {
      untaggedFileIds.push(file.fileId);
    } else {
      planned.push(`${file.filename} -> ${tags.join(", ")}`);
    }
    for (const word of unmatchedTokens(file.filename, rules)) {
      if (candidateSet.size >= 50) break;
      candidateSet.add(word);
    }
  }
  return immediateV2Result({
    planned,
    untaggedFileIds,
    candidates: [...candidateSet].sort(),
    missing,
    taggedCount: planned.length,
  } satisfies AutoTagV2PreviewResult);
}

export async function runTagFiles(ctx: V2HandlerContext) {
  const { live, missing } = resolveLiveFiles(ctx, readFileIds(ctx));
  const liveFileIds = liveIdsOf(live);
  const { tags } = extendedOperationsOf(ctx);
  const rules = readRules(ctx);
  const skipped: string[] = [];
  const failedFiles: string[] = [];
  const failedReasons: string[] = [];
  let tagged = 0;
  let attached = 0;
  let done = 0;

  const known = new Map(tags.list().map((tag) => [tag.name, tag.id]));
  const tagIdFor = (name: string): string => {
    const existing = known.get(name);
    if (existing) return existing;
    const created = tags.create(name).id;
    known.set(name, created);
    return created;
  };

  // #258: one transaction per file chunk instead of one commit per row. A
  // failed chunk is attributed to its files and the job keeps going.
  const TAG_BATCH_FILES = 100;
  let pending: Array<{ filename: string; fileId: string; names: string[] }> = [];
  const flushTagBatch = () => {
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    const entries = batch.flatMap((file) =>
      file.names.map((name) => ({
        fileId: file.fileId,
        tagId: tagIdFor(name),
        origin: "deterministic" as const,
      })),
    );
    try {
      if (tags.attachMany) {
        tags.attachMany(entries, { liveFileIds });
      } else {
        for (const entry of entries) {
          tags.attach(entry.fileId, entry.tagId, entry.origin);
        }
      }
      attached += entries.length;
      tagged += batch.length;
    } catch (error) {
      if (isV2JobCancellation(error)) throw error;
      for (const file of batch) {
        failedFiles.push(file.filename);
        failedReasons.push(
          `"${file.filename}": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    for (let index = 0; index < batch.length; index += 1) {
      done += 1;
      ctx.operations.jobs.reportProgress(done, live.length);
    }
  };

  for (const file of live) {
    try {
      ctx.operations.jobs.throwIfCancelled();
    } catch (error) {
      if (isV2JobCancellation(error)) throw error;
      throw error;
    }
    const names = tagsForFilename(file.filename, rules);
    if (names.length === 0) {
      skipped.push(file.filename);
      done += 1;
      ctx.operations.jobs.reportProgress(done, live.length);
      continue;
    }
    pending.push({ filename: file.filename, fileId: file.fileId, names });
    if (pending.length >= TAG_BATCH_FILES) flushTagBatch();
  }
  flushTagBatch();

  const filenameSuggestions = live.flatMap((file) =>
    unmatchedTokens(file.filename, rules).map((label) => ({
      label,
      source: "filename_token" as const,
      fileId: file.fileId,
    })),
  );
  upsertCandidateSuggestions(ctx, filenameSuggestions);

  let semanticTagged = 0;
  let semanticAttached = 0;
  if (ctx.runMode === "job") {
    const { analysis } = extendedOperationsOf(ctx);
    const model = analysis.modelStatus(CLAP_MODEL_ID);
    if (model.state === "ready" && model.backendAvailable) {
      const semantic = await runSemanticBatch(ctx, live, missing);
      semanticTagged = semantic.tagged;
      semanticAttached = semantic.attached;
    }
    recordArrivalBatch(ctx, live, rules);
  }

  const result = {
    tagged,
    attached,
    skipped,
    missing,
    failedFiles,
    failedReasons,
    semanticTagged,
    semanticAttached,
  } satisfies AutoTagV2TagFilesResult;
  recordLastRun(ctx, {
    command: "tag-files",
    tagged,
    attached,
    skipped: skipped.length,
    missing: missing.length,
    failed: failedFiles.length,
  });
  if (!isScanArrivalJob(ctx)) {
    recordCoverageAtBoundary(ctx, inputRecord(ctx).scanStartedAt as string | undefined);
  }
  return immediateV2Result(result);
}

export type AutoTagV2ListCandidatesResult = {
  words: string[];
  lines: string[];
  entries: string[];
  truncated: boolean;
  totalFiles: number;
};

export type AutoTagV2PromoteCandidateResult = {
  tag: string;
  tagId: string;
  attached: number;
  scanned: number;
  truncated: boolean;
  missing: string[];
};

export type AutoTagV2DismissCandidateResult = {
  word: string;
  dismissedCount: number;
};

function readCandidateWord(ctx: V2HandlerContext): string {
  const raw = inputRecord(ctx);
  const word = cleanCandidateWord(raw.word);
  if (!word) {
    throw new V2OperationError(
      "input-invalid",
      "No usable word was provided; pass a word of at least 3 letters and retry.",
    );
  }
  return word;
}

/**
 * The Auto Tag shelf: pending tag candidates as rows. Accept maps to
 * `promote-candidate` and reject to `dismiss-candidate`; the row
 * carries each command's input so the renderer never guesses a schema.
 * `total` is the pending count, so the badge and "Show N more" agree
 * even when `limit` caps the returned page. No snooze (settled).
 */
export function runListShelf(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const limit = Math.max(
    1,
    Math.min(
      MAX_CANDIDATES,
      typeof raw.limit === "number" ? Math.floor(raw.limit) : MAX_CANDIDATES,
    ),
  );
  const { tags } = extendedOperationsOf(ctx);
  ensureFilenameCandidates(ctx);
  const handled = new Set(tags.list().map((tag) => tag.name.toLowerCase()));
  const pending = readCandidates(ctx)
    .filter((entry) => entry.status === "pending" && !handled.has(entry.label))
    .sort(
      (a, b) =>
        b.occurrenceCount - a.occurrenceCount || a.label.localeCompare(b.label),
    );
  const items = pending.slice(0, limit).map((entry) => ({
    id: entry.id,
    label: entry.label,
    status: {
      tone: "info" as const,
      label: `${entry.occurrenceCount} hit${entry.occurrenceCount === 1 ? "" : "s"}`,
    },
    lines: [
      {
        id: "source",
        label: "From",
        value: entry.source.replaceAll("_", " "),
      },
      {
        id: "seen",
        label: "Seen",
        value: `${entry.occurrenceCount} time${entry.occurrenceCount === 1 ? "" : "s"}`,
      },
      {
        id: "sounds",
        label: "Sounds",
        value: `${entry.exampleFileIds.length}`,
      },
    ],
    verbs: [
      {
        commandId: AUTO_TAG_V2_PROMOTE_CANDIDATE,
        input: { word: entry.label, candidateId: entry.id },
      },
      {
        commandId: AUTO_TAG_V2_DISMISS_CANDIDATE,
        input: { word: entry.label },
      },
    ],
  }));
  return immediateV2Result({ items, total: pending.length } satisfies V2ShelfPage);
}

export function runListCandidates(ctx: V2HandlerContext) {  const raw = inputRecord(ctx);
  const limit = Math.max(1, Math.min(MAX_CANDIDATES, typeof raw.limit === "number" ? Math.floor(raw.limit) : MAX_CANDIDATES));
  const { tags } = extendedOperationsOf(ctx);
  ensureFilenameCandidates(ctx);
  const handled = new Set(tags.list().map((tag) => tag.name.toLowerCase()));
  const all = readCandidates(ctx)
    .filter((entry) => entry.status === "pending" && !handled.has(entry.label))
    .sort((a, b) => b.occurrenceCount - a.occurrenceCount || a.label.localeCompare(b.label));
  const entries = all.slice(0, limit);
  return immediateV2Result({
    words: entries.map((entry) => entry.label),
    lines: entries.map((entry) =>
      `${entry.label} - ${entry.occurrenceCount} occurrence${entry.occurrenceCount === 1 ? "" : "s"} from ${entry.source.replaceAll("_", " ")}`,
    ),
    entries: entries.map((entry) => JSON.stringify(entry)),
    truncated: all.length > entries.length,
    totalFiles: new Set(entries.flatMap((entry) => entry.exampleFileIds)).size,
  } satisfies AutoTagV2ListCandidatesResult);
}

export async function runPromoteCandidate(ctx: V2HandlerContext) {
  const word = readCandidateWord(ctx);
  const raw = inputRecord(ctx);
  const explicitIds = Array.isArray(raw.fileIds)
    ? raw.fileIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
  const { tags } = extendedOperationsOf(ctx);

  let targets: LiveTagFile[];
  let missing: string[] = [];
  let scanned = 0;
  let truncated = false;
  if (explicitIds.length > 0) {
    const resolved = resolveLiveFiles(ctx, explicitIds);
    targets = resolved.live;
    missing = resolved.missing;
    scanned = explicitIds.length;
  } else {
    // A promoted word matches the whole library, not a 500-sound window:
    // walk every page and report if the safety bound ever truncates.
    const walk = collectPromoteTargets(
      (cursor, limit) => ctx.operations.library.listPage(cursor, limit),
      word,
    );
    targets = walk.targets;
    scanned = walk.scanned;
    truncated = walk.truncated;
  }

  const allTags = tags.list();
  const known = new Map(allTags.map((tag) => [tag.name.toLowerCase(), tag.id]));
  let tagId = known.get(word) ?? tags.resolveAlias(word) ?? undefined;
  if (!tagId) {
    tagId = tags.create(word).id;
    known.set(word, tagId);
  }
  let attached = 0;
  const liveFileIds = liveIdsOf(targets);
  // Promoted words are filename-rule hits, so they carry the deterministic
  // origin; the "rules only" filter must see them (#audit blocker 3).
  const PROMOTE_BATCH_FILES = 100;
  for (let start = 0; start < targets.length; start += PROMOTE_BATCH_FILES) {
    const entries = targets.slice(start, start + PROMOTE_BATCH_FILES).map((file) => ({
      fileId: file.fileId,
      tagId,
      origin: AUTO_TAG_ORIGIN,
    }));
    if (tags.attachMany) {
      tags.attachMany(entries, { liveFileIds });
    } else {
      for (const entry of entries) tags.attach(entry.fileId, entry.tagId, entry.origin);
    }
    attached += entries.length;
  }

  const candidates = readCandidates(ctx);
  const now = new Date().toISOString();
  for (const candidate of candidates) {
    if (candidate.label === word && candidate.status === "pending") {
      candidate.status = "promoted";
      candidate.updatedAt = now;
    }
  }
  writeCandidates(ctx, candidates);
  recordPromotedTag(ctx, word, tagId);

  if (raw.useForFutureFilenames === true) {
    const custom = readRules(ctx).filter((rule) => !SEED_RULES.some((seed) => seed.tok === rule.tok));
    if (!custom.some((rule) => rule.tok === word)) {
      custom.push({ tok: word, tags: [allTags.find((tag) => tag.id === tagId)?.name ?? word] });
      ctx.operations.state.write(CUSTOM_RULES_KEY, custom);
    }
  }

  return immediateV2Result({
    tag: word,
    tagId,
    attached,
    scanned,
    truncated,
    missing,
  } satisfies AutoTagV2PromoteCandidateResult);
}

export function runDismissCandidate(ctx: V2HandlerContext) {
  const word = readCandidateWord(ctx);
  ensureFilenameCandidates(ctx);
  const candidates = readCandidates(ctx);
  const now = new Date().toISOString();
  let dismissedCount = 0;
  for (const candidate of candidates) {
    if (candidate.label === word && candidate.status === "pending") {
      candidate.status = "dismissed";
      candidate.updatedAt = now;
      dismissedCount += 1;
    }
  }
  writeCandidates(ctx, candidates);
  return immediateV2Result({
    word,
    dismissedCount,
  } satisfies AutoTagV2DismissCandidateResult);
}

export function runFindSimilar(ctx: V2HandlerContext) {
  const raw =
    typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
      ? (ctx.invocation.input as Record<string, unknown>)
      : {};
  const inputId = typeof raw.fileId === "string" && raw.fileId.length > 0 ? raw.fileId : null;
  const selectionIds = ctx.invocation.selection.fileIds.filter((id) => id.length > 0);
  const targetId = inputId ?? (selectionIds.length === 1 ? selectionIds[0]! : null);
  if (!targetId) {
    throw new V2OperationError(
      "input-invalid",
      "Select one sound to compare from, or pass its fileId.",
    );
  }
  const topN = Math.max(
    1,
    Math.min(
      50,
      typeof raw.topN === "number" && Number.isInteger(raw.topN) ? raw.topN : 10,
    ),
  );
  const target = ctx.operations.library.getFile(targetId);
  if (!target) {
    throw new V2OperationError(
      "input-invalid",
      `Sound ${JSON.stringify(targetId)} is not in the Library index; refresh the selection and retry.`,
    );
  }
  const { embeddings } = extendedOperationsOf(ctx);
  if (!embeddings.get(target.id, CLAP_MODEL_ID)) {
    return immediateV2Result({
      targetFileId: target.id,
      targetFilename: target.filename || `${target.id}.bin`,
      similarFileIds: [],
      similarFilenames: [],
      matches: [],
      unavailable: true,
      reason: "Similarity unavailable until audio analysis completes.",
    } satisfies AutoTagV2FindSimilarResult);
  }
  const ranked = embeddings.findSimilar(target.id, { model: CLAP_MODEL_ID, topN });
  const rankedById = new Map(
    ctx.operations.library.getFiles(ranked.map((entry) => entry.fileId)).map((record) => [record.id, record]),
  );
  const similarFileIds: string[] = [];
  const similarFilenames: string[] = [];
  const matches: string[] = [];
  for (const entry of ranked) {
    const record = rankedById.get(entry.fileId);
    if (!record) continue;
    similarFileIds.push(record.id);
    similarFilenames.push(record.filename || `${record.id}.bin`);
    matches.push(JSON.stringify({ fileId: record.id, filename: record.filename || `${record.id}.bin`, score: entry.score }));
  }
  return immediateV2Result({
    targetFileId: target.id,
    targetFilename: target.filename || `${target.id}.bin`,
    similarFileIds,
    similarFilenames,
    matches,
    unavailable: false,
  } satisfies AutoTagV2FindSimilarResult);
}

export function runClapStatus(ctx: V2HandlerContext) {
  const { analysis } = extendedOperationsOf(ctx);
  const status = analysis.modelStatus(CLAP_MODEL_ID);
  return immediateV2Result({
    modelId: status.modelId,
    state: status.state,
    downloadedBytes: status.downloadedBytes,
    totalBytes: status.totalBytes,
    backendAvailable: status.backendAvailable,
  } satisfies AutoTagV2ClapStatusResult);
}

export async function runDownloadModel(ctx: V2HandlerContext) {
  const raw =
    typeof ctx.invocation.input === "object" && ctx.invocation.input !== null
      ? (ctx.invocation.input as Record<string, unknown>)
      : {};
  if (raw.confirm !== true) {
    const { analysis } = extendedOperationsOf(ctx);
    const status = analysis.modelStatus(CLAP_MODEL_ID);
    throw new V2OperationError(
      "input-invalid",
      `Downloading the tagging model fetches about ${Math.round(status.totalBytes / 1_000_000)} MB. Pass confirm true to proceed.`,
    );
  }
  const { analysis } = extendedOperationsOf(ctx);
  const jobs = ctx.operations.jobs;
  const { bytes } = await analysis.downloadModel(CLAP_MODEL_ID, {
    onProgress: (downloadedBytes, totalBytes) => {
      jobs.reportProgress(downloadedBytes, Math.max(totalBytes, 1));
    },
    throwIfCancelled: () => {
      jobs.throwIfCancelled();
    },
  });
  return immediateV2Result({
    modelId: CLAP_MODEL_ID,
    bytes,
  } satisfies AutoTagV2DownloadModelResult);
}

async function runSemanticBatch(
  ctx: V2HandlerContext,
  live: LiveTagFile[],
  missing: string[],
): Promise<AutoTagV2TagSemanticResult> {
  const { tags, embeddings, analysis } = extendedOperationsOf(ctx);
  const liveFileIds = liveIdsOf(live);
  if (!analysis.backendAvailable()) {
    throw new V2OperationError(
      "input-invalid",
      "CLAP inference is not installed, so there is nothing to tag with. See the auto-tag-v2 README for the install step.",
    );
  }
  const status = analysis.modelStatus(CLAP_MODEL_ID);
  if (status.state !== "ready") {
    throw new V2OperationError(
      "input-invalid",
      "The CLAP model is unavailable. Download it from Auto Tag after confirming the model size.",
    );
  }
  const vocabulary = tags.list();
  if (vocabulary.length === 0) {
    throw new V2OperationError(
      "input-invalid",
      "There are no approved tags to classify against; promote a candidate first.",
    );
  }
  const prompts = vocabulary.map((tag) => clapPrompt(tag.name));
  const textVecs = await analysis.embedTexts(prompts);
  const known = new Map(vocabulary.map((tag) => [tag.name, tag.id]));
  const pendingCandidates = readCandidates(ctx).filter((entry) => entry.status === "pending").slice(0, 50);
  const candidateVecs = pendingCandidates.length > 0
    ? await analysis.embedTexts(pendingCandidates.map((entry) => clapPrompt(entry.label)))
    : [];

  const skipped: string[] = [];
  const failedFiles: string[] = [];
  const failedReasons: string[] = [];
  let tagged = 0;
  let attached = 0;
  let done = 0;
  const staged: Array<{
    file: LiveTagFile;
    vec: number[];
    tags: Array<{ tagId: string; confidence: number }>;
    candidate?: { label: string; confidence: number };
  }> = [];

  for (const file of live) {
    try {
      ctx.operations.jobs.throwIfCancelled();
    } catch (error) {
      if (isV2JobCancellation(error)) throw error;
      throw error;
    }
    try {
      const audio = await analysis.embedAudio(file.fileId);
      const ranked = rankLabels(audio.vec, vocabulary.map((tag) => tag.name), textVecs);
      const stagedTags = ranked.flatMap((entry) => {
        const tagId = known.get(entry.label);
        return tagId ? [{ tagId, confidence: entry.confidence }] : [];
      });
      const candidate = pendingCandidates.length > 0
        ? rankLabels(audio.vec, pendingCandidates.map((entry) => entry.label), candidateVecs)[0]
        : undefined;
      staged.push({
        file,
        vec: audio.vec,
        tags: stagedTags,
        ...(candidate ? { candidate: { label: candidate.label, confidence: candidate.confidence } } : {}),
      });
    } catch (error) {
      if (isV2JobCancellation(error)) throw error;
      failedFiles.push(file.filename);
      failedReasons.push(`"${file.filename}": ${error instanceof Error ? error.message : String(error)}`);
    }
    done += 1;
    ctx.operations.jobs.reportProgress(done, live.length);
  }

  // Cancellation is all-or-nothing for this submitted batch. Inference is
  // staged in memory, then one synchronous commit section applies it with no
  // await or cancellation yield between the first and last write.
  ctx.operations.jobs.throwIfCancelled();
  const attachments: Array<{
    fileId: string;
    tagId: string;
    origin: "semantic_ai";
    confidence: number;
  }> = [];
  for (const entry of staged) {
    embeddings.store(entry.file.fileId, CLAP_MODEL_ID, entry.vec);
    if (entry.tags.length === 0) skipped.push(entry.file.filename);
    else tagged += 1;
    for (const attachment of entry.tags) {
      attachments.push({
        fileId: entry.file.fileId,
        tagId: attachment.tagId,
        origin: "semantic_ai",
        confidence: attachment.confidence,
      });
    }
  }
  if (attachments.length > 0) {
    if (tags.attachMany) {
      tags.attachMany(attachments, { liveFileIds });
    } else {
      for (const entry of attachments) {
        tags.attach(entry.fileId, entry.tagId, entry.origin, entry.confidence);
      }
    }
    attached += attachments.length;
  }

  upsertCandidateSuggestions(
    ctx,
    staged.flatMap((entry) =>
      entry.candidate
        ? [{
            label: entry.candidate.label,
            source: "clap_suggestion" as const,
            confidence: entry.candidate.confidence,
            fileId: entry.file.fileId,
          }]
        : [],
    ),
  );
  const clusters = new Map<string, Array<{ fileId: string; confidence: number }>>();
  for (const entry of staged) {
    if (!entry.candidate) continue;
    const group = clusters.get(entry.candidate.label) ?? [];
    group.push({ fileId: entry.file.fileId, confidence: entry.candidate.confidence });
    clusters.set(entry.candidate.label, group);
  }
  upsertCandidateSuggestions(
    ctx,
    [...clusters.entries()].flatMap(([label, group]) =>
      group.length < 2
        ? []
        : group.map((entry) => ({
            label,
            source: "similar_audio_cluster" as const,
            confidence: group.reduce((sum, item) => sum + item.confidence, 0) / group.length,
            fileId: entry.fileId,
          })),
    ),
  );

  return {
    tagged,
    attached,
    skipped,
    missing,
    failedFiles,
    failedReasons,
  };
}

export async function runTagSemantic(ctx: V2HandlerContext) {
  const { live, missing } = resolveLiveFiles(ctx, readFileIds(ctx));
  const result = await runSemanticBatch(ctx, live, missing);
  if (ctx.runMode === "job" && typeof inputRecord(ctx).batchId === "string") {
    recordArrivalBatch(ctx, live, readRules(ctx));
  }
  recordLastRun(ctx, {
    command: "tag-semantic",
    tagged: result.tagged,
    attached: result.attached,
    skipped: result.skipped.length,
    missing: result.missing.length,
    failed: result.failedFiles.length,
  });
  if (!isScanArrivalJob(ctx)) {
    recordCoverageAtBoundary(ctx, inputRecord(ctx).scanStartedAt as string | undefined);
  }
  return immediateV2Result(result satisfies AutoTagV2TagSemanticResult);
}

export type AutoTagV2FindSimilarResult = {
  targetFileId: string;
  targetFilename: string;
  similarFileIds: string[];
  similarFilenames: string[];
  matches: string[];
  unavailable: boolean;
  reason?: string;
};

export type AutoTagV2ClapStatusResult = {
  modelId: string;
  state: "ready" | "not-downloaded" | "downloading";
  downloadedBytes: number;
  totalBytes: number;
  backendAvailable: boolean;
};

export type AutoTagV2DownloadModelResult = {
  modelId: string;
  bytes: number;
};

export type AutoTagV2TagSemanticResult = {
  tagged: number;
  attached: number;
  skipped: string[];
  missing: string[];
  failedFiles: string[];
  failedReasons: string[];
};

export type AutoTagV2CoverageHistoryResult = {
  entries: string[];
};

export type AutoTagV2RecordCoverageResult = {
  recorded: boolean;
  entriesCount: number;
};

export type CoverageSnapshot = {
  at: string;
  tagged: number;
  total: number;
  tags: Record<string, number>;
  invocationId?: string;
  scanId?: string;
};

/** Snapshots live in extension state, oldest first, bounded. */
export const COVERAGE_HISTORY_KEY = "coverage-history";
export const MAX_COVERAGE_SNAPSHOTS = 30;

function readSnapshots(ctx: V2HandlerContext): CoverageSnapshot[] {
  const raw: unknown = ctx.operations.state.read(COVERAGE_HISTORY_KEY);
  if (!Array.isArray(raw)) return [];
  const out: CoverageSnapshot[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.at !== "string") continue;
    const tags: Record<string, number> = {};
    if (record.tags && typeof record.tags === "object") {
      for (const [name, count] of Object.entries(record.tags as Record<string, unknown>)) {
        if (typeof count === "number" && Number.isInteger(count) && count >= 0) {
          tags[name] = count;
        }
      }
    }
    out.push({
      at: record.at,
      tagged: typeof record.tagged === "number" ? Math.max(0, Math.floor(record.tagged)) : 0,
      total: typeof record.total === "number" ? Math.max(0, Math.floor(record.total)) : 0,
      tags,
      ...(typeof record.invocationId === "string" ? { invocationId: record.invocationId } : {}),
      ...(typeof record.scanId === "string" ? { scanId: record.scanId } : {}),
    });
  }
  return out;
}

export function runCoverageHistory(ctx: V2HandlerContext) {
  return immediateV2Result({
    entries: readSnapshots(ctx).map((entry) => JSON.stringify(entry)),
  } satisfies AutoTagV2CoverageHistoryResult);
}

export function runRecordCoverage(ctx: V2HandlerContext) {
  const raw = inputRecord(ctx);
  const scanId = typeof raw.scanId === "string" && raw.scanId.length > 0 ? raw.scanId : undefined;
  const { recorded, entriesCount } = appendCoverageSnapshot(ctx, scanId);
  return immediateV2Result({
    recorded,
    entriesCount,
  } satisfies AutoTagV2RecordCoverageResult);
}

type AttachmentView = {
  id: string;
  name: string;
  origin: "manual" | "deterministic" | "semantic_ai";
  confidence: number | null;
};

type CoverageMemberTag = {
  id: string;
  name: string;
  origin: "manual" | "deterministic" | "semantic_ai";
  confidence: number | null;
};

type CoverageMember = {
  fileId: string;
  filename: string;
  tags: CoverageMemberTag[];
};

type LibraryScan = {
  total: number;
  tagged: number;
  tags: Record<string, number>;
  allTags: string[];
  origins: Record<"manual" | "deterministic" | "semantic_ai", number>;
  members: CoverageMember[];
  matched: number;
};

type LibraryScanFilter = {
  tag?: string;
  origin?: "manual" | "deterministic" | "semantic_ai";
};

/**
 * Coverage aggregate plus, when a filter and page are supplied, a page of
 * matching members and the full match count (#257). A host that exposes the
 * SQL coverage/member ports answers from grouped queries and one bounded
 * member read; otherwise the single active-library pass below produces the
 * same values so fixture hosts and tests behave identically.
 */
function aggregateLibrary(
  ctx: V2HandlerContext,
  filter?: LibraryScanFilter,
  page?: { skip: number; limit: number },
): LibraryScan {
  const { tags } = extendedOperationsOf(ctx);
  if (tags.coverage && (!filter || (page && tags.memberPage))) {
    const coverage = tags.coverage();
    if (!filter || !page || !tags.memberPage) {
      return { ...coverage, members: [], matched: 0 };
    }
    const result = tags.memberPage({
      ...(filter.tag ? { tag: filter.tag } : {}),
      ...(filter.origin ? { origin: filter.origin } : {}),
      skip: page.skip,
      limit: page.limit,
    });
    return {
      ...coverage,
      members: result.members.map((member) => ({
        fileId: member.fileId,
        filename: member.filename,
        tags: member.tags.map((tag) => ({
          id: tag.id,
          name: tag.name,
          origin: tag.origin,
          confidence: tag.confidence,
        })),
      })),
      matched: result.matched,
    };
  }

  const tagCounts: Record<string, number> = {};
  const origins = { manual: 0, deterministic: 0, semantic_ai: 0 };
  const members: CoverageMember[] = [];
  const skip = page?.skip ?? 0;
  const limit = page?.limit ?? 0;
  let matched = 0;
  let total = 0;
  let tagged = 0;
  let cursor: string | null = null;
  do {
    const batch = ctx.operations.library.listPage(cursor, 500);
    const files = batch.files.filter((file) => file.removedAt === null);
    const attachments = tags.attachmentsForFiles(files.map((file) => file.id));
    const byFile = new Map<string, V2TagAttachment[]>();
    for (const attachment of attachments) {
      const list = byFile.get(attachment.fileId) ?? [];
      list.push(attachment);
      byFile.set(attachment.fileId, list);
    }
    for (const file of files) {
      total += 1;
      const fileAttachments = byFile.get(file.id) ?? [];
      if (fileAttachments.length > 0) tagged += 1;
      const seenOrigins = new Set<string>();
      for (const attachment of fileAttachments) {
        tagCounts[attachment.tagName] = (tagCounts[attachment.tagName] ?? 0) + 1;
        seenOrigins.add(attachment.origin);
      }
      for (const origin of seenOrigins) origins[origin as keyof typeof origins] += 1;
      if (!filter) continue;
      const matches =
        (!filter.tag ||
          fileAttachments.some(
            (attachment) => attachment.tagName.toLowerCase() === filter.tag!.toLowerCase(),
          )) &&
        (!filter.origin ||
          fileAttachments.some((attachment) => attachment.origin === filter.origin));
      if (!matches) continue;
      if (matched >= skip && members.length < limit) {
        members.push({
          fileId: file.id,
          filename: file.filename,
          tags: fileAttachments.map((attachment) => ({
            id: attachment.tagId,
            name: attachment.tagName,
            origin: attachment.origin,
            confidence: attachment.confidence,
          })),
        });
      }
      matched += 1;
    }
    cursor = batch.nextCursor;
  } while (cursor);
  return {
    total,
    tagged,
    tags: tagCounts,
    allTags: tags.list().map((tag) => tag.name),
    origins,
    members,
    matched,
  };
}

function recordCoverageAtBoundary(ctx: V2HandlerContext, scanId?: string): void {
  appendCoverageSnapshot(ctx, scanId);
}

/**
 * Append one aggregate snapshot. A `scanId` makes the write idempotent, so
 * repeated trigger deliveries (same scan, same idempotency keys) or a retry
 * after the jobs settled still records coverage exactly once.
 */
function appendCoverageSnapshot(
  ctx: V2HandlerContext,
  scanId?: string,
): { recorded: boolean; entriesCount: number } {
  const snapshots = readSnapshots(ctx);
  if (scanId && snapshots.some((entry) => entry.scanId === scanId)) {
    return { recorded: false, entriesCount: snapshots.length };
  }
  const aggregate = aggregateLibrary(ctx);
  snapshots.push({
    at: new Date().toISOString(),
    tagged: aggregate.tagged,
    total: aggregate.total,
    tags: aggregate.tags,
    invocationId: ctx.invocation.invocationId,
    ...(scanId ? { scanId } : {}),
  });
  while (snapshots.length > MAX_COVERAGE_SNAPSHOTS) snapshots.shift();
  ctx.operations.state.write(COVERAGE_HISTORY_KEY, snapshots);
  return { recorded: true, entriesCount: snapshots.length };
}

type ArrivalBatch = {
  batchId: string;
  scanStartedAt?: string;
  invocationId: string;
  completedAt: string;
  files: Array<{
    id: string;
    filename: string;
    tagged: boolean;
    firedRules: Array<{ token: string; tags: string[] }>;
    tags: AttachmentView[];
  }>;
};

function latestArrival(ctx: V2HandlerContext): ArrivalBatch | null {
  const value = ctx.operations.state.read(LATEST_ARRIVALS_KEY);
  return typeof value === "object" && value !== null && Array.isArray((value as { files?: unknown }).files)
    ? (value as ArrivalBatch)
    : null;
}

function recordArrivalBatch(
  ctx: V2HandlerContext,
  files: LiveTagFile[],
  rules: Array<{ tok: string; tags: string[] }>,
): void {
  const { tags } = extendedOperationsOf(ctx);
  const byFile = new Map<string, AttachmentView[]>();
  for (const attachment of tags.attachmentsForFiles(files.map((file) => file.fileId))) {
    const list = byFile.get(attachment.fileId) ?? [];
    list.push({
      id: attachment.tagId,
      name: attachment.tagName,
      origin: attachment.origin,
      confidence: attachment.confidence,
    });
    byFile.set(attachment.fileId, list);
  }
  const input = inputRecord(ctx);
  ctx.operations.state.write(LATEST_ARRIVALS_KEY, {
    batchId: typeof input.batchId === "string" ? input.batchId : ctx.invocation.invocationId,
    ...(typeof input.scanStartedAt === "string" ? { scanStartedAt: input.scanStartedAt } : {}),
    invocationId: ctx.invocation.invocationId,
    completedAt: new Date().toISOString(),
    files: files.map((file) => {
      const attachments = byFile.get(file.fileId) ?? [];
      return {
        id: file.fileId,
        filename: file.filename,
        tagged: attachments.length > 0,
        firedRules: rules
          .filter((rule) => filenameMatchesToken(file.filename, rule.tok))
          .map((rule) => ({ token: rule.tok, tags: [...rule.tags] })),
        tags: attachments,
      };
    }),
  });
}

export function runCoverageSummary(ctx: V2HandlerContext) {
  const input = inputRecord(ctx);
  const selectedTag = typeof input.tag === "string" ? input.tag.trim().toLowerCase() : "";
  const skip = typeof input.cursor === "string" ? Math.max(0, Number.parseInt(input.cursor, 10) || 0) : 0;
  const limit = Math.max(1, Math.min(100, typeof input.limit === "number" ? Math.floor(input.limit) : 50));
  const scan = aggregateLibrary(
    ctx,
    selectedTag ? { tag: selectedTag } : undefined,
    { skip, limit },
  );
  const configuredRules = readRules(ctx);
  const members = scan.members.map((member) =>
    JSON.stringify({
      id: member.fileId,
      filename: member.filename,
      tags: member.tags,
    }),
  );
  return immediateV2Result({
    summary: JSON.stringify({
      total: scan.total,
      tagged: scan.tagged,
      tags: scan.tags,
      allTags: scan.allTags,
      origins: scan.origins,
      members,
      nextCursor: skip + members.length < scan.matched ? String(skip + members.length) : "",
      configuredRules,
    }),
  });
}

export function runListOrigins(ctx: V2HandlerContext) {
  const input = inputRecord(ctx);
  const origin = input.origin === "manual" || input.origin === "deterministic" || input.origin === "semantic_ai"
    ? input.origin
    : "all";
  const skip = typeof input.cursor === "string" ? Math.max(0, Number.parseInt(input.cursor, 10) || 0) : 0;
  const limit = Math.max(1, Math.min(100, typeof input.limit === "number" ? Math.floor(input.limit) : 50));
  const arrivals = latestArrival(ctx);
  const firedByFile = new Map(arrivals?.files.map((file) => [file.id, file.firedRules]) ?? []);
  const scan = aggregateLibrary(
    ctx,
    { ...(origin !== "all" ? { origin } : {}) },
    { skip, limit },
  );
  const entries = scan.members.map((member) =>
    JSON.stringify({
      id: member.fileId,
      filename: member.filename,
      tags: member.tags,
      firedRules: firedByFile.get(member.fileId) ?? [],
    }),
  );
  return immediateV2Result({
    summary: JSON.stringify({ total: scan.total, origins: scan.origins, matching: scan.matched }),
    entries,
    nextCursor: skip + entries.length < scan.matched ? String(skip + entries.length) : "",
  });
}

export function runLatestArrivals(ctx: V2HandlerContext) {
  const batch = latestArrival(ctx);
  const lastRun = readLastRun(ctx);
  return immediateV2Result({
    hasData: batch !== null,
    batch: batch ? JSON.stringify(batch) : "",
    lastRun: lastRun ? JSON.stringify(lastRun) : "",
  });
}

export function runRemoveByOrigin(ctx: V2HandlerContext) {
  const input = inputRecord(ctx);
  if (input.confirm !== true) {
    throw new V2OperationError("input-invalid", "Confirm removal before changing automatic tag attachments.");
  }
  if (input.origin !== "deterministic" && input.origin !== "semantic_ai") {
    throw new V2OperationError("input-invalid", "Choose deterministic or semantic AI attachments.");
  }
  const removed = extendedOperationsOf(ctx).tags.detachByOrigin(input.origin);
  recordCoverageAtBoundary(ctx);
  return immediateV2Result({ origin: input.origin, removed });
}

export type AutoTagV2RepairPromotedResult = {
  words: string[];
  repaired: number;
  missing: string[];
  truncated: boolean;
};

/**
 * Repair path for attachments earlier promotes wrote as manual: move them
 * back to the deterministic origin so the library's "rules only" filter
 * sees them again. The repository never downgrades manual to automatic, so
 * each repair is a detach plus a deterministic re-attach, and only on files
 * whose filename still matches the promoted word. Hand tags on other files
 * stay manual.
 *
 * Words come from an explicit `word`, from promotions recorded after this
 * fix, from candidates promoted by older runs, and from stored custom
 * rules. A word with no matching tag reports as missing, never silently.
 */
export function runRepairPromotedOrigins(ctx: V2HandlerContext) {
  const input = inputRecord(ctx);
  if (input.confirm !== true) {
    throw new V2OperationError(
      "input-invalid",
      "Confirm the origin repair before rewriting tag attachments.",
    );
  }
  const explicit = input.word === undefined ? null : cleanCandidateWord(input.word);
  if (input.word !== undefined && explicit === null) {
    throw new V2OperationError(
      "input-invalid",
      "A repair word needs at least 3 letters; omit it to repair every recorded promotion.",
    );
  }
  const { tags } = extendedOperationsOf(ctx);
  const words = new Set<string>();
  if (explicit) {
    words.add(explicit);
  } else {
    for (const entry of readPromotedTags(ctx)) words.add(entry.word);
    for (const candidate of readCandidates(ctx)) {
      if (candidate.status === "promoted") words.add(candidate.label);
    }
    for (const rule of readRules(ctx)) {
      if (!SEED_RULES.some((seed) => seed.tok === rule.tok)) words.add(rule.tok);
    }
  }

  const byName = new Map(tags.list().map((tag) => [tag.name.toLowerCase(), tag.id]));
  const repairedWords: string[] = [];
  const missing: string[] = [];
  let repaired = 0;
  let truncated = false;
  const REPAIR_BATCH_FILES = 100;
  for (const word of [...words].sort()) {
    const tagId = byName.get(word) ?? tags.resolveAlias(word) ?? undefined;
    if (!tagId) {
      missing.push(word);
      continue;
    }
    const walk = collectPromoteTargets(
      (cursor, limit) => ctx.operations.library.listPage(cursor, limit),
      word,
    );
    if (walk.truncated) truncated = true;
    repairedWords.push(word);
    const liveFileIds = liveIdsOf(walk.targets);
    for (let start = 0; start < walk.targets.length; start += REPAIR_BATCH_FILES) {
      const chunk = walk.targets.slice(start, start + REPAIR_BATCH_FILES);
      const manualFiles = new Set(
        tags
          .attachmentsForFiles(chunk.map((file) => file.fileId))
          .filter(
            (attachment) =>
              attachment.tagId === tagId && attachment.origin === "manual",
          )
          .map((attachment) => attachment.fileId),
      );
      const fix = chunk.filter((file) => manualFiles.has(file.fileId));
      if (fix.length === 0) continue;
      for (const file of fix) tags.detach(file.fileId, tagId);
      const entries = fix.map((file) => ({
        fileId: file.fileId,
        tagId,
        origin: AUTO_TAG_ORIGIN,
      }));
      if (tags.attachMany) {
        tags.attachMany(entries, { liveFileIds });
      } else {
        for (const entry of entries) tags.attach(entry.fileId, entry.tagId, entry.origin);
      }
      repaired += entries.length;
    }
  }
  if (repaired > 0) recordCoverageAtBoundary(ctx);
  return immediateV2Result({
    words: repairedWords,
    repaired,
    missing,
    truncated,
  } satisfies AutoTagV2RepairPromotedResult);
}

export function runRenameTag(ctx: V2HandlerContext) {
  const input = inputRecord(ctx);
  if (typeof input.tagId !== "string" || typeof input.name !== "string") {
    throw new V2OperationError("input-invalid", "Tag ID and name are required.");
  }
  extendedOperationsOf(ctx).tags.renamePreservingAlias(input.tagId, input.name);
  return immediateV2Result({ renamed: true });
}

export function runMergeTag(ctx: V2HandlerContext) {
  const input = inputRecord(ctx);
  if (input.confirm !== true || typeof input.sourceTagId !== "string" || typeof input.targetTagId !== "string") {
    throw new V2OperationError("input-invalid", "Choose two tags and confirm the merge.");
  }
  return immediateV2Result(extendedOperationsOf(ctx).tags.merge(input.sourceTagId, input.targetTagId));
}

/** Register every auto-tag command on a v2 host. */
export function registerAutoTagV2Handlers(host: ExtensionV2Host): void {
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_PREVIEW, runPreview);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_TAG_FILES, (ctx) => runTagFiles(ctx));
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_LIST_CANDIDATES, runListCandidates);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_LIST_SHELF, runListShelf);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_PROMOTE_CANDIDATE, (ctx) =>
    runPromoteCandidate(ctx),
  );
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_DISMISS_CANDIDATE, runDismissCandidate);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_FIND_SIMILAR, runFindSimilar);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_CLAP_STATUS, runClapStatus);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_DOWNLOAD_MODEL, (ctx) =>
    runDownloadModel(ctx),
  );
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_TAG_SEMANTIC, (ctx) => runTagSemantic(ctx));
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_COVERAGE_HISTORY, runCoverageHistory);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_RECORD_COVERAGE, runRecordCoverage);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_COVERAGE_SUMMARY, runCoverageSummary);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_LIST_ORIGINS, runListOrigins);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_LATEST_ARRIVALS, runLatestArrivals);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_REMOVE_BY_ORIGIN, runRemoveByOrigin);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_REPAIR_PROMOTED_ORIGINS, runRepairPromotedOrigins);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_RENAME_TAG, runRenameTag);
  host.registerHandler(AUTO_TAG_V2_ID, AUTO_TAG_V2_MERGE_TAG, runMergeTag);
}
