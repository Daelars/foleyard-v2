import { errorResponse } from "@/lib/api/errors";
import fs from "node:fs";
import path from "node:path";

import { NextRequest, NextResponse } from "next/server";

import { getFileById, getLibraryRoots } from "@/lib/db";
import { recordRecentMakePackFile } from "@/lib/extensions-v2/recent-source-store";
import { resolveExistingPathWithinRoots } from "@/lib/filesystem-boundary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".aif": "audio/aiff",
  ".aiff": "audio/aiff",
  ".aac": "audio/aac",
  ".m4a": "audio/mp4",
};

type ByteRange = { start: number; end: number };

function parseByteRange(value: string, size: number): ByteRange | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) return null;

  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    return { start: Math.max(0, size - suffixLength), end: size - 1 };
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    start >= size ||
    requestedEnd < start
  ) {
    return null;
  }

  return { start, end: Math.min(requestedEnd, size - 1) };
}

function streamResponse(
  request: NextRequest,
  filePath: string,
  headers: Record<string, string>,
  range?: ByteRange,
) {
  const file = fs.createReadStream(filePath, range);
  const chunks = file[Symbol.asyncIterator]();
  let stopped = false;
  let abort: () => void;
  const stop = () => {
    stopped = true;
    request.signal.removeEventListener("abort", abort);
    file.destroy();
  };
  // Readable.toWeb can enqueue buffered data after cancellation when a
  // Node stream resume is already scheduled. Pull one chunk at a time and
  // check cancellation again after each pending read completes.
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      abort = () => {
        if (stopped) return;
        stop();
        controller.close();
      };
      if (request.signal.aborted) abort();
      else request.signal.addEventListener("abort", abort, { once: true });
    },
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (stopped) return;
        if (done) {
          stop();
          controller.close();
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        if (stopped) return;
        stop();
        controller.error(error);
      }
    },
    cancel() {
      stop();
    },
  });
  return new NextResponse(body, {
    status: range ? 206 : 200,
    headers,
  });
}

/**
 * Explicit preview record. The streaming GET below is a transport: the deck's
 * `<audio>` element, a Range seek and the client waveform decoder all read it,
 * so recording there turned every waveform read into a "recently previewed"
 * entry. The player reports its `play` event here instead.
 */
export async function POST(request: NextRequest) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return errorResponse("No file identified", 400);
  }

  const indexedFile = getFileById(id);
  if (!indexedFile || indexedFile.removedAt) {
    return errorResponse("File not found", 404);
  }

  recordRecentMakePackFile(indexedFile.id);
  return NextResponse.json({ ok: true });
}

export async function GET(request: NextRequest) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return errorResponse("No file identified", 400);
  }

  const indexedFile = getFileById(id);
  if (!indexedFile || indexedFile.removedAt) {
    return errorResponse("File not found", 404);
  }

  try {
    const filePath = await resolveExistingPathWithinRoots(
      indexedFile.path,
      getLibraryRoots(),
    );
    if (!filePath) {
      return errorResponse("File not found", 404);
    }

    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) {
      return errorResponse("File not found", 404);
    }

    const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
    const rangeHeader = request.headers.get("range");

    if (rangeHeader) {
      const range = parseByteRange(rangeHeader, stat.size);
      if (!range) {
        return new NextResponse(null, {
          status: 416,
          headers: {
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes */${stat.size}`,
          },
        });
      }

      return streamResponse(request, filePath, {
        "Accept-Ranges": "bytes",
        "Content-Length": String(range.end - range.start + 1),
        "Content-Range": `bytes ${range.start}-${range.end}/${stat.size}`,
        "Content-Type": contentType,
      }, range);
    }

    return streamResponse(request, filePath, {
      "Accept-Ranges": "bytes",
      "Content-Length": String(stat.size),
      "Content-Type": contentType,
    });
  } catch (error) {
    console.error("Audio stream error:", error);
    return errorResponse("Failed to read file", 500);
  }
}
