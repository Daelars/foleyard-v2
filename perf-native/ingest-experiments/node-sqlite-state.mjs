import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const file = path.join(os.tmpdir(), `foleyard-node-sqlite-state-${process.pid}.db`);
try { fs.rmSync(file, { force: true }); } catch {}
const db = new DatabaseSync(file);
const pragmas = {};
for (const name of ["synchronous", "journal_mode", "cache_size", "page_size", "temp_store", "mmap_size", "locking_mode", "foreign_keys"]) {
  pragmas[name] = db.prepare(`PRAGMA ${name}`).get();
}
const compileOptions = db.prepare("PRAGMA compile_options").all().map((row) => row.compile_options);
console.log(JSON.stringify({
  runtime: process.version,
  sqliteVersion: process.versions.sqlite,
  sqliteVersionSql: db.prepare("SELECT sqlite_version() AS version").get().version,
  pragmas,
  compileOptions,
}, null, 2));
db.close();
fs.rmSync(file, { force: true });
