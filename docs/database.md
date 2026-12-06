# Database

> Feature status: shipped
> Contract: internal
> Owner: `src/lib/database/migrations.ts` + `src/lib/database/connection.ts`
> Applies to: docs manifest ID (`database`); development checkout when unbuilt

## What it does

A single SQLite file (better-sqlite3 + Drizzle) stores the library index,
organization data, and settings. Schema is created and evolved by hand-rolled
SQL in `src/lib/database/migrations.ts`; there is no drizzle-kit workflow
(the config would point at a nonexistent `./foleyard.db`, so it stays
unwired by design). `CURRENT_SCHEMA_VERSION = 5` with a `schema_migrations`
ledger records what was applied.

Two release guards run before any migration statement: a file-backed
database is copied first, and a database whose ledger records a newer schema
than this build implements is refused rather than "upgraded".

There is no remote database, no public data SDK, and no external provider.

## Responsibilities and boundaries

- `src/lib/schema.ts` declares Drizzle tables; `migrations.ts` owns the
  actual DDL (`initializeDatabaseSchema`), idempotent column backfills
  (`ensureColumn`), index creation, and library-root backfill.
- `src/lib/database/connection.ts` owns pragmas and lazy connection setup.
- `src/lib/database-path.ts` owns path resolution and legacy import.
- Repositories under `src/lib/database/*` own queries; routes and extension
  services consume them. Extensions never touch SQLite directly.

## Runtime behavior

Tables in `src/lib/schema.ts` (mirrored by DDL in `migrations.ts`):

| Table | Purpose |
| --- | --- |
| `settings` | key/value store (library roots, onboarding, extractor version, extension flags/values) |
| `files` | indexed audio files + scan metadata, favorites, `removed_at`; `metadata_outcome_*` records the size, mtime and extractor version of an extraction that failed or found no duration |
| `tags` / `file_tags` | tags and file membership; each attachment carries `origin` (`manual`/`deterministic`/`semantic_ai`, default `manual`), nullable `confidence`, and `created_at` |
| `tag_aliases` | retired tag names resolving to their surviving tag |
| `file_embeddings` | per-file model vectors (`file_id`, `model`, `dim`, `vec` blob) for similarity search |
| `collections` / `file_collections` | regular + smart Collections and membership |
| `file_analysis` | cached per-file peak/true-peak/LUFS measurement with its source identity |
| `file_regions` | named in/out regions saved per Audio file |
| `files_fts` | FTS5 trigram index over `files.filename` (#251), external content kept in sync by triggers; the update trigger skips an unchanged filename |

Connections set `busy_timeout = 5000`, `journal_mode = WAL`,
`foreign_keys = ON`, `synchronous = NORMAL`, `temp_store = MEMORY`, a
16 MiB page cache (`cache_size = -16384`) and a 256 MiB mmap window.
Durability tradeoff: with WAL, `synchronous = NORMAL` commits without an
fsync; a power loss can lose the most recent transactions but cannot
corrupt the database, and an application crash loses nothing. The pragmas
and the bounded statement cache live in `src/lib/database/connection.ts`
and `src/lib/database/prepared-statements.ts` (#254).

`db`/`sqlite` are lazy proxies: the first use resolves the path, ensures
desktop initialization, and runs `initializeDatabaseSchema`. Both proxies
share one connection whose `prepare` memoizes statements by SQL text, so
Drizzle queries and raw repository statements recompile only for SQL they
have not run before. Migration applies `CREATE TABLE IF NOT EXISTS`
plus `ensureColumn` backfills (`mtime_ms`, `metadata_outcome_size`,
`metadata_outcome_mtime_ms`, `metadata_outcome_version`, `removed_at`,
`last_scanned_at`, `directory`, `library_root`, `codec`, `is_smart`, `filter`,
`color`), creates indexes, backfills `library_root` ownership from configured
roots, then records `CURRENT_SCHEMA_VERSION` in `schema_migrations`. Version 3
adds `file_analysis` and `file_regions`; version 4 adds the metadata outcome
columns, drops the now-unused `idx_files_last_scanned_at`, and recreates
`files_fts_au` with a filename-change guard. Collection sidebar counts are
served by the covering indexes `idx_file_collections_collection_file`
(`collection_id, file_id`) and `idx_files_id_removed` (`id, removed_at`).
Version 5 drops the `file_tags` origin indexes: the list origin filter is an `EXISTS` probe that reaches one
file's attachments through the primary key `(file_id, tag_id)`, and the
origin aggregates group over the whole attachment table, so no origin index
reached any of those plans. The composite
`idx_file_tags_origin_file (origin, file_id)` tried in an unreleased draft of
this migration is dropped as well, so a development database converges on the
same shape. `file_tags` keeps the primary key and `idx_file_tags_tag_id`;
dropping the origin index removes work from every attachment write rather
than adding it. The upgrade refreshes `file_tags` statistics once when it
drops an origin index: the dropped index takes its `sqlite_stat1` row with
it, and a stale row count makes the coverage member queries scan `file_tags`
instead of driving from `files`.

Scan write policy: a new or changed file is written once, after extraction,
so a row never exists with blanked metadata; unchanged rows are not rewritten
at all. After a scan, `ANALYZE` runs only for a first scan or when more than
10% of the index changed, a smaller change set uses `PRAGMA optimize`, and a
scan that wrote nothing refreshes no statistics. Browse queries keep the plans
the indexes above were built for (filename and duration order,
library-root/directory lookups, FTS filename search, and the tag-origin
`EXISTS` probe on the `file_tags` primary key).

Baseline behavior: pre-ledger databases are upgraded in place and baselined
to `CURRENT_SCHEMA_VERSION` without data loss; version recording is wrapped
in a transaction and treated as diagnostic (schema application failure is
what would throw, not ledger writes).

Upgrade safety (`src/lib/database/backup.ts`): when a migration is pending
for a file-backed database, `initializeDatabaseSchema` copies it first with
`VACUUM INTO` to `<database>.bak-<UTC timestamp>-<from version>` next to the
database. `VACUUM INTO` reads through the WAL, so committed frames still in
`-wal` are in the copy; a plain file copy would miss them. The newest
`RETAINED_MIGRATION_BACKUPS` (3) copies are kept per database file; older
ones are pruned. In-memory databases, a brand-new file with no tables, and a
database already at `CURRENT_SCHEMA_VERSION` are not copied. Desktop copies
the file into `%APPDATA%/Foleyard` before the server opens it, so the backup
lands there beside the user's database.

Downgrade safety: `assertDatabaseSchemaSupported` reads the ledger before
any DDL. If the highest recorded version is greater than
`CURRENT_SCHEMA_VERSION`, it throws `DatabaseSchemaTooNewError` and nothing
is written, so an older build cannot baseline the ledger down or add
half-understood tables to a database a newer build wrote.

v2 rows reuse this table with no new migration: `extension:*:setting:*`
(authored settings), `v2state:<id>:key:<key>` (one row per extension
state key), `v2state:<id>` (versioned workflow envelopes; a legacy
whole-extension state blob is migrated into per-key rows on first read),
`v2:approvals` (explicit permission approvals), `v2:jobs:snapshot`
(newest-50 job history). The runtime snapshot reads the flags and
approvals rows through a short-lived read-only handle only when the
file exists; it never migrates (see `docs/runtime.md`).

Database paths (`src/lib/database-path.ts`):

| Mode | Path |
| --- | --- |
| Explicit override (`FOLEYARD_DATABASE_PATH`) | the given path (absolute; no legacy import) |
| Web/dev | `<cwd>/foleyard.sqlite` |
| Desktop (`FOLEYARD_DESKTOP=1`) | `%APPDATA%/Foleyard/foleyard.sqlite` |
| Legacy import (once, copy) | `soundslop.sqlite`, `%APPDATA%/SoundSlop/*` |

## Contracts

- Internal: `CURRENT_SCHEMA_VERSION = 5`; `schema_migrations(version,
  applied_at)` ledger; `DatabaseVersionInfo { state, migration,
  appliedVersion? }`.
- `getDatabaseVersionInfo(sqlite?)` is a read-only probe: with no handle it
  reports `not-initialized`; with a handle it reports `ready` +
  `unversioned` (no ledger) or `versioned` + `appliedVersion`. It never
  initializes or migrates.
- `assertDatabaseSchemaSupported(sqlite)` returns the applied version (or
  `null`) and throws `DatabaseSchemaTooNewError` when the ledger is ahead of
  this build. `DatabaseSchemaTooNewError` carries `appliedVersion` and
  `supportedVersion`.
- `backupBeforeMigration(sqlite, fromVersion, toVersion, options?)` returns
  the `MigrationBackup` it wrote (`path`, `fromVersion`, `toVersion`) or
  `null` when there is nothing to copy. A failed copy throws
  `DatabaseBackupError` and the migration does not run.
  `RETAINED_MIGRATION_BACKUPS = 3`.
- SQLite's `PRAGMA user_version` is not used as an app version and is never
  read or written by this module. Do not relabel that internal cookie as a
  migration version.

## Failure behavior and limitations

- Probe failures (unreadable ledger, bad handle) report `unavailable` rather
  than throwing, so identity endpoints stay up when the DB is down.
- A database from a newer build is refused with `DatabaseSchemaTooNewError`
  before any write; the message says which version this build supports and
  that the database was left untouched. Recovering means installing the
  newer build, or restoring a pre-upgrade copy.
- A pending migration with no writable backup location is refused: the copy
  is written before the migration, and a copy failure aborts the migration
  rather than proceeding unprotected.
- `ensureDesktopDatabaseInitialized` copies a legacy/project database only
  when the target does not exist; it never merges or overwrites.
- WAL files (`foleyard.sqlite-wal`/`-shm`) are normal operation artifacts,
  not corruption. Foreign-key enforcement is on: deleting referenced rows
  without clearing join rows fails instead of orphaning.
- No concurrent-writer or multi-process story beyond SQLite + WAL defaults;
  long scans hold the single in-process connection.

## Source map (real file paths)

- `src/lib/schema.ts` — Drizzle table declarations
- `src/lib/database/connection.ts` — pragmas, lazy `db`/`sqlite` proxies
- `src/lib/database/prepared-statements.ts` — bounded statement cache
- `src/lib/database/filename-search.ts` — FTS5-vs-LIKE filename predicate
- `src/lib/database/analysis-repository.ts` — cached measurements
- `src/lib/database/region-repository.ts` — saved regions
- `src/lib/database/migrations.ts` — DDL, `CURRENT_SCHEMA_VERSION`,
  `getDatabaseVersionInfo`, `assertDatabaseSchemaSupported`,
  `initializeDatabaseSchema`
- `src/lib/database/backup.ts` — pre-migration copy, naming, retention
- `src/lib/database-path.ts` — web/desktop/legacy path resolution
- `electron/main/database.cjs` — packaged desktop DB ensure/reset
- `src/lib/runtime-info.ts` — surfaces the version probe in snapshots

## Examples

Probe without side effects:

```ts
import { getDatabaseVersionInfo } from "@/lib/database/migrations";
getDatabaseVersionInfo(); // { state: "not-initialized", migration: "unversioned" }
getDatabaseVersionInfo(sqlite); // { state: "ready", migration: "versioned", appliedVersion: 1 }
```

Check the ledger directly:

```sql
SELECT version, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 1;
```

Find the copies taken before an upgrade (newest last):

```powershell
Get-ChildItem "$env:APPDATA\Foleyard" -Filter "foleyard.sqlite.bak-*" | Sort-Object Name
```

## Related documentation

- `docs/settings.md` — what lives in the `settings` table
- `docs/dossier.md` — measurement cache and saved regions
- `docs/runtime.md` — how the probe surfaces in `GET /api/runtime`
- `docs/architecture/application.md` — server adapters over repositories
- `docs/architecture/desktop.md` — packaged desktop database handling
