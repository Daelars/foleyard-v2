import { sql } from 'drizzle-orm';
import { blob, index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const files = sqliteTable('files', {
  id: text('id').primaryKey(),
  path: text('path').notNull().unique(),
  filename: text('filename').notNull(),
  libraryRoot: text('library_root'),
  directory: text('directory'),
  format: text('format'),
  codec: text('codec'),
  duration: real('duration'),
  sampleRate: integer('sample_rate'),
  bitDepth: integer('bit_depth'),
  channels: integer('channels'),
  fileSize: integer('file_size'),
  mtimeMs: integer('mtime_ms'),
  /**
   * Identity of the extraction attempt that last failed or found no duration,
   * written by the scanner. Null means the last extraction produced metadata.
   */
  metadataOutcomeSize: integer('metadata_outcome_size'),
  metadataOutcomeMtimeMs: integer('metadata_outcome_mtime_ms'),
  metadataOutcomeVersion: integer('metadata_outcome_version'),
  isFavorite: integer('is_favorite', { mode: 'boolean' }).default(false),
  removedAt: text('removed_at'),
  lastScannedAt: text('last_scanned_at'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});

export const tags = sqliteTable('tags', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  color: text('color'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});

export const fileTags = sqliteTable(
  'file_tags',
  {
    fileId: text('file_id').notNull().references(() => files.id),
    tagId: text('tag_id').notNull().references(() => tags.id),
    origin: text('origin').notNull().default('manual'),
    confidence: real('confidence'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  // The primary key `(file_id, tag_id)` serves the origin `EXISTS` probe and
  // per-file attachment reads; `tag_id` serves reverse lookups. No origin
  // index: it would not change any plan and would tax every attachment write.
  (table) => [
    primaryKey({ columns: [table.fileId, table.tagId] }),
    index('idx_file_tags_tag_id').on(table.tagId),
  ],
);

export const tagAliases = sqliteTable(
  'tag_aliases',
  {
    alias: text('alias').primaryKey(),
    tagId: text('tag_id').notNull().references(() => tags.id),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index('idx_tag_aliases_tag_id').on(table.tagId)],
);

export const fileEmbeddings = sqliteTable(
  'file_embeddings',
  {
    fileId: text('file_id').notNull().references(() => files.id),
    model: text('model').notNull(),
    dim: integer('dim').notNull(),
    vec: blob('vec', { mode: 'buffer' }).notNull(),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [primaryKey({ columns: [table.fileId, table.model] })],
);

export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  isSmart: integer('is_smart').notNull().default(0),
  filter: text('filter'),
});

export const fileCollections = sqliteTable(
  'file_collections',
  {
    fileId: text('file_id').notNull().references(() => files.id),
    collectionId: text('collection_id').notNull().references(() => collections.id),
  },
  (table) => [
    primaryKey({ columns: [table.fileId, table.collectionId] }),
    index('idx_file_collections_collection_id').on(table.collectionId),
    index('idx_file_collections_file_id').on(table.fileId),
  ],
);

/** Cached level measurement for one Audio file (Dossier). */
export const fileAnalysis = sqliteTable('file_analysis', {
  fileId: text('file_id')
    .primaryKey()
    .references(() => files.id, { onDelete: 'cascade' }),
  sourceSize: integer('source_size').notNull(),
  sourceMtimeMs: integer('source_mtime_ms').notNull(),
  analyzerVersion: integer('analyzer_version').notNull(),
  samplePeakDb: real('sample_peak_db'),
  truePeakDb: real('true_peak_db'),
  integratedLufs: real('integrated_lufs'),
  durationSeconds: real('duration_seconds').notNull(),
  analyzedAt: text('analyzed_at').notNull(),
});

/** Named in/out regions saved per Audio file (Dossier). */
export const fileRegions = sqliteTable(
  'file_regions',
  {
    id: text('id').primaryKey(),
    fileId: text('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    startSeconds: real('start_seconds').notNull(),
    endSeconds: real('end_seconds').notNull(),
    createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index('idx_file_regions_file').on(table.fileId, table.startSeconds)],
);
