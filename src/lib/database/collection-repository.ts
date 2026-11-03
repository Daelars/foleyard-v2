import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { v4 as uuid } from "uuid";

import type { CollectionRepository } from "@yard-core";
import type { Collection } from "@yard-core";

import { sqlite as defaultSqlite } from "./connection";
import { filenameSearch } from "./filename-search";
import { chunkArray, SQLITE_MAX_VARIABLES } from "./sql-parameters";
import { extractSmartQuery } from "@/lib/smart-collection-filter";
import * as schema from "@/lib/schema";

import type Database from "better-sqlite3";

export interface GetAllCollectionsOptions {
  /**
   * Skip the per-smart-collection COUNT(*) scan (the default). Smart counts
   * are resolved lazily per collection via getSmartCollectionCount, so the
   * list endpoint stays a single grouped join.
   */
  includeSmartCounts?: boolean;
}

function countFilesMatchingQuery(
  sqlite: Database,
  db: ReturnType<typeof drizzle<typeof schema>>,
  query: string,
): number {
  const result = db
    .select({ count: count() })
    .from(schema.files)
    .where(and(sql`${schema.files.removedAt} IS NULL`, filenameSearch(sqlite, query)))
    .get() as { count: number } | undefined;
  return result?.count ?? 0;
}

export class SqliteCollectionRepository implements CollectionRepository {
  private sqlite: Database;
  private db: ReturnType<typeof drizzle<typeof schema>>;

  constructor(sqlite: Database) {
    this.sqlite = sqlite;
    this.db = drizzle(sqlite, { schema });
  }

  /** Indexed primary-key existence check; never touches membership rows. */
  collectionExists(id: string): boolean {
    const row = this.db
      .select({ id: schema.collections.id })
      .from(schema.collections)
      .where(eq(schema.collections.id, id))
      .get();
    return row !== undefined;
  }

  /**
   * Indexed name-uniqueness check. Pass `exceptId` to exclude the collection
   * being renamed; memberships and counts are never read (#252).
   */
  collectionNameExists(name: string, exceptId?: string): boolean {
    const row = this.db
      .select({ id: schema.collections.id })
      .from(schema.collections)
      .where(
        exceptId
          ? and(eq(schema.collections.name, name), ne(schema.collections.id, exceptId))
          : eq(schema.collections.name, name),
      )
      .get();
    return row !== undefined;
  }

  /**
   * Point fetch by id with a bounded membership count for that collection
   * only — no whole-membership aggregate (#252).
   */
  getCollectionById(id: string): Collection | null {
    const row = this.db
      .select({
        id: schema.collections.id,
        name: schema.collections.name,
        color: schema.collections.color,
        createdAt: schema.collections.createdAt,
        isSmart: schema.collections.isSmart,
        filter: schema.collections.filter,
      })
      .from(schema.collections)
      .where(eq(schema.collections.id, id))
      .get();
    if (!row) return null;
    const counted = this.db
      .select({ count: count() })
      .from(schema.fileCollections)
      .innerJoin(schema.files, eq(schema.files.id, schema.fileCollections.fileId))
      .where(
        and(
          eq(schema.fileCollections.collectionId, id),
          sql`${schema.files.removedAt} IS NULL`,
        ),
      )
      .get() as { count: number } | undefined;
    return { ...row, fileCount: counted?.count ?? 0 } as unknown as Collection;
  }

  getAllCollections(options?: GetAllCollectionsOptions): Collection[] {
    const collections = this.db
      .select({
        id: schema.collections.id,
        name: schema.collections.name,
        color: schema.collections.color,
        createdAt: schema.collections.createdAt,
        isSmart: schema.collections.isSmart,
        filter: schema.collections.filter,
        fileCount: count(schema.files.id),
      })
      .from(schema.collections)
      .leftJoin(schema.fileCollections, eq(schema.fileCollections.collectionId, schema.collections.id))
      .leftJoin(schema.files, and(eq(schema.files.id, schema.fileCollections.fileId), sql`${schema.files.removedAt} IS NULL`))
      .groupBy(schema.collections.id)
      .orderBy(asc(schema.collections.name))
      .all() as unknown as Collection[];

    for (const c of collections) {
      if (options?.includeSmartCounts && c.isSmart && c.filter) {
        const query = extractSmartQuery(c.filter);
        if (query) {
          c.fileCount = countFilesMatchingQuery(this.sqlite, this.db, query);
        }
      }
    }

    return collections;
  }

  /**
   * Lazy count for one smart collection, resolved on open. Returns null
   * when the collection is regular, has no query, or has an invalid
   * filter.
   */
  getSmartCollectionCount(collectionId: string): number | null {
    const row = this.db
      .select({
        isSmart: schema.collections.isSmart,
        filter: schema.collections.filter,
      })
      .from(schema.collections)
      .where(eq(schema.collections.id, collectionId))
      .get() as { isSmart: number | boolean; filter: string | null } | undefined;
    if (!row || !row.isSmart) {
      return null;
    }
    const query = extractSmartQuery(row.filter);
    if (!query) {
      return null;
    }
    return countFilesMatchingQuery(this.sqlite, this.db, query);
  }

  /**
   * Batched smart counts: one criteria read for the whole id set, then one
   * filename count per *distinct* query. Collections sharing a saved query
   * share a single count, so a shelf of 25 saved searches plus duplicates
   * costs one collection read instead of two statements per row. Missing,
   * regular, and invalid-filter Collections map to `null`, exactly like
   * `getSmartCollectionCount`. Every requested id is present in the result.
   */
  countSmartMany(collectionIds: string[]): Map<string, number | null> {
    const uniqueIds = [...new Set(collectionIds)];
    if (uniqueIds.length === 0) {
      return new Map();
    }
    // One read snapshot for the whole page: the criteria and every count
    // see the same committed state, so identical queries cannot disagree
    // and no per-id re-read sees a persistent writer mid-flight.
    const readSnapshot = this.sqlite.transaction(() => {
      const counts = new Map<string, number | null>();

      const queryById = new Map<string, string | null>();
      for (const chunk of chunkArray(uniqueIds, SQLITE_MAX_VARIABLES)) {
        const rows = this.db
          .select({
            id: schema.collections.id,
            isSmart: schema.collections.isSmart,
            filter: schema.collections.filter,
          })
          .from(schema.collections)
          .where(inArray(schema.collections.id, chunk))
          .all() as Array<{ id: string; isSmart: number | boolean; filter: string | null }>;
        for (const row of rows) {
          queryById.set(row.id, row.isSmart ? extractSmartQuery(row.filter) : null);
        }
      }

      const countsByQuery = new Map<string, number>();
      for (const query of queryById.values()) {
        if (!query || countsByQuery.has(query)) continue;
        countsByQuery.set(query, countFilesMatchingQuery(this.sqlite, this.db, query));
      }

      for (const id of uniqueIds) {
        const query = queryById.get(id);
        counts.set(id, query ? (countsByQuery.get(query) ?? 0) : null);
      }
      return counts;
    });
    return readSnapshot();
  }

  createCollection(name: string, isSmart?: boolean, filter?: string): string {
    const id = uuid();
    this.db.insert(schema.collections).values({ id, name, isSmart: isSmart ? 1 : 0, filter }).run();
    return id;
  }

  createSmartCollection(name: string, filter: string): string {
    return this.createCollection(name, true, filter);
  }

  renameCollection(id: string, name: string): void {
    this.db.update(schema.collections).set({ name }).where(eq(schema.collections.id, id)).run();
  }

  updateCollectionColor(id: string, color: string | null): void {
    this.db.update(schema.collections).set({ color }).where(eq(schema.collections.id, id)).run();
  }

  updateCollectionFilter(id: string, filter: string): void {
    this.db.update(schema.collections).set({ filter }).where(eq(schema.collections.id, id)).run();
  }

  deleteCollection(collectionId: string): void {
    this.db.delete(schema.fileCollections)
      .where(eq(schema.fileCollections.collectionId, collectionId))
      .run();
    this.db.delete(schema.collections).where(eq(schema.collections.id, collectionId)).run();
  }

  /**
   * Regular-collection membership for one page of files, keyed by file id.
   * One indexed join for the whole page; a file with no membership is absent
   * from the map rather than stored as an empty entry.
   */
  getCollectionsForFiles(
    fileIds: string[],
  ): Map<string, Array<{ id: string; name: string }>> {
    const byFile = new Map<string, Array<{ id: string; name: string }>>();
    if (fileIds.length === 0) {
      return byFile;
    }
    const rows = this.db
      .select({
        fileId: schema.fileCollections.fileId,
        id: schema.collections.id,
        name: schema.collections.name,
      })
      .from(schema.fileCollections)
      .innerJoin(
        schema.collections,
        eq(schema.collections.id, schema.fileCollections.collectionId),
      )
      .where(inArray(schema.fileCollections.fileId, fileIds))
      .orderBy(asc(schema.collections.name))
      .all();
    for (const row of rows) {
      const list = byFile.get(row.fileId);
      const entry = { id: row.id, name: row.name };
      if (list) {
        list.push(entry);
      } else {
        byFile.set(row.fileId, [entry]);
      }
    }
    return byFile;
  }

  attachFileToCollection(fileId: string, collectionId: string): void {
    this.db.insert(schema.fileCollections)
      .values({ fileId, collectionId })
      .onConflictDoNothing()
      .run();
  }

  detachFileFromCollection(fileId: string, collectionId: string): void {
    this.db.delete(schema.fileCollections)
      .where(
        and(
          eq(schema.fileCollections.fileId, fileId),
          eq(schema.fileCollections.collectionId, collectionId),
        ),
      )
      .run();
  }

  convertToRegularCollection(collectionId: string): void {
    const collection = this.db
      .select({ filter: schema.collections.filter })
      .from(schema.collections)
      .where(eq(schema.collections.id, collectionId))
      .get() as { filter: string | null } | undefined;

    const query = extractSmartQuery(collection?.filter ?? null);
    if (query) {
      const files = this.db
        .select({ id: schema.files.id })
        .from(schema.files)
        .where(
          and(
            sql`${schema.files.removedAt} IS NULL`,
            filenameSearch(this.sqlite, query),
          ),
        )
        .all() as { id: string }[];

      const insertValues = files.map((f) => ({
        fileId: f.id,
        collectionId,
      }));

      if (insertValues.length > 0) {
        this.db.insert(schema.fileCollections).values(insertValues).onConflictDoNothing().run();
      }
    }

    this.db
      .update(schema.collections)
      .set({ isSmart: 0, filter: null })
      .where(eq(schema.collections.id, collectionId))
      .run();
  }
}

let _collectionRepo: SqliteCollectionRepository | null = null;
function getCollectionRepo(): SqliteCollectionRepository {
  if (!_collectionRepo) {
    _collectionRepo = new SqliteCollectionRepository(defaultSqlite as unknown as Database);
  }
  return _collectionRepo;
}

export const getAllCollections = (options?: GetAllCollectionsOptions) => getCollectionRepo().getAllCollections(options);
export const collectionExists = (id: string) => getCollectionRepo().collectionExists(id);
export const collectionNameExists = (name: string, exceptId?: string) => getCollectionRepo().collectionNameExists(name, exceptId);
export const getCollectionById = (id: string) => getCollectionRepo().getCollectionById(id);
export const getSmartCollectionCount = (collectionId: string) => getCollectionRepo().getSmartCollectionCount(collectionId);
export const getSmartCollectionCounts = (collectionIds: string[]) => getCollectionRepo().countSmartMany(collectionIds);
export const createCollection = (name: string, isSmart?: boolean, filter?: string) => getCollectionRepo().createCollection(name, isSmart, filter);
export const createSmartCollection = (name: string, filter: string) => getCollectionRepo().createSmartCollection(name, filter);
export const renameCollection = (id: string, name: string) => getCollectionRepo().renameCollection(id, name);
export const updateCollectionColor = (id: string, color: string | null) => getCollectionRepo().updateCollectionColor(id, color);
export const updateCollectionFilter = (id: string, filter: string) => getCollectionRepo().updateCollectionFilter(id, filter);
export const deleteCollection = (collectionId: string) => getCollectionRepo().deleteCollection(collectionId);
export const getCollectionsForFiles = (fileIds: string[]) => getCollectionRepo().getCollectionsForFiles(fileIds);
export const attachFileToCollection = (fileId: string, collectionId: string) => getCollectionRepo().attachFileToCollection(fileId, collectionId);
export const detachFileFromCollection = (fileId: string, collectionId: string) => getCollectionRepo().detachFileFromCollection(fileId, collectionId);
export const convertToRegularCollection = (collectionId: string) => getCollectionRepo().convertToRegularCollection(collectionId);
