// Diagnostic copy of the contract's six browse queries with tunable connection
// cache/mmap pragmas. Each outer run performs 100 executions per query.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const queries = [
  ["q1", "SELECT id FROM files WHERE removed_at IS NULL ORDER BY filename, id LIMIT 100 OFFSET 0", []],
  ["q2", "SELECT id FROM files WHERE removed_at IS NULL ORDER BY filename, id LIMIT 100 OFFSET 50000", []],
  ["q3", "SELECT id FROM files WHERE removed_at IS NULL ORDER BY duration, filename, id LIMIT 100", []],
  ["q4", "SELECT id FROM files WHERE removed_at IS NULL AND directory = ? ORDER BY filename, id LIMIT 100", ["root/17"]],
  ["q5", "SELECT id FROM files WHERE removed_at IS NULL AND id IN (SELECT rowid FROM files_fts WHERE files_fts MATCH ?) LIMIT 100", ["sfx_1"]],
  ["q6", "SELECT id FROM files INDEXED BY idx_files_active_filename_id WHERE removed_at IS NULL AND favorite = 1 AND duration BETWEEN 1 AND 60 AND directory LIKE ? ORDER BY filename, id LIMIT 100", ["root/1%"]],
];
const pct=(xs,p)=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1];
const median=(xs)=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const sha=(s)=>`sha256:${createHash("sha256").update(s).digest("hex")}`;
const dbFile=path.resolve(process.argv[2]??"benchmarks/cross-lang/fixtures/db/library.sqlite");
const out=path.resolve(process.argv[3]??"benchmarks/cross-lang/results/c/browse/node.json");
const cache=process.env.PERF_CACHE_SIZE;
const mmap=process.env.PERF_MMAP_SIZE;
function run(){
  const db=new DatabaseSync(dbFile,{readOnly:true});
  if(cache!==undefined) db.exec(`PRAGMA cache_size=${cache}`);
  if(mmap!==undefined) db.exec(`PRAGMA mmap_size=${mmap}`);
  const pragmaState={cache_size:db.prepare("PRAGMA cache_size").get().cache_size,mmap_size:db.prepare("PRAGMA mmap_size").get().mmap_size};
  const lists=[], timings={}, plans={};
  for(const [name,sql,args] of queries){
    const stmt=db.prepare(sql), samples=[]; let ids=[];
    for(let i=0;i<100;i++){
      const t=performance.now(); const rows=stmt.all(...args); samples.push(performance.now()-t);
      if(i===0) ids=rows.map(x=>x.id);
    }
    lists.push(ids); timings[name]={p50:pct(samples,.5),p95:pct(samples,.95)};
    const explain=db.prepare(`EXPLAIN QUERY PLAN ${sql}`);
    plans[name]=explain.all(...args).map(x=>x.detail);
  }
  db.close();
  const hashInput=lists.map(xs=>xs.join(",")).join("\n");
  return {timings,plans,pragmaState,outputHash:sha(hashInput),counts:lists.map(xs=>xs.length)};
}
const warmup=1,runs=5; for(let i=0;i<warmup;i++)run();
const samples=Array.from({length:runs},run);
if(new Set(samples.map(s=>s.outputHash)).size!==1) throw new Error("browse outputHash changed between runs");
const phaseMedianMs={};
for(const [name] of queries){phaseMedianMs[name]={p50:median(samples.map(s=>s.timings[name].p50)),p95:median(samples.map(s=>s.timings[name].p95))};}
const report={language:"node",runtime:process.version,sqlite:process.versions.sqlite,warmup,runs:samples,
 medianMs:median(samples.map(s=>Object.values(s.timings).reduce((n,t)=>n+t.p50*100,0))),
 p95Ms:pct(samples.map(s=>Object.values(s.timings).reduce((n,t)=>n+t.p50*100,0)),.95),
 phaseMedianMs,outputHash:samples[0].outputHash,pragmas:samples[0].pragmaState,plans:samples[0].plans};
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+"\n");
console.log(`browse median=${report.medianMs.toFixed(3)}ms hash=${report.outputHash} q=${JSON.stringify(phaseMedianMs)} pragmas=${JSON.stringify(report.pragmas)}`);
