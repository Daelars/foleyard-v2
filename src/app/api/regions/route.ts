import { NextRequest, NextResponse } from "next/server";

import { ApiError, errorResponse, mutationError } from "@/lib/api/errors";
import {
  createFileRegion,
  deleteFileRegion,
  getFileById,
  listFileRegions,
  updateFileRegion,
} from "@/lib/db";
import {
  normalizeRegionLabel,
} from "@/lib/database/region-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Saved regions for one Audio file (Dossier).
 *
 * Regions are in/out markers with a label, owned by one indexed file.
 * `GET` lists them in start order; `POST` creates, `PATCH` edits, and
 * `DELETE` removes one. All mutations go through the repository so the
 * SQLite range checks and label rules are the last word.
 */

async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  const body = (await request.json().catch(() => {
    throw new ApiError("Request body must be valid JSON");
  })) as unknown;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError("Request body must be an object");
  }
  return body as Record<string, unknown>;
}

function requireFile(fileId: string) {
  const file = getFileById(fileId);
  if (!file || file.removedAt) throw new ApiError("File does not exist", 404);
  return file;
}

function asNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ApiError(`${field} must be a finite number`);
  }
  return value;
}

function asOptionalLabel(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ApiError("label must be a string");
  return value;
}

function mutationFailure(error: unknown) {
  if (error instanceof RangeError) return errorResponse(error.message, 400);
  return mutationError(error);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get("fileId");
  if (!fileId) return errorResponse("No file id provided", 400);
  const file = getFileById(fileId);
  if (!file || file.removedAt) return errorResponse("File not found", 404);
  return NextResponse.json({ regions: listFileRegions(fileId) });
}

export async function POST(request: NextRequest) {
  try {
    const body = await readBody(request);
    const fileId = body.fileId;
    if (typeof fileId !== "string" || !fileId.trim()) {
      throw new ApiError("fileId is required");
    }
    requireFile(fileId);
    const region = createFileRegion(fileId, {
      label: normalizeRegionLabel(asOptionalLabel(body.label)),
      startSeconds: asNumber(body.startSeconds, "startSeconds"),
      endSeconds: asNumber(body.endSeconds, "endSeconds"),
    });
    return NextResponse.json({ region });
  } catch (error) {
    return mutationFailure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await readBody(request);
    if (typeof body.id !== "string" || !body.id.trim()) {
      throw new ApiError("id is required");
    }
    if (
      body.label === undefined &&
      body.startSeconds === undefined &&
      body.endSeconds === undefined
    ) {
      throw new ApiError("Nothing to update");
    }
    const patch: {
      label?: string;
      startSeconds?: number;
      endSeconds?: number;
    } = {};
    if (body.label !== undefined) patch.label = asOptionalLabel(body.label);
    if (body.startSeconds !== undefined) {
      patch.startSeconds = asNumber(body.startSeconds, "startSeconds");
    }
    if (body.endSeconds !== undefined) {
      patch.endSeconds = asNumber(body.endSeconds, "endSeconds");
    }
    const region = updateFileRegion(body.id, patch);
    if (!region) return errorResponse("Region not found", 404);
    return NextResponse.json({ region });
  } catch (error) {
    return mutationFailure(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await readBody(request);
    if (typeof body.id !== "string" || !body.id.trim()) {
      throw new ApiError("id is required");
    }
    if (!deleteFileRegion(body.id)) return errorResponse("Region not found", 404);
    return NextResponse.json({ success: true });
  } catch (error) {
    return mutationFailure(error);
  }
}
