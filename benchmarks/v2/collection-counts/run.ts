/**
 * collection-counts: the collection sidebar count query.
 *
 * Baseline arm `production-join` is the shipped
 * `SqliteCollectionRepository.getAllCollections()`:
 * one grouped LEFT JOIN over collections -> file_collections -> active files for
 * 100k files / 25 collections / 50k memberships.
 *
 * Candidates:
 *   covering-index    same production query on a copy with covering indexes
 *   maintained-counter reads 25 collection rows plus a trigger-maintained count
 *
 * Usage: npx tsx benchmarks/v2/collection-counts/run.ts [--runs 5] [--warmup 1] [--out DIR]
 *
 * Every arm runs against its own copy of the same seed database. Copying and
 * index/counter setup happen before the measured window; only one
 * `getAllCollections()` (or the counter SELECT) per iteration is timed.
 */
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { and, asc, count, eq, sql } from "drizzle-orm";

import { SqliteCollectionRepository } from "@/lib/database/collection-repository";
import * as schema from "@/lib/schema";

import { ensureDir } from "../lib/fixtures";
import {
  compareToBaseline,
  hashJson,
  numberFlag,
  parseArgs,
  round,
  runMeasured,
  stringFlag,
  summaryLine,
  writeResults,
  type BenchResult,
  type MeasureOptions,
  type WorkOutput,
} from "../lib/harness";
import { openProductionDb, resultsRoot, type ProductionConnection } from "../lib/production";
import {
  collectionId,
  copySeedDatabase,
  ensureCollectionCountsFixture,
  REMOVED_PERCENT,
  type CollectionCountsFixture,
} from "./fixture";

const BENCHMARK = "collection-counts";
const SUBJECT = "getAllCollections at 100k files / 50k memberships";

type Arm = "production-join" | "covering-index" | "maintained-counter";

interface CountRow {
  id: string;
  fileCount: number | string | bigint;
}

const COUNTER_READ_SQL = `
  SELECT
    id,
    name,
    color,
    created_at,
    is_smart,
    filter,
    file_count
  FROM collections
  ORDER BY name ASC
`;

const COUNTER_SETUP_SQL = [
  `ALTER TABLE collections ADD COLUMN file_count INTEGER NOT NULL DEFAULT 0`,
  `UPDATE collections SET file_count = (
     SELECT COUNT(*)
     FROM file_collections fc
     JOIN files f ON f.id = fc.file_id AND f.removed_at IS NULL
     WHERE fc.collection_id = collections.id
   )`,
  `CREATE TRIGGER collection_counts_fc_ai AFTER INSERT ON file_collections
   BEGIN
     UPDATE collections
     SET file_count = file_count + (
       SELECT CASE WHEN f.removed_at IS NULL THEN 1 ELSE 0 END
       FROM files f WHERE f.id = NEW.file_id
     )
     WHERE id = NEW.collection_id;
   END`,
  `CREATE TRIGGER collection_counts_fc_ad AFTER DELETE ON file_collections
   BEGIN
     UPDATE collections
     SET file_count = file_count - (
       SELECT CASE WHEN f.removed_at IS NULL THEN 1 ELSE 0 END
       FROM files f WHERE f.id = OLD.file_id
     )
     WHERE id = OLD.collection_id;
   END`,
  `CREATE TRIGGER collection_counts_files_au AFTER UPDATE OF removed_at ON files
   WHEN (OLD.removed_at IS NULL) <> (NEW.removed_at IS NULL)
   BEGIN
     UPDATE collections
     SET file_count = file_count + (CASE WHEN NEW.removed_at IS NULL THEN 1 ELSE -1 END)
     WHERE id IN (
       SELECT collection_id FROM file_collections WHERE file_id = NEW.id
     );
   END`,
] as const;

function fixtureInfo(fixture: CollectionCountsFixture) {
  return {
    path: fixture.seedDb,
    files: fixture.files,
    bytes: fixture.bytes,
  };
}

function checksum(fixture: CollectionCountsFixture): string {
  return `collections=${fixture.collections},memberships=${fixture.memberships},removedPercent=${REMOVED_PERCENT}`;
}

function fixtureNotes(fixture: CollectionCountsFixture): string[] {
  return [
    `fixture:generated=${fixture.generated}`,
    `fixture:files=${fixture.files},collections=${fixture.collections},memberships=${fixture.memberships},removed=${fixture.removed} (${REMOVED_PERCENT}%)`,
    "excluded:database copy and index/counter setup happen before the measured window",
    "excluded:working database copies live in the OS temp directory",
    "included:parity map construction + hash over 25 rows inside the measured window",
    "includeSmartCounts=false (production default); no smart collections in the fixture",
  ];
}

/** Id -> active file count, sorted by id, exactly what parity hashes. */
function countMap(rows: readonly CountRow[]): Record<string, number> {
  const sorted = [...rows].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  const map: Record<string, number> = {};
  for (const row of sorted) map[row.id] = Number(row.fileCount);
  return map;
}

function assertCollectionSet(map: Record<string, number>, fixture: CollectionCountsFixture): void {
  const ids = Object.keys(map);
  if (ids.length !== fixture.collections) {
    throw new Error(`read returned ${ids.length} collections, expected ${fixture.collections}`);
  }
  for (let index = 0; index < fixture.collections; index += 1) {
    const id = collectionId(index);
    if (map[id] === undefined) throw new Error(`collection ${id} missing from read result`);
    if (!Number.isFinite(map[id])) throw new Error(`collection ${id} has a non-numeric count`);
  }
}

/** The exact SELECT drizzle emits for the shipped getAllCollections join. */
function productionQuerySql(connection: ProductionConnection): string {
  return connection.db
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
    .leftJoin(
      schema.fileCollections,
      eq(schema.fileCollections.collectionId, schema.collections.id),
    )
    .leftJoin(
      schema.files,
      and(
        eq(schema.files.id, schema.fileCollections.fileId),
        sql`${schema.files.removedAt} IS NULL`,
      ),
    )
    .groupBy(schema.collections.id)
    .orderBy(asc(schema.collections.name))
    .toSQL().sql;
}

function explain(connection: ProductionConnection, statement: string): string[] {
  const rows = connection.sqlite
    .prepare(`EXPLAIN QUERY PLAN ${statement}`)
    .all() as Array<{ detail: string }>;
  return rows.map((row) => row.detail);
}

interface PreparedArm {
  read: () => CountRow[];
  notes: string[];
}

function prepareArm(arm: Arm, connection: ProductionConnection): PreparedArm {
  const notes: string[] = [];
  const sqlite = connection.sqlite;

  if (arm === "covering-index") {
    const started = performance.now();
    // The migrations now create these two indexes for every database, so the
    // benchmark arm only guarantees they exist instead of failing when the
    // production schema already owns them.
    sqlite.exec("CREATE INDEX IF NOT EXISTS idx_files_id_removed ON files(id, removed_at)");
    sqlite.exec(
      "CREATE INDEX IF NOT EXISTS idx_file_collections_collection_file ON file_collections(collection_id, file_id)",
    );
    const indexMs = performance.now() - started;
    const analyzeStarted = performance.now();
    sqlite.exec("ANALYZE");
    const analyzeMs = performance.now() - analyzeStarted;
    notes.push(`phase:index-setup=${round(indexMs, 1)}ms (not timed)`);
    notes.push(`phase:analyze-after-index=${round(analyzeMs, 1)}ms (not timed)`);
    notes.push(
      "index:idx_files_id_removed=files(id,removed_at); index:idx_file_collections_collection_file=file_collections(collection_id,file_id)",
    );
  }

  if (arm === "maintained-counter") {
    const started = performance.now();
    sqlite.transaction(() => {
      for (const statement of COUNTER_SETUP_SQL) sqlite.exec(statement);
    })();
    const setupMs = performance.now() - started;
    notes.push(`phase:counter-setup=${round(setupMs, 1)}ms (not timed)`);
    notes.push(
      "counter:collections.file_count maintained by file_collections INSERT/DELETE and files.removed_at UPDATE triggers",
    );
    notes.push(
      "counter:trigger maintenance cost is not included in this read benchmark; memberships are not mutated while measuring",
    );
    notes.push("counter:measured read is a single SELECT over collections (no join)");

    // Cheap untimed correctness gate: counter must equal the production join.
    const joined = sqlite
      .prepare(
        `SELECT c.id AS id, COUNT(f.id) AS n
         FROM collections c
         LEFT JOIN file_collections fc ON fc.collection_id = c.id
         LEFT JOIN files f ON f.id = fc.file_id AND f.removed_at IS NULL
         GROUP BY c.id`,
      )
      .all() as Array<{ id: string; n: number }>;
    const cached = sqlite
      .prepare(`SELECT id, file_count AS n FROM collections`)
      .all() as Array<{ id: string; n: number }>;
    const expected = new Map(joined.map((row) => [row.id, row.n]));
    if (cached.length !== joined.length) {
      throw new Error(
        `counter has ${cached.length} rows, join has ${joined.length} collections`,
      );
    }
    for (const row of cached) {
      if (expected.get(row.id) !== row.n) {
        throw new Error(
          `counter mismatch for ${row.id}: counter=${row.n} join=${expected.get(row.id)}`,
        );
      }
    }

    const statement = sqlite.prepare(COUNTER_READ_SQL);
    return {
      read: () =>
        statement.all().map((row) => {
          const record = row as { id: string; file_count: number };
          return { id: record.id, fileCount: record.file_count };
        }),
      notes,
    };
  }

  const repository = new SqliteCollectionRepository(connection.sqlite as never);
  return {
    read: () =>
      repository.getAllCollections().map((collection) => ({
        id: collection.id,
        // `Collection.fileCount` is optional in the domain type, but the shipped
        // grouped join always produces a COUNT(*); default covers the type only.
        fileCount: collection.fileCount ?? 0,
      })),
    notes,
  };
}

function planFor(arm: Arm, connection: ProductionConnection): string[] {
  if (arm === "maintained-counter") return explain(connection, COUNTER_READ_SQL);
  return explain(connection, productionQuerySql(connection));
}

async function prepareDatabaseCopy(seedDb: string, arm: Arm): Promise<string> {
  const workRoot = path.join(os.tmpdir(), "opencode", "foleyard-collection-counts");
  await ensureDir(workRoot);
  const dbPath = path.join(workRoot, `work-${arm}-${process.pid}.sqlite`);
  await copySeedDatabase(seedDb, dbPath);
  return dbPath;
}

async function runArm(
  arm: Arm,
  fixture: CollectionCountsFixture,
  baseOptions: Omit<MeasureOptions, "language" | "implementation" | "role" | "baseline">,
  implementation: string,
  role: "baseline" | "candidate",
): Promise<BenchResult> {
  const dbPath = await prepareDatabaseCopy(fixture.seedDb, arm);
  const connection = openProductionDb(dbPath);
  try {
    const prepared = prepareArm(arm, connection);
    const plan = planFor(arm, connection);
    const notes = [
      ...fixtureNotes(fixture),
      ...prepared.notes,
      ...plan.map((detail) => `phase:query-plan=${detail}`),
    ];

    return await runMeasured(
      {
        ...baseOptions,
        language: arm,
        implementation,
        role,
        baseline: role === "baseline" ? null : "production-join",
        notes,
      },
      async (): Promise<WorkOutput> => {
        const map = countMap(prepared.read());
        assertCollectionSet(map, fixture);
        return { outputHash: hashJson(map), checksum: checksum(fixture) };
      },
    );
  } finally {
    try {
      connection.sqlite.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // Best effort; the copy is deleted either way.
    }
    connection.sqlite.close();
    await rm(dbPath, { force: true });
    await rm(`${dbPath}-wal`, { force: true });
    await rm(`${dbPath}-shm`, { force: true });
  }
}

async function main(): Promise<void> {
  const args = parseArgs();
  const runs = numberFlag(args, "runs", 5);
  const warmup = numberFlag(args, "warmup", 1);
  const out = stringFlag(args, "out", resultsRoot());

  if (runs < 1) throw new Error("--runs must be at least 1");
  if (warmup < 0) throw new Error("--warmup must be >= 0");

  const fixture = await ensureCollectionCountsFixture();
  console.log(
    `fixture: ${fixture.files} files, ${fixture.collections} collections, ${fixture.memberships} memberships, ${fixture.removed} removed (${fixture.generated ? "generated" : "reused"})`,
  );
  console.log(`fixture: ${fixture.seedDb} (${(fixture.bytes / (1024 * 1024)).toFixed(1)} MiB)`);

  const baseOptions = {
    benchmark: BENCHMARK,
    fixture: fixtureInfo(fixture),
    warmup,
    runs,
    subject: SUBJECT,
  };

  console.log(`\n=== production-join (baseline) ===`);
  const production = await runArm(
    "production-join",
    fixture,
    baseOptions,
    "SqliteCollectionRepository.getAllCollections() (grouped LEFT JOIN)",
    "baseline",
  );
  console.log(summaryLine(production));

  console.log(`\n=== covering-index (candidate) ===`);
  const covering = compareToBaseline(
    await runArm(
      "covering-index",
      fixture,
      baseOptions,
      "same getAllCollections() with covering indexes on files and file_collections",
      "candidate",
    ),
    production,
  );
  console.log(summaryLine(covering));

  console.log(`\n=== maintained-counter (candidate) ===`);
  const counter = compareToBaseline(
    await runArm(
      "maintained-counter",
      fixture,
      baseOptions,
      "raw SELECT of collection rows + trigger-maintained file counts",
      "candidate",
    ),
    production,
  );
  console.log(summaryLine(counter));

  const results = [production, covering, counter];
  const files = await writeResults(out, results);
  for (const file of files) console.log(`wrote ${file}`);

  const parity = covering.parity === "pass" && counter.parity === "pass";
  console.log(`\nparity: ${parity ? "pass" : "FAIL"}`);
  console.log(`checksum: ${production.checksum}`);
  if (!parity) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
