import { ApiError, errorResponse } from "@/lib/api/errors";
import { readMutationBody } from "@/lib/api/body";
import { mutationError } from "@/lib/api/errors";
import { NextRequest, NextResponse } from 'next/server';
import { attachTagToFile, createTag, deleteTag, detachTagFromFile, getAllTags, getTagAliases, getTagFileCounts, getTagsForFile, mergeTags, renameTagPreservingAlias, updateTagColor } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get('fileId');

  if (fileId) {
    return NextResponse.json({ tags: getTagsForFile(fileId) });
  }

  // The Organize surface reads counts and retired names with each tag; both
  // come from the same store in two bounded reads, never per row.
  const aliases = new Map<string, string[]>();
  for (const row of getTagAliases()) {
    const list = aliases.get(row.tagId) ?? [];
    list.push(row.alias);
    aliases.set(row.tagId, list);
  }
  const counts = getTagFileCounts();
  return NextResponse.json({
    tags: getAllTags().map((tag) => ({
      ...tag,
      fileCount: counts[tag.id] ?? 0,
      aliases: aliases.get(tag.id) ?? [],
    })),
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await readMutationBody(request);
    const { name, fileId, tagId } = body;

    if (fileId && tagId) {
      attachTagToFile(fileId, tagId);
      return NextResponse.json({ success: true });
    }

    if (name) {
      const id = createTag(name.trim());
      return NextResponse.json({ success: true, id });
    }

    return errorResponse('Invalid request', 400);
  } catch (error) {
    return mutationError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await readMutationBody(request);
    const { fileId, tagId } = body;

    if (fileId && tagId) {
      detachTagFromFile(fileId, tagId);
      return NextResponse.json({ success: true });
    }

    if (tagId) {
      deleteTag(tagId);
      return NextResponse.json({ success: true });
    }

    return errorResponse('Invalid request', 400);
  } catch (error) {
    return mutationError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await readMutationBody(request);
    const { tagId, color, name, mergeInto } = body;

    if (typeof tagId !== 'string' || !tagId) {
      return errorResponse('tagId is required', 400);
    }

    // Merge moves attachments and retired names into the target and deletes
    // the source tag; rename keeps the old name resolvable as an alias.
    if (typeof mergeInto === 'string' && mergeInto) {
      if (mergeInto === tagId) {
        return errorResponse('A tag cannot be merged into itself', 400);
      }
      try {
        const { moved } = mergeTags(tagId, mergeInto);
        return NextResponse.json({ success: true, moved });
      } catch (error) {
        if (error instanceof Error && /must exist/.test(error.message)) {
          throw new ApiError(error.message, 404);
        }
        throw error;
      }
    }

    if (typeof name === 'string' && name.trim()) {
      try {
        renameTagPreservingAlias(tagId, name.trim());
      } catch (error) {
        if (error instanceof Error && /does not exist/.test(error.message)) {
          throw new ApiError(error.message, 404);
        }
        throw error;
      }
      return NextResponse.json({ success: true });
    }

    if (color !== null && (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color))) {
      return errorResponse('color must be a #rrggbb hex string or null', 400);
    }

    updateTagColor(tagId, color);
    return NextResponse.json({ success: true });
  } catch (error) {
    return mutationError(error);
  }
}
