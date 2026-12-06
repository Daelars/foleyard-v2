import { errorResponse } from "@/lib/api/errors";
import { readMutationBody } from "@/lib/api/body";
import { mutationError } from "@/lib/api/errors";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, parsePageInteger } from "@/lib/api/pagination";
import { encodeFileCursor } from "@/lib/database/file-cursor";
import type { TagOrigin } from "@yard-core";
import { NextRequest, NextResponse } from 'next/server';
import { deleteFiles } from '@/lib/files/delete-files';
import { attachTagToFile, detachTagFromFile, getAttachmentsForFiles, getCollectionsForFiles, getFileCount, getFiles, getFilesByIds, getTagsForFiles, setFavorites, setFileTagBatch, toggleFavorite } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Upper bound for one ids-hydration read so a huge id list cannot OOM the route. */
export const MAX_HYDRATE_IDS = 1000;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const idsParam = searchParams.get('ids');
  if (idsParam !== null) {
    return hydrateByIds(idsParam);
  }
  const query = searchParams.get('q');
  const favorites = searchParams.get('favorites');
  const collectionId = searchParams.get('collectionId');
  const directory = searchParams.get('directory');
  const libraryRoot = searchParams.get('libraryRoot');
  const atLibraryRoot = searchParams.get('atLibraryRoot') === 'true';
  const tagId = searchParams.get('tagId');
  const origin = searchParams.get('origin');
  const showRemoved = searchParams.get('showRemoved') === 'true';
  const sortKey = searchParams.get('sortKey') ?? 'filename';
  const sortDir = searchParams.get('sortDir') ?? 'asc';
  const limit = parsePageInteger(searchParams.get('limit'), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
  const offset = parsePageInteger(searchParams.get('offset'), 0, 0);
  const cursor = searchParams.get('cursor');

  if (limit === null || offset === null) {
    return errorResponse(`limit must be an integer from 1 to ${MAX_PAGE_SIZE}; offset must be a non-negative integer`, 400);
  }

  if (sortKey !== 'filename' && sortKey !== 'duration') {
    return errorResponse('sortKey must be filename or duration', 400);
  }

  if (sortDir !== 'asc' && sortDir !== 'desc') {
    return errorResponse('sortDir must be asc or desc', 400);
  }

  if (origin !== null && origin !== 'manual' && origin !== 'deterministic' && origin !== 'semantic_ai') {
    return errorResponse('origin must be manual, deterministic, or semantic_ai', 400);
  }

  // Fetch one extra row so `hasMore` is exact at page boundaries, then page
  // via keyset cursor when one is supplied and offset otherwise (#256).
  // The scope filters are shared with the count so the header's total is the
  // scope's whole population, not the length of this page.
  const scopeFilters = {
    query: query ?? undefined,
    favorites: favorites === 'true',
    collectionId,
    directory,
    libraryRoot,
    atLibraryRoot,
    tagId,
    tagOrigin: origin as TagOrigin | null,
    showRemoved,
  };
  let probe;
  try {
    probe = getFiles({
      ...scopeFilters,
      limit: limit + 1,
      offset: cursor ? 0 : offset,
      ...(cursor ? { cursor } : {}),
      sortKey,
      sortDir,
    });
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : 'Invalid cursor', 400);
  }
  const hasMore = probe.length > limit;
  const files = hasMore ? probe.slice(0, limit) : probe;
  const last = files[files.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeFileCursor({
          key: sortKey,
          dir: sortDir === 'desc' ? -1 : 1,
          filename: last.filename,
          id: last.id,
          duration: last.duration,
        })
      : null;

  const filesWithTags = withTags(files);

  return NextResponse.json({
    files: filesWithTags,
    limit,
    offset,
    nextCursor,
    // The scope's real population (every filter applied), for the library
    // header's "N files" line; `files.length` is only this page.
    total: getFileCount(scopeFilters),
    favoritesTotal: getFileCount({ favorites: true }),
    hasMore,
  });
}

function withTags<T extends { id: string }>(files: T[]) {
  const fileIds = files.map((f) => f.id);
  const tagsByFile = getTagsForFiles(fileIds);
  const attachmentsByFile = getAttachmentsForFiles(fileIds);
  // The detail pane shows placement without a second request per row.
  const collectionsByFile = getCollectionsForFiles(fileIds);

  return files.map((file) => {
    const origins = new Map(
      (attachmentsByFile.get(file.id) ?? []).map((entry) => [entry.tagId, entry]),
    );
    return {
      ...file,
      tags: (tagsByFile.get(file.id) ?? []).map((tag) => {
        const attachment = origins.get(tag.id);
        return attachment
          ? { ...tag, origin: attachment.origin, confidence: attachment.confidence }
          : tag;
      }),
      collections: collectionsByFile.get(file.id) ?? [],
    };
  });
}

/**
 * Hydrate an explicit id list into file records in request order,
 * skipping ids that left the index or were removed. Serves the Sound
 * Shelf v2 view: the v2 list command owns membership and repair, this
 * route only maps ids to records.
 */
function hydrateByIds(idsParam: string) {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of idsParam.split(",")) {
    const id = part.trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  if (ids.length > MAX_HYDRATE_IDS) {
    return errorResponse(`ids must contain at most ${MAX_HYDRATE_IDS} entries`, 400);
  }
  const byId = new Map(getFilesByIds(ids).map((file) => [file.id, file]));
  const files = ids
    .map((id) => byId.get(id) ?? null)
    .filter(
      (file): file is NonNullable<ReturnType<typeof byId.get>> =>
        file !== null && file.removedAt === null,
    );
  return NextResponse.json({ files: withTags(files) });
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await readMutationBody(request);
    const { id, action } = body;

    if (action === 'toggleFavorite') {
      if (typeof id !== 'string' || !id.trim()) {
        return errorResponse('id must be a non-empty string', 400);
      }
      if (body.isFavorite !== undefined) {
        if (typeof body.isFavorite !== 'boolean') {
          return errorResponse('isFavorite must be a boolean', 400);
        }
        setFavorites([id], body.isFavorite);
      } else {
        await toggleFavorite(id);
      }
      return NextResponse.json({ success: true, favoritesTotal: getFileCount({ favorites: true }) });
    }

    if (action === 'setFavorites') {
      const { ids, isFavorite } = body;
      if (!Array.isArray(ids) || ids.some((entry) => typeof entry !== 'string' || !entry)) {
        return errorResponse('ids must be string[]', 400);
      }
      if (typeof isFavorite !== 'boolean') {
        return errorResponse('isFavorite must be a boolean', 400);
      }
      try {
        setFavorites(ids, isFavorite);
      } catch (error) {
        if (error instanceof Error && /does not exist/.test(error.message)) {
          return errorResponse(error.message, 404);
        }
        throw error;
      }
      return NextResponse.json({ success: true, favoritesTotal: getFileCount({ favorites: true }) });
    }

    if (action === 'setFileTag') {
      const { fileIds, tagId, attached } = body;
      if (!Array.isArray(fileIds) || fileIds.some((entry) => typeof entry !== 'string' || !entry)) {
        return errorResponse('fileIds must be string[]', 400);
      }
      if (typeof tagId !== 'string' || !tagId.trim()) {
        return errorResponse('tagId must be a non-empty string', 400);
      }
      if (typeof attached !== 'boolean') {
        return errorResponse('attached must be a boolean', 400);
      }
      try {
        setFileTagBatch(fileIds, tagId, attached);
      } catch (error) {
        if (error instanceof Error && /does not exist/.test(error.message)) {
          return errorResponse(error.message, 404);
        }
        throw error;
      }
      return NextResponse.json({ success: true, favoritesTotal: getFileCount({ favorites: true }) });
    }

    if (action === 'attachTag') {
      const { tagId } = body;
      if (typeof id !== 'string' || !id.trim()) {
        return errorResponse('id must be a non-empty string', 400);
      }
      if (typeof tagId !== 'string' || !tagId.trim()) {
        return errorResponse('tagId must be a non-empty string', 400);
      }
      attachTagToFile(id, tagId);
      return NextResponse.json({ success: true });
    }

    if (action === 'detachTag') {
      const { tagId } = body;
      if (typeof id !== 'string' || !id.trim()) {
        return errorResponse('id must be a non-empty string', 400);
      }
      if (typeof tagId !== 'string' || !tagId.trim()) {
        return errorResponse('tagId must be a non-empty string', 400);
      }
      detachTagFromFile(id, tagId);
      return NextResponse.json({ success: true });
    }

    return errorResponse('Unknown action', 400);
  } catch (error) {
    return mutationError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await readMutationBody(request, false);
    const { fileIds, permanent } = body;

    if (
      !Array.isArray(fileIds) ||
      fileIds.some((id) => typeof id !== 'string')
    ) {
      return errorResponse('fileIds must be string[]', 400);
    }

    const { removed, failed, trashed, unlinked } = await deleteFiles(fileIds, permanent === true);

    return NextResponse.json({ removed, failed, trashed, unlinked });
  } catch (error) {
    return mutationError(error);
  }
}
