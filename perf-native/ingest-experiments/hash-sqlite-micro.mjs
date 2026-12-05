import fs from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const [resultPath, databasePath] = process.argv.slice(2);
if (!resultPath || !databasePath) throw new Error("usage: node hash-sqlite-micro.mjs <result.json> <database.sqlite>");
const report = JSON.parse(fs.readFileSync(resultPath, "utf8"));
const db = new DatabaseSync(databasePath);
const hash = createHash("sha256");
for (const row of db.prepare(`SELECT path, filename, directory, library_root, size, mtime_ms, duration, sample_rate,
 channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at FROM t ORDER BY rowid`).all()) {
  hash.update(JSON.stringify(Object.values(row)));
  hash.update("\n");
}
report.outputHash = `sha256:${hash.digest("hex")}`;
report.count = db.prepare("SELECT count(*) AS n FROM t").get().n;
report.pragmas = {
  journal_mode: db.prepare("PRAGMA journal_mode").get().journal_mode,
  synchronous: db.prepare("PRAGMA synchronous").get().synchronous,
  cache_size: db.prepare("PRAGMA cache_size").get().cache_size,
  page_size: db.prepare("PRAGMA page_size").get().page_size,
  temp_store: db.prepare("PRAGMA temp_store").get().temp_store,
  mmap_size: db.prepare("PRAGMA mmap_size").get().mmap_size,
  locking_mode: db.prepare("PRAGMA locking_mode").get().locking_mode,
  foreign_keys: db.prepare("PRAGMA foreign_keys").get().foreign_keys,
  auto_vacuum: db.prepare("PRAGMA auto_vacuum").get().auto_vacuum,
};
report.compileOptions = db.prepare("PRAGMA compile_options").all().map(row => row.compile_options);
db.close();
if (report.count !== 100_000) throw new Error(`expected 100000 rows, got ${report.count}`);
if (report.outputHash !== "sha256:65d2baf9eec1cdff049eeb7ee23402cef72cbc85d3c6da5b773da4a5cd09e6e6") {
  throw new Error(`microbenchmark outputHash mismatch: ${report.outputHash}`);
}
if (report.pragmas.journal_mode !== "delete" || report.pragmas.synchronous !== 2 || report.pragmas.cache_size !== -2000 ||
    report.pragmas.page_size !== 4096 || report.pragmas.temp_store !== 0 || report.pragmas.mmap_size !== 0 ||
    report.pragmas.locking_mode !== "normal" || report.pragmas.foreign_keys !== 1 || report.pragmas.auto_vacuum !== 0) {
  throw new Error(`pragma mismatch: ${JSON.stringify(report.pragmas)}`);
}
fs.writeFileSync(resultPath, JSON.stringify(report, null, 2) + "\n");
console.log(`C outputHash=${report.outputHash} count=${report.count} SQLite=${report.sqlite} compiler=${report.compiler}`);
