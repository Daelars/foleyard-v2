import { NextRequest, NextResponse } from "next/server";

import { readMutationBody } from "@/lib/api/body";
import { errorResponse, mutationError } from "@/lib/api/errors";
import { requestFileAnalysis } from "@/lib/audio-analysis/file-analysis";
import { getFileById, getLibraryRoots } from "@/lib/db";
import { resolveExistingPathWithinRoots } from "@/lib/filesystem-boundary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Measured peak/LUFS readouts for the Dossier pane.
 *
 * `GET /api/analysis?id=<fileId>` serves the cached row, or answers 202
 * `pending` and starts one background decode. `POST` with
 * `{ fileId, force? }` is the command entry point: it requests a fresh
 * measurement even when a cached row exists.
 */

async function resolveAnalyzedFile(fileId: string) {
  const file = getFileById(fileId);
  if (!file || file.removedAt) return null;
  return resolveExistingPathWithinRoots(file.path, getLibraryRoots());
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get("id");
  if (!fileId) return errorResponse("No file id provided", 400);

  const filePath = await resolveAnalyzedFile(fileId);
  if (!filePath) return errorResponse("File not found", 404);

  const state = requestFileAnalysis({ fileId, filePath });
  return NextResponse.json(state, { status: state.status === "pending" ? 202 : 200 });
}

export async function POST(request: NextRequest) {
  try {
    const body = await readMutationBody(request);
    const fileId = body.fileId;
    if (typeof fileId !== "string" || !fileId) {
      return errorResponse("fileId is required", 400);
    }
    if (body.force !== undefined && typeof body.force !== "boolean") {
      return errorResponse("force must be a boolean", 400);
    }

    const filePath = await resolveAnalyzedFile(fileId);
    if (!filePath) return errorResponse("File not found", 404);

    const state = requestFileAnalysis({
      fileId,
      filePath,
      force: body.force === true,
    });
    return NextResponse.json(state, { status: state.status === "pending" ? 202 : 200 });
  } catch (error) {
    return mutationError(error);
  }
}
