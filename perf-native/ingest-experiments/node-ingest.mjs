// Diagnostic copy of bench-node/lib/bench-ingest.mjs. Variants are opt-in and
// are never used by the contract harness.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const N = 100_000;
const BATCH = 500;
const BASE = 1_700_000_000_000;
const TOUCH = 1_790_000_000_000;
const sampleRates = [44_100, 48_000, 96_000];
const bitDepths = [16, 24, 32];
const codecs = ["pcm_s16le", "pcm_s24le", "pcm_s32le"];
const schema = `CREATE TABLE files (
  id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, filename TEXT NOT NULL,
  directory TEXT NOT NULL, library_root TEXT NOT NULL, size INTEGER NOT NULL,
  mtime_ms INTEGER NOT NULL, duration REAL, sample_rate INTEGER, channels INTEGER,
  bit_depth INTEGER, codec TEXT, favorite INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER, last_scanned_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX idx_files_active_filename_id ON files(filename, id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_duration ON files(duration, filename, id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_root_directory ON files(library_root, directory) WHERE removed_at IS NULL;
CREATE VIRTUAL TABLE files_fts USING fts5(filename, content='files', content_rowid='id', tokenize='trigram');`;
const insertSql = `INSERT INTO files (path, filename, directory, library_root, size, mtime_ms,
 duration, sample_rate, channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at)
 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const digestSql = `SELECT id, path, filename, directory, library_root, size, mtime_ms, duration,
 sample_rate, channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at
 FROM files ORDER BY id`;

function rowFor(i) {
  const directory = `root/${i % 2000}`;
  const filename = `sfx_${i}.wav`;
  return {
    path: `${directory}/${filename}`, filename, directory, library_root: "root",
    size: 1000 + ((i * 13) % 90_000), mtime_ms: BASE + (i % 86_400) * 1000,
    duration: ((i * 37) % 600) / 10, sample_rate: sampleRates[i % 3],
    channels: (i % 2) + 1, bit_depth: bitDepths[i % 3], codec: codecs[i % 3],
    favorite: i % 7 === 0 ? 1 : 0, removed_at: null,
    last_scanned_at: BASE, updated_at: BASE,
  };
}

function configure(db) {
  const journal = process.env.PERF_JOURNAL_MODE ?? "DELETE";
  db.exec(`PRAGMA journal_mode = ${journal}`);
  for (const [env, pragma] of [
    ["PERF_SYNC", "synchronous"], ["PERF_CACHE_SIZE", "cache_size"],
    ["PERF_TEMP_STORE", "temp_store"], ["PERF_LOCKING_MODE", "locking_mode"],
    ["PERF_MMAP_SIZE", "mmap_size"], ["PERF_FOREIGN_KEYS", "foreign_keys"],
  ]) {
    if (process.env[env] !== undefined) db.exec(`PRAGMA ${pragma} = ${process.env[env]}`);
  }
  return {
    journalMode: db.prepare("PRAGMA journal_mode").get().journal_mode,
    synchronous: db.prepare("PRAGMA synchronous").get().synchronous,
    cacheSize: db.prepare("PRAGMA cache_size").get().cache_size,
    tempStore: db.prepare("PRAGMA temp_store").get().temp_store,
    mmapSize: db.prepare("PRAGMA mmap_size").get().mmap_size,
    lockingMode: db.prepare("PRAGMA locking_mode").get().locking_mode,
    foreignKeys: db.prepare("PRAGMA foreign_keys").get().foreign_keys,
  };
}

function build(file) {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(`${file}${suffix}`, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  const pragmas = configure(db);
  const phases = {};
  let started = performance.now();
  db.exec(schema);
  phases.schema = performance.now() - started;

  let generatedRows = null;
  if (process.env.PERF_PREGENERATE === "1") {
    started = performance.now();
    generatedRows = Array.from({ length: N }, (_, i) => rowFor(i));
    phases.generate = performance.now() - started;
  }
  const rowAt = (i) => generatedRows ? generatedRows[i] : rowFor(i);
  const mode = process.env.PERF_INSERT_MODE ?? "single";
  const begin = process.env.PERF_BEGIN_MODE === "immediate" ? "BEGIN IMMEDIATE" : "BEGIN";
  const insert = mode === "multirow"
    ? db.prepare(`INSERT INTO files (path, filename, directory, library_root, size, mtime_ms, duration,
      sample_rate, channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at) VALUES ${
      Array.from({ length: BATCH }, () => `(${Array(15).fill("?").join(",")})`).join(",")}`)
    : db.prepare(insertSql);
  started = performance.now();
  for (let base = 0; base < N; base += BATCH) {
    db.exec(begin);
    if (mode === "multirow") {
      const args = [];
      for (let i = base; i < base + BATCH; i++) {
        const row = rowAt(i);
        args.push(row.path, row.filename, row.directory, row.library_root, row.size, row.mtime_ms,
          row.duration, row.sample_rate, row.channels, row.bit_depth, row.codec, row.favorite,
          row.removed_at, row.last_scanned_at, row.updated_at);
      }
      insert.run(...args);
    } else {
      for (let i = base; i < base + BATCH; i++) {
        const row = rowAt(i);
        insert.run(row.path, row.filename, row.directory, row.library_root, row.size, row.mtime_ms,
          row.duration, row.sample_rate, row.channels, row.bit_depth, row.codec, row.favorite,
          row.removed_at, row.last_scanned_at, row.updated_at);
      }
    }
    db.exec("COMMIT");
  }
  phases.insert = performance.now() - started;

  started = performance.now();
  db.exec("INSERT INTO files_fts(files_fts) VALUES('rebuild')");
  phases.fts = performance.now() - started;

  const touch = db.prepare("UPDATE files SET last_scanned_at = ? WHERE id BETWEEN ? AND ?");
  started = performance.now();
  for (let start = 0; start < 10_000; start += BATCH) {
    db.exec(begin);
    touch.run(TOUCH, start + 1, start + BATCH);
    db.exec("COMMIT");
  }
  phases.touch = performance.now() - started;

  started = performance.now();
  db.exec("ANALYZE");
  phases.analyze = performance.now() - started;

  started = performance.now();
  const stat4 = db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE name='sqlite_stat4'").get();
  if (stat4.count) db.exec("DELETE FROM sqlite_stat4");
  phases.stat4 = performance.now() - started;

  started = performance.now();
  const hash = createHash("sha256");
  const rows = db.prepare(digestSql).all();
  for (const row of rows) {
    hash.update(JSON.stringify([row.id, row.path, row.filename, row.directory, row.library_root,
      row.size, row.mtime_ms, row.duration, row.sample_rate, row.channels, row.bit_depth,
      row.codec, row.favorite, row.removed_at, row.last_scanned_at, row.updated_at]));
    hash.update("\n");
  }
  phases.digest = performance.now() - started;
  const outputHash = `sha256:${hash.digest("hex")}`;
  const dbBytes = fs.statSync(file).size + (fs.existsSync(`${file}-wal`) ? fs.statSync(`${file}-wal`).size : 0);
  db.close();
  return { phases, outputHash, checksum: `rows=${rows.length}`, sqlite: process.versions.sqlite, dbBytes, pragmas };
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1];
const file = path.resolve(process.argv[2] ?? "benchmarks/cross-lang/fixtures/db/library.sqlite");
const out = path.resolve(process.argv[3] ?? "benchmarks/cross-lang/results/c/node-experiment.json");
const warmup = Number(process.env.PERF_WARMUP ?? 1);
const runs = Number(process.env.PERF_RUNS ?? 5);
const labels = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith("PERF_") && !["PERF_RUNS", "PERF_WARMUP"].includes(key)));
for (let i = 0; i < warmup; i++) build(file);
const samples = [];
for (let i = 0; i < runs; i++) {
  const t = performance.now();
  const result = build(file);
  samples.push({ ms: performance.now() - t, phases: result.phases, ...result });
}
if (new Set(samples.map((sample) => sample.outputHash)).size !== 1) throw new Error("outputHash changed across runs");
const phaseNames = Object.keys(samples[0].phases);
const phaseMedianMs = Object.fromEntries(phaseNames.map((name) => [name, median(samples.map((s) => s.phases[name]))]));
const report = {
  language: "node", implementation: "diagnostic copy of bench-node ingest", warmup, runs: samples,
  medianMs: median(samples.map((sample) => sample.ms)), p95Ms: p95(samples.map((sample) => sample.ms)),
  phaseMedianMs, outputHash: samples[0].outputHash, checksum: samples[0].checksum,
  sqlite: samples[0].sqlite, dbBytes: samples[0].dbBytes, pragmas: samples[0].pragmas, labels,
};
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(`ingest median=${report.medianMs.toFixed(3)}ms p95=${report.p95Ms.toFixed(3)}ms hash=${report.outputHash} phases=${JSON.stringify(phaseMedianMs)}`);
