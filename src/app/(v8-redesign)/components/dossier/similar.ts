import {
  AUTO_TAG_V2_FIND_SIMILAR,
  AUTO_TAG_V2_ID,
} from "@foleyard/auto-tag-v2";

import { invokeV2Command } from "@/lib/extensions-v2/contributions";

// Same command the row menu's "Find similar" item invokes. The dossier reads
// the immediate outcome directly so the result can live in the pane instead of
// a dialog; parsing is pure and unit-tested.

export type SimilarMatch = {
  fileId: string;
  filename: string;
  score: number;
};

export type SimilarSoundsState =
  | { status: "idle" | "loading" }
  | { status: "unavailable"; reason: string }
  | { status: "empty" }
  | { status: "ready"; matches: SimilarMatch[] };

export const SIMILAR_IDLE: SimilarSoundsState = { status: "idle" };

/** Parse the `find-similar` execution envelope into a pane state. */
export function parseSimilarSoundsResponse(body: unknown): SimilarSoundsState {
  const envelope = body as {
    ok?: boolean;
    error?: { message?: string };
    outcome?: { kind?: string; value?: Record<string, unknown> };
  } | null;
  if (!envelope) {
    return { status: "unavailable", reason: "Similarity unavailable." };
  }
  if (!envelope.ok) {
    return {
      status: "unavailable",
      reason: envelope.error?.message ?? "Similarity unavailable.",
    };
  }

  const value =
    envelope.outcome?.kind === "immediate" ? envelope.outcome.value : undefined;
  const rawMatches = Array.isArray(value?.matches) ? value.matches : [];
  const matches: SimilarMatch[] = [];
  for (const entry of rawMatches) {
    if (typeof entry !== "string") continue;
    try {
      const parsed = JSON.parse(entry) as Partial<SimilarMatch>;
      if (
        typeof parsed.fileId === "string" &&
        typeof parsed.filename === "string" &&
        typeof parsed.score === "number"
      ) {
        matches.push({
          fileId: parsed.fileId,
          filename: parsed.filename,
          score: parsed.score,
        });
      }
    } catch {
      // Ignore one malformed row rather than emptying the whole panel.
    }
  }

  if (value?.unavailable === true || matches.length === 0) {
    if (value?.unavailable === true) {
      return {
        status: "unavailable",
        reason:
          typeof value?.reason === "string"
            ? value.reason
            : "Similarity unavailable until audio analysis completes.",
      };
    }
    return { status: "empty" };
  }

  return { status: "ready", matches };
}

async function requestSimilarSounds(fileId: string): Promise<SimilarSoundsState> {
  const result = await invokeV2Command({
    extensionId: AUTO_TAG_V2_ID,
    commandId: AUTO_TAG_V2_FIND_SIMILAR,
    fileIds: [fileId],
  });
  if (!result.ok) {
    return { status: "unavailable", reason: result.message };
  }
  return parseSimilarSoundsResponse(result.body);
}

/**
 * Concurrent readers for the same file share one command. The dossier's
 * Similar panel and the workbench's blind candidate mount together, so this
 * keeps the similarity pass single without caching a result past the mount.
 */
const inflight = new Map<string, Promise<SimilarSoundsState>>();

/** Ask the existing auto-tag command for the files closest to this one. */
export function findSimilarSounds(
  fileId: string,
): Promise<SimilarSoundsState> {
  const running = inflight.get(fileId);
  if (running) return running;

  const task = requestSimilarSounds(fileId).finally(() => {
    if (inflight.get(fileId) === task) inflight.delete(fileId);
  });
  inflight.set(fileId, task);
  return task;
}
