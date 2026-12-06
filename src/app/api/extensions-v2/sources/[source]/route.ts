import { NextResponse } from "next/server";

import {
  createRecentSelectionSource,
  createShelfSelectionSource,
} from "@/lib/extensions-v2/sources";

export const dynamic = "force-dynamic";

/**
 * GET /api/extensions-v2/sources/:source — the ids a named Make Pack source
 * resolves to today. Both names are the application-owned sources the v2
 * host hands to make-pack-v2 (`shelf`, `recent`), read through the same
 * adapters, so the dialog's counts are the ids a pack would actually take.
 * Data only; never executes a command and never writes.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ source: string }> },
) {
  const { source } = await context.params;
  const named =
    source === "shelf"
      ? createShelfSelectionSource()
      : source === "recent"
        ? createRecentSelectionSource()
        : null;
  if (!named) {
    return NextResponse.json(
      { ok: false, error: { code: "source-unknown", message: `Unknown source "${source}".` } },
      { status: 404 },
    );
  }
  try {
    const fileIds = named.listIds();
    return NextResponse.json({ ok: true, source, fileIds });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "source-unavailable",
          message: error instanceof Error ? error.message : String(error),
        },
      },
      { status: 500 },
    );
  }
}
