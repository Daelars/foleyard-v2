// Binding/page-work microbenchmark: 100k generated 15-column rows, 500/batch,
// prepared once, no indexes or FTS. Run as `memory` or `file`.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import BetterDatabase from "better-sqlite3";

const N = 100_000, BATCH = 500, BASE = 1_700_000_000_000;
const rates = [44100, 48000, 96000], depths = [16, 24, 32], codecs = ["pcm_s16le", "pcm_s24le", "pcm_s32le"];
function rowFor(i) {
  const directory = `root/${i % 2000}`, filename = `sfx_${i}.wav`;
  return [
    `${directory}/${filename}`, filename, directory, "root", 1000 + (i * 13) % 90000,
    BASE + (i % 86400) * 1000, ((i * 37) % 600) / 10, rates[i % 3], (i % 2) + 1,
    depths[i % 3], codecs[i % 3], i % 7 === 0 ? 1 : 0, null, BASE, BASE,
  ];
}
const simpleTable = `CREATE TABLE t (
 path TEXT, filename TEXT, directory TEXT, library_root TEXT, size INTEGER, mtime_ms INTEGER,
 duration REAL, sample_rate INTEGER, channels INTEGER, bit_depth INTEGER, codec TEXT, favorite INTEGER,
 removed_at INTEGER, last_scanned_at INTEGER, updated_at INTEGER)`;
const indexedTable = `CREATE TABLE t (
 id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, filename TEXT NOT NULL, directory TEXT NOT NULL,
 library_root TEXT NOT NULL, size INTEGER NOT NULL, mtime_ms INTEGER NOT NULL, duration REAL,
 sample_rate INTEGER, channels INTEGER, bit_depth INTEGER, codec TEXT, favorite INTEGER NOT NULL DEFAULT 0,
 removed_at INTEGER, last_scanned_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX idx_files_active_filename_id ON t(filename,id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_duration ON t(duration,filename,id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_root_directory ON t(library_root,directory) WHERE removed_at IS NULL;`;
const insertSql = `INSERT INTO t (path,filename,directory,library_root,size,mtime_ms,duration,sample_rate,channels,bit_depth,codec,favorite,removed_at,last_scanned_at,updated_at) VALUES (${Array(15).fill("?").join(",")})`;
const digestSql = `SELECT path, filename, directory, library_root, size, mtime_ms, duration, sample_rate,
 channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at FROM t ORDER BY rowid`;
const median = (x) => [...x].sort((a,b)=>a-b)[Math.floor(x.length/2)];
const p95 = (x) => [...x].sort((a,b)=>a-b)[Math.ceil(x.length*0.95)-1];
const mode = process.argv[2] ?? "memory";
if (!new Set(["memory", "indexed", "file", "indexed_file"]).has(mode)) throw new Error("mode must be memory, indexed, file or indexed_file");
const driver = process.argv[3] === "better-sqlite3" ? "better-sqlite3" : "node:sqlite";
const out = path.resolve(driver === "better-sqlite3"
  ? process.argv[4] ?? `benchmarks/cross-lang/results/c-addendum/micro-better-sqlite3-${mode}.json`
  : process.argv[3] ?? `benchmarks/cross-lang/results/c/micro-node-${mode}.json`);
const file = path.resolve(path.join(path.dirname(out), `micro-${driver === "better-sqlite3" ? "better-sqlite3" : "node-sqlite"}-${mode}.sqlite`));
function run() {
  let genChecksum = 0;
  let cpu0 = process.cpuUsage(), t0 = performance.now();
  for (let i=0; i<N; i++) { const row=rowFor(i); genChecksum += row[0].length + row[1].length + row[2].length + row[4] + row[6]; }
  const generatorMs = performance.now()-t0, generatorCpu = process.cpuUsage(cpu0), generatorCpuMs = (generatorCpu.user+generatorCpu.system)/1000;
  const fileMode = mode === "file" || mode === "indexed_file";
  if (fileMode) for (const s of ["", "-wal", "-shm", "-journal"]) fs.rmSync(file+s,{force:true});
  const db = driver === "better-sqlite3"
    ? new BetterDatabase(fileMode ? file : ":memory:")
    : new DatabaseSync(fileMode ? file : ":memory:");
  try {
    db.exec("PRAGMA auto_vacuum=NONE");
    db.exec(`PRAGMA journal_mode=${fileMode ? "DELETE" : "MEMORY"}`);
    db.exec("PRAGMA synchronous=FULL; PRAGMA cache_size=-2000; PRAGMA page_size=4096; PRAGMA temp_store=0; PRAGMA mmap_size=0; PRAGMA locking_mode=NORMAL; PRAGMA foreign_keys=ON");
    db.exec(mode === "indexed" || mode === "indexed_file" ? indexedTable : simpleTable);
    const stmt=db.prepare(insertSql);
    cpu0=process.cpuUsage(); t0=performance.now();
    for (let base=0; base<N; base+=BATCH) {
      db.exec("BEGIN");
      for(let i=base;i<base+BATCH;i++) stmt.run(...rowFor(i));
      db.exec("COMMIT");
    }
    const insertMs=performance.now()-t0, insertCpu=process.cpuUsage(cpu0), insertCpuMs=(insertCpu.user+insertCpu.system)/1000;
    t0=performance.now();
    const hash=createHash("sha256");
    const rows=db.prepare(digestSql).all();
    for(const row of rows) { hash.update(JSON.stringify(Object.values(row))); hash.update("\n"); }
    const digestMs=performance.now()-t0, outputHash=`sha256:${hash.digest("hex")}`;
    const count=db.prepare("SELECT count(*) AS n FROM t").get().n;
    const sqlite=db.prepare("SELECT sqlite_version() AS v").get().v;
    const autoVacuum=db.prepare("PRAGMA auto_vacuum").get().auto_vacuum;
    const compileOptions=db.prepare("PRAGMA compile_options").all().map(row=>row.compile_options);
    const pragmaValue=(name)=>Object.values(db.prepare(`PRAGMA ${name}`).get())[0];
    const pragmas={journal_mode:pragmaValue("journal_mode"),synchronous:pragmaValue("synchronous"),cache_size:pragmaValue("cache_size"),page_size:pragmaValue("page_size"),temp_store:pragmaValue("temp_store"),mmap_size:pragmaValue("mmap_size"),locking_mode:pragmaValue("locking_mode"),foreign_keys:pragmaValue("foreign_keys"),auto_vacuum:autoVacuum};
    if (autoVacuum !== 0) throw new Error(`expected auto_vacuum=NONE (0), got ${autoVacuum}`);
    if (pragmas.journal_mode !== (fileMode ? "delete" : "memory") || pragmas.synchronous !== 2 || pragmas.cache_size !== -2000 || pragmas.page_size !== 4096 || pragmas.temp_store !== 0 || pragmas.mmap_size !== 0 || pragmas.locking_mode !== "normal" || pragmas.foreign_keys !== 1) throw new Error(`pragma mismatch: ${JSON.stringify(pragmas)}`);
    return { generatorMs, generatorCpuMs, generatorChecksum:genChecksum, insertMs, insertCpuMs, digestMs, outputHash, count, sqlite, autoVacuum, compileOptions, pragmas };
  } finally {
    db.close();
    if (fileMode) for (const s of ["", "-wal", "-shm", "-journal"]) fs.rmSync(file+s,{force:true});
  }
}
const warmup=1,runs=5;
for(let i=0;i<warmup;i++) run();
const samples=Array.from({length:runs},run);
if(new Set(samples.map(s=>s.outputHash)).size!==1) throw new Error("microbenchmark outputHash mismatch");
const compileOptions=samples[0].compileOptions;
const report={language:"node",binding:driver,runtime:process.version,sqlite:samples[0].sqlite,compileOptions,mode,warmup,runs:samples,
 medianMs:median(samples.map(s=>s.insertMs)),p95Ms:p95(samples.map(s=>s.insertMs)),
 generatorMedianMs:median(samples.map(s=>s.generatorMs)),generatorCpuMedianMs:median(samples.map(s=>s.generatorCpuMs)),
 insertCpuMedianMs:median(samples.map(s=>s.insertCpuMs)),insertNonCpuWallMedianMs:median(samples.map(s=>Math.max(0,s.insertMs-s.insertCpuMs))),digestMedianMs:median(samples.map(s=>s.digestMs)),
 outputHash:samples[0].outputHash,count:samples[0].count,pragmas:samples[0].pragmas};
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+"\n");
console.log(`${mode} insert median=${report.medianMs.toFixed(3)}ms generator=${report.generatorMedianMs.toFixed(3)}ms CPU=${report.insertCpuMedianMs.toFixed(3)}ms hash=${report.outputHash}`);
