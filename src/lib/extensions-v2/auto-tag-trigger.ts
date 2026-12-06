import {
  AUTO_TAG_V2_ID,
  AUTO_TAG_V2_RECORD_COVERAGE,
  AUTO_TAG_V2_TAG_FILES,
  MAX_TAG_FILES,
} from "@foleyard/auto-tag-v2";

import { getAppV2Host, isV2ExtensionEnabled } from "./host";
import { getV2JobManager } from "./jobs";
import { getV2GrantedPermissions } from "./policy";

/**
 * Post-scan auto-tag trigger (#194, #234). A finished scan hands the
 * files it actually added or updated to the auto-tag tool as background
 * jobs: one job per 500 files with a stable idempotency key per chunk,
 * so a repeated completion never double-tags. An unchanged rescan
 * reports no arrivals and submits nothing. Nothing submits unless the
 * tool is both enabled and approved for tag writes.
 *
 * Coverage is a batch boundary, not a job boundary (perf): after every
 * chunk job settles, the trigger records one library-wide snapshot with
 * the scan start as its id. The snapshot command is idempotent on that
 * id, so re-delivered completions and retries still record it exactly
 * once. Chunk handlers skip their own coverage write when they carry the
 * scan batch fields; manual tag runs keep recording as before.
 *
 * Pure seam: every collaborator injects through deps and only the
 * defaults touch production singletons, so tests drive the whole
 * decision table without a database or a host.
 */

/** Files a finished scan actually added or updated, plus its start time. */
export type ScanCompletion = {
  startedAt: string;
  fileIds: string[];
};

export type AutoTagTriggerDeps = {
  isEnabled?: (extensionId: string) => boolean;
  granted?: (extensionId: string) => readonly string[];
  submit?: (fileIds: string[], idempotencyKey: string, batchId: string) => Promise<unknown>;
  /** Resolve when one submitted job reaches a terminal state. */
  waitFor?: (jobId: string) => Promise<unknown>;
  /** Record the one coverage snapshot for a settled scan batch. */
  recordCoverage?: (scanId: string) => Promise<unknown>;
};

function jobIdOf(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const result = value as {
    ok?: boolean;
    outcome?: { kind?: string; jobId?: string };
  };
  return result.ok === true &&
    result.outcome?.kind === "job" &&
    typeof result.outcome.jobId === "string"
    ? result.outcome.jobId
    : null;
}

export async function triggerAutoTagAfterScan(
  completion: ScanCompletion,
  deps: AutoTagTriggerDeps = {},
): Promise<{ submitted: number; files: number }> {
  const isEnabled = deps.isEnabled ?? isV2ExtensionEnabled;
  if (!isEnabled(AUTO_TAG_V2_ID)) return { submitted: 0, files: 0 };
  const granted = deps.granted ?? getV2GrantedPermissions;
  if (!granted(AUTO_TAG_V2_ID).includes("tags:write")) return { submitted: 0, files: 0 };

  const arrivals = completion.fileIds;
  if (arrivals.length === 0) return { submitted: 0, files: 0 };

  const submit =
    deps.submit ??
    ((fileIds, idempotencyKey, batchId) =>
      getAppV2Host().submitJob({
        extensionId: AUTO_TAG_V2_ID,
        commandId: AUTO_TAG_V2_TAG_FILES,
        input: { fileIds, batchId, scanStartedAt: completion.startedAt },
        idempotencyKey,
      }));
  const waitFor = deps.waitFor ?? ((jobId: string) => getV2JobManager().waitFor(jobId));
  const recordCoverage =
    deps.recordCoverage ??
    ((scanId: string) =>
      getAppV2Host().execute({
        extensionId: AUTO_TAG_V2_ID,
        commandId: AUTO_TAG_V2_RECORD_COVERAGE,
        input: { scanId },
        selection: { fileIds: [] },
      }));

  const batchId = `scan:${completion.startedAt}`;
  const jobIds: string[] = [];
  let submitted = 0;
  for (let index = 0; index < arrivals.length; index += MAX_TAG_FILES) {
    const result = await submit(
      arrivals.slice(index, index + MAX_TAG_FILES),
      `auto-tag-scan-${completion.startedAt}-${index / MAX_TAG_FILES}`,
      batchId,
    );
    const jobId = jobIdOf(result);
    if (jobId) jobIds.push(jobId);
    submitted += 1;
  }

  // Jobs run at most two at a time and may settle out of order; waiting for
  // every submitted chunk is what makes the coverage snapshot a true batch
  // boundary. Failed or cancelled chunks still settle, so the snapshot is
  // still recorded exactly once (the idempotent command dedupes retries).
  if (jobIds.length > 0) {
    await Promise.all(jobIds.map((jobId) => waitFor(jobId)));
    const coverage = await recordCoverage(completion.startedAt);
    if (typeof coverage === "object" && coverage !== null && (coverage as { ok?: boolean }).ok === false) {
      const failure = coverage as { code?: string; message?: string };
      throw new Error(
        `Auto Tag coverage snapshot failed (${failure.code ?? "unknown"}): ${failure.message ?? "no reason given"}`,
      );
    }
  }

  return { submitted, files: arrivals.length };
}
