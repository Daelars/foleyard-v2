import { and, asc, count, desc, eq, exists, gte, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { AudioFile, IndexedAudioFile, FileSearchQuery, ScanExistingFileRow, TagOrigin } from "@yard-core";
import { normalizeDirectoryPath } from "@yard-core";
import { decodeFileCursor, fileKeysetFilter } from "../file-cursor";
import { filenameSearch, hasFilenameFts } from "../filename-search";
import { chunkArray, filenameLike, SQLITE_MAX_VARIABLES } from "../sql-parameters";
import * as schema from "@/lib/schema";
import type { FileRepositoryContext } from "./context";

const audioFileColumns = {
  id: schema.files.id,
  path: schema.files.path,
  filename: schema.files.filename,
  libraryRoot: schema.files.libraryRoot,
  directory: schema.files.directory,
  format: schema.files.format,
  duration: schema.files.duration,
  sampleRate: schema.files.sampleRate,
  bitDepth: schema.files.bitDepth,
  channels: schema.files.channels,
  fileSize: schema.files.fileSize,
  mtimeMs: schema.files.mtimeMs,
  isFavorite: schema.files.isFavorite,
  removedAt: schema.files.removedAt,
  createdAt: schema.files.createdAt,
};

function tagIdSubselect(context: FileRepositoryContext, tagId: string) {
  return inArray(
    schema.files.id,
    context.db
      .select({ fileId: schema.fileTags.fileId })
      .from(schema.fileTags)
      .where(eq(schema.fileTags.tagId, tagId)),
  );
}

/**
 * A file belongs to an origin when it has any attachment of that origin.
 * `EXISTS` probes the attachments of one candidate file through the
 * `file_tags` primary key `(file_id, tag_id)` and stops at the first match.
 * The previous `id IN (SELECT file_id FROM file_tags WHERE origin = ?)`
 * materialized the whole origin population for every count and page. The
 * probe needs no origin index: it is an equality lookup on `file_id`, and the
 * origin column is read once per candidate row.
 */
function tagOriginFilter(context: FileRepositoryContext, origin: TagOrigin) {
  return exists(
    context.db
      .select({ fileId: schema.fileTags.fileId })
      .from(schema.fileTags)
      .where(
        and(
          eq(schema.fileTags.fileId, schema.files.id),
          eq(schema.fileTags.origin, origin),
        ),
      ),
  );
}

function buildCollectionFilters(context: FileRepositoryContext, options: FileSearchQuery) {
  const { collectionId, tagId, showRemoved, cursor } = options;
  const collectionFilters = [eq(schema.fileCollections.collectionId, collectionId as string)];

  if (tagId) {
    collectionFilters.push(tagIdSubselect(context, tagId));
  }

  if (!showRemoved) {
    collectionFilters.push(isNull(schema.files.removedAt));
  }

  if (cursor) {
    const decoded = decodeFileCursor(cursor);
    const expectedKey = options.sortKey ?? "filename";
    const expectedDir = options.sortDir === "desc" ? -1 : 1;
    if (!decoded || decoded.key !== expectedKey || decoded.dir !== expectedDir) {
      throw new Error("Invalid file cursor for this ordering.");
    }
    collectionFilters.push(fileKeysetFilter(decoded));
  }

  return collectionFilters;
}

type FilenameFilterMode = "search" | "like" | "none";

function buildFileFilters(
  context: FileRepositoryContext,
  options: FileSearchQuery,
  filenameMode: FilenameFilterMode = "search",
) {
  const { query, favorites, directory, libraryRoot, atLibraryRoot, tagId, tagOrigin, showRemoved, cursor } = options;
  const filters: SQL[] = [];

  if (cursor) {
    const decoded = decodeFileCursor(cursor);
    const expectedKey = options.sortKey ?? "filename";
    const expectedDir = options.sortDir === "desc" ? -1 : 1;
    if (!decoded || decoded.key !== expectedKey || decoded.dir !== expectedDir) {
      throw new Error("Invalid file cursor for this ordering.");
    }
    filters.push(fileKeysetFilter(decoded));
  }

  if (!showRemoved) {
    filters.push(isNull(schema.files.removedAt));
  }

  if (favorites) {
    filters.push(eq(schema.files.isFavorite, true));
  }

  if (libraryRoot) {
    filters.push(eq(schema.files.libraryRoot, libraryRoot));
    if (atLibraryRoot) {
      filters.push(isNull(schema.files.directory));
    }
  }

  if (tagId) {
    filters.push(tagIdSubselect(context, tagId));
  }

  if (tagOrigin) {
    filters.push(tagOriginFilter(context, tagOrigin));
  }

  if (query) {
    if (filenameMode === "like") {
      filters.push(filenameLike(query));
    } else if (filenameMode === "search") {
      filters.push(filenameSearch(context.sqlite, query));
    }
  }

  if (directory) {
    const normalizedDirectory = normalizeDirectoryPath(directory);
    filters.push(
      or(
        eq(schema.files.directory, directory),
        eq(schema.files.directory, normalizedDirectory),
        eq(schema.files.directory, normalizedDirectory.replace(/\//g, "\\")),
      )!,
    );
  }

  return filters;
}

/**
 * Server-side ordering for the Audio file list. Pages must arrive in final
 * order so infinite scroll appends globally-correct rows. Duration ordering
 * mirrors the client sort: Audio files without a duration sort last when
 * ascending and first when descending. Filename and id tiebreakers keep
 * LIMIT/OFFSET paging deterministic.
 */
function buildFileOrderBy(options: FileSearchQuery): SQL[] {
  const descending = options.sortDir === "desc";

  if (options.sortKey === "duration") {
    // NULLS LAST/FIRST matches the previous `duration IS NULL` expression and
    // is index-supported by idx_files_active_duration (#255). The tiebreakers
    // follow the duration direction so a reverse index scan satisfies both.
    return descending
      ? [sql`${schema.files.duration} DESC NULLS FIRST`, desc(schema.files.filename), desc(schema.files.id)]
      : [sql`${schema.files.duration} ASC NULLS LAST`, asc(schema.files.filename), asc(schema.files.id)];
  }

  return [
    descending ? desc(schema.files.filename) : asc(schema.files.filename),
    asc(schema.files.id),
  ];
}

function selectAudioFiles(
  context: FileRepositoryContext,
  filters: SQL[],
  orderBy: SQL[],
  limit: number,
  offset: number,
): AudioFile[] {
  return context.db
    .select(audioFileColumns)
    .from(schema.files)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...orderBy)
    .limit(limit)
    .offset(offset)
    .all() as AudioFile[];
}

function isPrintableAscii(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

/**
 * Ordered filename prefix fast path for type-ahead.
 *
 * A `LIMIT`-sized prefix range result means the query is common in the active
 * filename index, so `filename LIKE %query%` can also fill the page from the
 * same ordered scan. A sparse prefix keeps the FTS path so a rare substring
 * never pays for a full LIKE scan.
 *
 * The probe only predicts density; it never supplies rows. The returned rows
 * come from the LIKE predicate, which matches the FTS set row-for-row (see
 * filename-search.ts), so this is the same list the FTS path would return.
 */
function getOrderedPrefixFastPath(
  context: FileRepositoryContext,
  options: FileSearchQuery,
  limit: number,
): AudioFile[] | null {
  const { query, offset = 0, cursor, sortKey, sortDir } = options;

  if (
    !query ||
    query.length < 3 ||
    !isPrintableAscii(query) ||
    offset !== 0 ||
    cursor ||
    (sortKey !== undefined && sortKey !== "filename") ||
    sortDir === "desc" ||
    limit <= 0 ||
    !hasFilenameFts(context.sqlite)
  ) {
    return null;
  }

  // Prefix range over the same filters but with no substring predicate. This
  // is a cheap index probe: it stops after `limit` rows.
  const prefixFilters = buildFileFilters(context, options, "none");
  prefixFilters.push(gte(schema.files.filename, query));
  prefixFilters.push(lt(schema.files.filename, `${query}\uffff`));

  const prefixRows = context.db
    .select({ id: schema.files.id })
    .from(schema.files)
    .where(and(...prefixFilters))
    .orderBy(asc(schema.files.filename), asc(schema.files.id))
    .limit(limit)
    .all();

  if (prefixRows.length < limit) return null;

  const likeFilters = buildFileFilters(context, options, "like");
  const rows = selectAudioFiles(context, likeFilters, buildFileOrderBy(options), limit, 0);

  return rows.length === limit ? rows : null;
}

/**
 * List-row projection. A browse page does not read `created_at`, so it stays
 * out of the wire payload, and `removed_at` is always null unless the request
 * asks for removed files. Both are still present on the single-record
 * hydration path (`getFilesByIds` → `/api/files?ids=`), which the Dossier and
 * the shelf use. `path` stays: the row's Copy path action and the Dossier
 * sleeve read it from the row itself.
 */
function fileListColumns(includeRemovedAt: boolean) {
  return {
    id: schema.files.id,
    path: schema.files.path,
    filename: schema.files.filename,
    libraryRoot: schema.files.libraryRoot,
    directory: schema.files.directory,
    format: schema.files.format,
    duration: schema.files.duration,
    sampleRate: schema.files.sampleRate,
    bitDepth: schema.files.bitDepth,
    channels: schema.files.channels,
    fileSize: schema.files.fileSize,
    mtimeMs: schema.files.mtimeMs,
    isFavorite: schema.files.isFavorite,
    ...(includeRemovedAt ? { removedAt: schema.files.removedAt } : {}),
  };
}

export function getFiles(context: FileRepositoryContext, options?: FileSearchQuery): AudioFile[] {
    const {
      query,
      favorites,
      collectionId,
      directory,
      libraryRoot,
      atLibraryRoot,
      tagId,
      tagOrigin,
      showRemoved,
      limit = 500,
      offset = 0,
      sortKey,
      sortDir,
      cursor,
    } = options ?? {};
    const orderBy = buildFileOrderBy({ sortKey, sortDir });

    if (collectionId) {
      const collectionFilters = buildCollectionFilters(context, {
        collectionId,
        tagId,
        showRemoved,
        sortKey,
        sortDir,
        cursor,
      });

      const rows = context.db
        .select(fileListColumns(showRemoved === true))
        .from(schema.fileCollections)
        .innerJoin(schema.files, eq(schema.fileCollections.fileId, schema.files.id))
        .where(and(...collectionFilters))
        .orderBy(...orderBy)
        .limit(limit)
        .offset(offset)
        .all();

      return rows as AudioFile[];
    }

    const filterOptions: FileSearchQuery = {
      query,
      favorites,
      directory,
      libraryRoot,
      atLibraryRoot,
      tagId,
      tagOrigin,
      showRemoved,
      sortKey,
      sortDir,
      cursor,
      offset,
    };

    const fastPath = getOrderedPrefixFastPath(context, filterOptions, limit);
    if (fastPath !== null) return fastPath;

    const filters = buildFileFilters(context, filterOptions);

    return context.db
      .select(fileListColumns(showRemoved === true))
      .from(schema.files)
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(...orderBy)
      .limit(limit)
      .offset(offset)
      .all() as AudioFile[];
  }

export function getFileCount(context: FileRepositoryContext, options?: FileSearchQuery): number {
    const { collectionId, tagId, showRemoved } = options ?? {};

    if (collectionId) {
      const collectionFilters = buildCollectionFilters(context, { collectionId, tagId, showRemoved });
      const result = context.db
        .select({ count: count() })
        .from(schema.fileCollections)
        .innerJoin(schema.files, eq(schema.fileCollections.fileId, schema.files.id))
        .where(and(...collectionFilters))
        .get();

      return result?.count ?? 0;
    }

    const filters = buildFileFilters(context, options ?? {});

    const result = context.db
      .select({ count: count() })
      .from(schema.files)
      .where(filters.length ? and(...filters) : undefined)
      .get();

    return result?.count ?? 0;
  }

export function getAllFilesIncludingRemoved(context: FileRepositoryContext): IndexedAudioFile[] {
    return context.db
      .select({
        id: schema.files.id,
        path: schema.files.path,
        filename: schema.files.filename,
        libraryRoot: schema.files.libraryRoot,
        directory: schema.files.directory,
        format: schema.files.format,
        codec: schema.files.codec,
        duration: schema.files.duration,
        sampleRate: schema.files.sampleRate,
        bitDepth: schema.files.bitDepth,
        channels: schema.files.channels,
        fileSize: schema.files.fileSize,
        isFavorite: schema.files.isFavorite,
        removedAt: schema.files.removedAt,
        lastScannedAt: schema.files.lastScannedAt,
        mtimeMs: schema.files.mtimeMs,
      })
      .from(schema.files)
      .all() as IndexedAudioFile[];
  }

/**
 * Narrow scan-cleanup projection: only the fields removal reconciliation
 * consumes (path, library root, removed state). Raw select without Drizzle
 * mapping; used by ScanRunner before discovery so a large library is not
 * fully materialized through the repository mapping for every scan.
 */
export function getScanCleanupRows(context: FileRepositoryContext): Array<{
  path: string;
  libraryRoot: string | null;
  removedAt: string | null;
}> {
    return context.sqlite
      .prepare("SELECT path, library_root AS libraryRoot, removed_at AS removedAt FROM files")
      .all() as Array<{ path: string; libraryRoot: string | null; removedAt: string | null }>;
  }

/**
 * Narrow scan projection for reconcile: identity, removal state and the
 * recorded metadata outcome. Raw select without Drizzle mapping, chunked under
 * the bind-variable ceiling.
 */
export function getScanExistingRows(
  context: FileRepositoryContext,
  paths: string[],
): ScanExistingFileRow[] {
  if (paths.length === 0) {
    return [];
  }

  const rows: ScanExistingFileRow[] = [];
  const chunkSize = Math.max(1, SQLITE_MAX_VARIABLES - 1);

  for (const chunk of chunkArray(paths, chunkSize)) {
    const placeholders = chunk.map(() => "?").join(", ");
    const statement = context.sqlite.prepare(
      `SELECT id, path, library_root AS libraryRoot, directory, duration,
              file_size AS fileSize, mtime_ms AS mtimeMs, removed_at AS removedAt,
              metadata_outcome_size AS metadataOutcomeSize,
              metadata_outcome_mtime_ms AS metadataOutcomeMtimeMs,
              metadata_outcome_version AS metadataOutcomeVersion
       FROM files
       WHERE path IN (${placeholders})`,
    );
    rows.push(...(statement.all(...chunk) as ScanExistingFileRow[]));
  }

  return rows;
}

export function getFileById(context: FileRepositoryContext, id: string): IndexedAudioFile | null {
  return (context.db.select().from(schema.files).where(eq(schema.files.id, id)).get() ?? null) as IndexedAudioFile | null;
}

/**
 * Live files touched by the scan that started at `sinceIso`: the
 * post-scan auto-tag trigger's arrival list. Removed files never qualify.
 */
export function getFileByPath(context: FileRepositoryContext, filePath: string): IndexedAudioFile | null {
    return (context.db.select().from(schema.files).where(eq(schema.files.path, filePath)).get() ?? null) as IndexedAudioFile | null;
  }

export function getFilesByPaths(context: FileRepositoryContext, paths: string[]): IndexedAudioFile[] {    if (paths.length === 0) {
      return [];
    }

    const results: IndexedAudioFile[] = [];
    const chunkSize = Math.max(1, SQLITE_MAX_VARIABLES - 1);

    for (const chunk of chunkArray(paths, chunkSize)) {
      const rows = context.db
        .select()
        .from(schema.files)
        .where(inArray(schema.files.path, chunk))
        .all() as IndexedAudioFile[];

      results.push(...rows);
    }

    return results;
  }

export function getFilesByIds(context: FileRepositoryContext, ids: string[]): IndexedAudioFile[] {
    if (ids.length === 0) {
      return [];
    }

    const results: IndexedAudioFile[] = [];
    const chunkSize = Math.max(1, SQLITE_MAX_VARIABLES - 1);

    for (const chunk of chunkArray(ids, chunkSize)) {
      const rows = context.db
        .select()
        .from(schema.files)
        .where(inArray(schema.files.id, chunk))
        .all() as IndexedAudioFile[];

      results.push(...rows);
    }

    return results;
  }
