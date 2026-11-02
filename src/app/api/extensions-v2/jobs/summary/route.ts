import { NextResponse } from "next/server";

import { handleV2HttpJobSummary } from "@yard-core";
import { ensureV2JobsRestored, getV2JobManager } from "@/lib/extensions-v2/jobs";

export const dynamic = "force-dynamic";

/**
 * GET /api/extensions-v2/jobs/summary — per-extension job rollup for
 * shelf badges (running pip, filtered counts). Same bounded snapshot the
 * job list reads; no record bodies are returned.
 *
 * Static segment precedence keeps this route ahead of `[jobId]`.
 */
export function GET() {
  ensureV2JobsRestored();
  const response = handleV2HttpJobSummary(getV2JobManager());
  return NextResponse.json(response.body, { status: response.status });
}
