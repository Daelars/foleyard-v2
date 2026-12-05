/**
 * Search-as-you-type over 100k indexed files.
 *
 * One measured iteration runs five query handlers, one per typed prefix, and
 * hashes the ordered ids each handler returns. The fixture makes every query a
 * true prefix of the `sfx_` family, so the production substring search and an
 * ordered filename range must agree row-for-row.
 *
 *   production-fts  shipped SqliteAudioFileRepository.getFiles (FTS5 trigram
 *                   for >= 3 ASCII chars, LIKE otherwise)
 *   prefix-index    raw `filename >= ? AND filename < ?` range, stopped at 500
 *   hybrid          prefix range for ASCII sfx-family prefixes, production
 *                   handler for everything else
 *
 * Usage: npx tsx benchmarks/v2/search-typeahead/run.ts [--runs 5] [--warmup 1] [--out DIR]
 */
import { SqliteAudioFileRepository } from "@/lib/database/file-repository";

import {
  compareToBaseline,
  hashJson,
  median,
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
import { ensureSearchFixture, type SearchFixture } from "./fixture";

const BENCHMARK = "search-typeahead";
const SUBJECT = "5 type-ahead queries over 100k rows";
const LIMIT = 500;
const SFX_FAMILY_PREFIX = "sfx_";

const QUERIES = ["s", "sf", "sfx", "sfx_0", "sfx_0001"] as const;

type Arm = "production-fts" | "prefix-index" | "hybrid";
type QueryHandler = (query: string) => FileRow[];

interface FileRow {
  id: string;
}

/**
 * The same projection `getFiles` returns, with Drizzle's camelCase names made
 * explicit so the raw statement is a drop-in for the repository call.
 */
const PREFIX_SQL = `
  SELECT
    id,
    path,
    filename,
    library_root AS libraryRoot,
    directory,
    format,
    duration,
    sample_rate AS sampleRate,
    bit_depth AS bitDepth,
    channels,
    file_size AS fileSize,
    mtime_ms AS mtimeMs,
    is_favorite AS isFavorite,
    removed_at AS removedAt,
    created_at AS createdAt
  FROM files
  WHERE removed_at IS NULL
    AND filename >= ?
    AND filename < ?
  ORDER BY filename ASC, id ASC
  LIMIT ?
`;

function productionHandler(connection: ProductionConnection): QueryHandler {
  const repository = new SqliteAudioFileRepository(connection.sqlite as never);
  return (query) => repository.getFiles({ query, limit: LIMIT }) as unknown as FileRow[];
}

function prefixHandler(connection: ProductionConnection): QueryHandler {
  const statement = connection.sqlite.prepare(PREFIX_SQL);
  return (query) => statement.all(query, `${query}\uffff`, LIMIT) as FileRow[];
}

/** True for printable ASCII, the only case where BINARY prefix == LIKE prefix. */
function isAsciiQuery(query: string): boolean {
  for (let index = 0; index < query.length; index += 1) {
    if (query.charCodeAt(index) > 0x7f) return false;
  }
  return true;
}

/**
 * Hybrid gate: the query must be an ASCII prefix of the sfx family, either
 * before the separator (`s`, `sf`, `sfx`) or a name prefix (`sfx_0`, ...).
 * Anything else falls back to the production handler.
 */
function prefixSafe(query: string): boolean {
  return isAsciiQuery(query) && (SFX_FAMILY_PREFIX.startsWith(query) || query.startsWith(SFX_FAMILY_PREFIX));
}

function hybridHandler(connection: ProductionConnection): QueryHandler {
  const prefix = prefixHandler(connection);
  const production = productionHandler(connection);
  return (query) => (prefixSafe(query) ? prefix(query) : production(query));
}

function handlerFor(arm: Arm, connection: ProductionConnection): QueryHandler {
  if (arm === "production-fts") return productionHandler(connection);
  if (arm === "prefix-index") return prefixHandler(connection);
  return hybridHandler(connection);
}

/** Capture the range plan before the measured window; cheap but not timed. */
function prefixPlanNotes(connection: ProductionConnection): string[] {
  const statement = connection.sqlite.prepare(`EXPLAIN QUERY PLAN ${PREFIX_SQL}`);
  return QUERIES.map((query) => {
    const rows = statement.all(query, `${query}\uffff`, LIMIT) as Array<{ detail: string }>;
    return `plan:prefix:${query}=${rows.map((row) => row.detail).join(" | ")}`;
  });
}

function fixtureNotes(fixture: SearchFixture): string[] {
  return [
    `fixture:generated=${fixture.generated}`,
    "fixture:database only; no audio files are created",
    "fixture:94% sfx_<six-digit>_<word>.wav, 6% drum_/vocal_/tone_ names without any 's'",
    `fixture:removed=${fixture.removed} sfx rows (every 25th sfx ordinal)`,
    `queries:${QUERIES.join(",")}`,
    `limit:${LIMIT}`,
    "excluded:fixture seeding, connection open and EXPLAIN QUERY PLAN run before the measured window",
    "included:all five handler calls and the id collection inside one measured iteration",
  ];
}

function queryNotes(result: BenchResult): string[] {
  return result.notes.filter((note) => note.startsWith("phase:query:"));
}

async function runArm(
  arm: Arm,
  options: MeasureOptions,
  fixture: SearchFixture,
  runs: number,
): Promise<BenchResult> {
  const connection = openProductionDb(fixture.dbPath);
  try {
    const handler = handlerFor(arm, connection);
    const planNotes = arm === "prefix-index" ? prefixPlanNotes(connection) : [];
    const perQuery: Record<string, number[]> = {};
    for (const query of QUERIES) perQuery[query] = [];

    return await runMeasured(options, async (iteration, warmup): Promise<WorkOutput> => {
      const idsByQuery: Record<string, string[]> = {};

      for (const query of QUERIES) {
        const started = performance.now();
        const rows = handler(query);
        const elapsed = performance.now() - started;
        if (!warmup) perQuery[query]!.push(elapsed);
        if (rows.length > LIMIT) {
          throw new Error(`query ${JSON.stringify(query)} returned ${rows.length} rows, limit ${LIMIT}`);
        }
        idsByQuery[query] = rows.map((row) => row.id);
      }

      let notes: string[] = [];
      if (!warmup && iteration === runs - 1) {
        notes = [
          ...planNotes,
          ...QUERIES.map(
            (query) => `phase:query:${query}=${round(median(perQuery[query]!) ?? 0, 1)}`,
          ),
        ];
      }

      return {
        outputHash: hashJson(idsByQuery),
        checksum: `rows=${fixture.files},queries=${QUERIES.length}`,
        notes,
      };
    });
  } finally {
    connection.sqlite.close();
  }
}

async function main(): Promise<void> {
  const args = parseArgs();
  const runs = numberFlag(args, "runs", 5);
  const warmup = numberFlag(args, "warmup", 1);
  const out = stringFlag(args, "out", resultsRoot());

  if (runs < 1) throw new Error("--runs must be at least 1");
  if (warmup < 0) throw new Error("--warmup must be >= 0");

  const fixture = await ensureSearchFixture();
  console.log(
    `fixture: ${fixture.files} files, ${fixture.bytes} bytes (${fixture.generated ? "generated" : "reused"})`,
  );
  console.log(`fixture: ${fixture.dbPath}`);

  const fixtureInfo = {
    path: fixture.dbPath,
    files: fixture.files,
    bytes: fixture.bytes,
  };
  const notes = fixtureNotes(fixture);
  const baseOptions = {
    benchmark: BENCHMARK,
    fixture: fixtureInfo,
    warmup,
    runs,
    subject: SUBJECT,
  };

  console.log(`\n=== production-fts (baseline) ===`);
  const baseline = await runArm(
    "production-fts",
    {
      ...baseOptions,
      language: "production-fts",
      implementation: "SqliteAudioFileRepository.getFiles({ query, limit: 500 })",
      role: "baseline",
      notes: [
        ...notes,
        "engine:FTS5 trigram for sfx, sfx_0, sfx_0001; LIKE for s, sf",
        "order:filename ASC, id ASC",
      ],
    },
    fixture,
    runs,
  );
  console.log(summaryLine(baseline));
  for (const note of queryNotes(baseline)) console.log(`  ${note}`);

  console.log(`\n=== prefix-index (candidate) ===`);
  const prefix = compareToBaseline(
    await runArm(
      "prefix-index",
      {
        ...baseOptions,
        language: "prefix-index",
        implementation: "ordered filename prefix range, active rows only, limit 500",
        role: "candidate",
        baseline: "production-fts",
        notes: [
          ...notes,
          "read:SELECT id,path,filename,library_root,directory,format,duration,sample_rate,bit_depth,channels,file_size,mtime_ms,is_favorite,removed_at,created_at",
          "predicate:removed_at IS NULL AND filename >= ? AND filename < ? (upper bound = query + U+FFFF)",
          "order:filename ASC, id ASC",
        ],
      },
      fixture,
      runs,
    ),
    baseline,
  );
  console.log(summaryLine(prefix));
  for (const note of queryNotes(prefix)) console.log(`  ${note}`);
  for (const note of prefix.notes.filter((value) => value.startsWith("plan:"))) {
    console.log(`  ${note}`);
  }

  const gated = QUERIES.filter(prefixSafe);
  const fallback = QUERIES.filter((query) => !prefixSafe(query));

  console.log(`\n=== hybrid (candidate) ===`);
  const hybrid = compareToBaseline(
    await runArm(
      "hybrid",
      {
        ...baseOptions,
        language: "hybrid",
        implementation: "prefix range for ASCII sfx-family prefixes, production handler otherwise",
        role: "candidate",
        baseline: "production-fts",
        notes: [
          ...notes,
          `gate:prefix=${gated.join(",") || "none"}`,
          `gate:production=${fallback.join(",") || "none"}`,
          "fallback:any non-ASCII query, or a query that is neither a prefix of sfx_ nor starts with sfx_",
        ],
      },
      fixture,
      runs,
    ),
    baseline,
  );
  console.log(summaryLine(hybrid));
  for (const note of queryNotes(hybrid)) console.log(`  ${note}`);

  const results = [baseline, prefix, hybrid];
  const files = await writeResults(out, results);
  for (const file of files) console.log(`wrote ${file}`);

  const parity = prefix.parity === "pass" && hybrid.parity === "pass";
  console.log(`\nparity: ${parity ? "pass" : "FAIL"}`);
  console.log(`checksum: ${baseline.checksum}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
