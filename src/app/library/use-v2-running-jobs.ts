"use client";

import { useEffect, useState } from "react";

/**
 * Live v2 jobs, reduced to the extension IDs a badge needs (V8 piece 8).
 * Feature status: experimental. Contract: internal.
 *
 * The transport is the existing stateless job list (`GET
 * /api/extensions-v2/jobs`): the same snapshot the job center polls, never
 * a new endpoint and never an execution. Only live states count as
 * "running"; terminal history is ignored. Polling is a chained timeout so
 * requests cannot overlap, it skips hidden documents, and every failure
 * keeps the last known set rather than showing a stale "running" forever —
 * an unreachable job list clears it, because the badge means "a job is
 * running right now".
 */

export const V2_RUNNING_JOBS_POLL_MS = 5000;
export const V2_RUNNING_JOBS_LIMIT = 50;

/** Job states that mean the extension is working right now. */
const LIVE_JOB_STATES = new Set(["queued", "running", "cancellation-requested"]);

type JobListEntry = {
  extensionId?: unknown;
  state?: unknown;
};

/** Reduce a job page to the distinct extension IDs with a live job. */
export function pickRunningExtensionIds(jobs: readonly JobListEntry[]): string[] {
  const running = new Set<string>();
  for (const job of jobs) {
    if (typeof job.extensionId !== "string" || !job.extensionId) continue;
    if (typeof job.state !== "string" || !LIVE_JOB_STATES.has(job.state)) continue;
    running.add(job.extensionId);
  }
  return [...running];
}

/**
 * One job-list read. Returns null when the list cannot be read, so callers
 * can tell "no jobs" from "no answer".
 */
export async function fetchV2RunningExtensionIds(): Promise<string[] | null> {
  let response: Response;
  try {
    response = await fetch(`/api/extensions-v2/jobs?limit=${V2_RUNNING_JOBS_LIMIT}`);
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body: unknown;
  try {
    body = (await response.json()) as unknown;
  } catch {
    return null;
  }
  const page = body as { ok?: unknown; jobs?: unknown } | null;
  if (!page || page.ok !== true || !Array.isArray(page.jobs)) return null;
  return pickRunningExtensionIds(page.jobs as JobListEntry[]);
}

const NO_RUNNING_EXTENSIONS: ReadonlySet<string> = new Set<string>();

/** Poll the job snapshot while the sidebar is mounted and has rows to badge. */
export function useV2RunningExtensions(enabled = true): ReadonlySet<string> {
  const [running, setRunning] = useState<ReadonlySet<string>>(NO_RUNNING_EXTENSIONS);

  useEffect(() => {
    // Nothing to badge: skip the request loop entirely.
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.visibilityState !== "hidden") {
        const ids = await fetchV2RunningExtensionIds();
        if (!cancelled) {
          // Keep one empty-set identity so "still nothing running" is not a
          // new render, and an unreadable list clears the badge.
          setRunning(ids && ids.length > 0 ? new Set(ids) : NO_RUNNING_EXTENSIONS);
        }
      }
      if (!cancelled) {
        timer = setTimeout(() => void tick(), V2_RUNNING_JOBS_POLL_MS);
      }
    };

    void tick();

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [enabled]);

  return running;
}
