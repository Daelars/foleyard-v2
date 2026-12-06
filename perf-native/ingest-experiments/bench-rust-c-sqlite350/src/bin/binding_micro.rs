#[path = "../sys.rs"]
mod sys;
#[allow(dead_code)]
#[path = "../util.rs"]
mod util;

use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::time::Instant;

const N: i64 = 100_000;
const BATCH: i64 = 500;
const BASE: i64 = 1_700_000_000_000;
const RATES: [i64; 3] = [44_100, 48_000, 96_000];
const DEPTHS: [i64; 3] = [16, 24, 32];
const CODECS: [&str; 3] = ["pcm_s16le", "pcm_s24le", "pcm_s32le"];

struct Row {
    path: String,
    filename: String,
    directory: String,
    size: i64,
    mtime: i64,
    duration: f64,
    rate: i64,
    channels: i64,
    depth: i64,
    codec: &'static str,
    favorite: i64,
}
fn row_for(i: i64) -> Row {
    let directory = format!("root/{}", i % 2000);
    let filename = format!("sfx_{i}.wav");
    Row {
        path: format!("{directory}/{filename}"),
        filename,
        directory,
        size: 1000 + (i * 13) % 90_000,
        mtime: BASE + (i % 86_400) * 1000,
        duration: ((i * 37) % 600) as f64 / 10.0,
        rate: RATES[(i % 3) as usize],
        channels: (i % 2) + 1,
        depth: DEPTHS[(i % 3) as usize],
        codec: CODECS[(i % 3) as usize],
        favorite: if i % 7 == 0 { 1 } else { 0 },
    }
}
fn median(mut x: Vec<f64>) -> f64 {
    x.sort_by(f64::total_cmp);
    x[x.len() / 2]
}
fn p95(mut x: Vec<f64>) -> f64 {
    x.sort_by(f64::total_cmp);
    x[((x.len() as f64 * 0.95).ceil() as usize)
        .saturating_sub(1)
        .min(x.len() - 1)]
}
fn run(
    mode: &str,
    file: &PathBuf,
) -> Result<(f64, f64, i64, f64, f64, f64, String, i64), Box<dyn std::error::Error>> {
    let c0 = sys::read().cpu_ms;
    let t0 = Instant::now();
    let mut gen_sum = 0i64;
    for i in 0..N {
        let r = row_for(i);
        gen_sum += std::hint::black_box(
            (r.path.len() + r.filename.len() + r.directory.len()) as i64
                + r.size
                + (r.duration as i64),
        );
    }
    let gen_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let gen_cpu = sys::read().cpu_ms - c0;
    let file_mode = mode == "file" || mode == "indexed_file";
    let indexed_mode = mode == "indexed" || mode == "indexed_file";
    let db = if file_mode {
        let _ = std::fs::remove_file(file);
        Connection::open(file)?
    } else {
        Connection::open_in_memory()?
    };
    db.execute_batch(&format!("PRAGMA auto_vacuum=NONE; PRAGMA journal_mode={}; PRAGMA synchronous=FULL; PRAGMA cache_size=-2000; PRAGMA page_size=4096; PRAGMA temp_store=0; PRAGMA mmap_size=0; PRAGMA locking_mode=NORMAL; PRAGMA foreign_keys=ON",if file_mode{"DELETE"}else{"MEMORY"}))?;
    let journal_mode: String = db.query_row("PRAGMA journal_mode", [], |row| row.get(0))?;
    let synchronous: i64 = db.query_row("PRAGMA synchronous", [], |row| row.get(0))?;
    let cache_size: i64 = db.query_row("PRAGMA cache_size", [], |row| row.get(0))?;
    let page_size: i64 = db.query_row("PRAGMA page_size", [], |row| row.get(0))?;
    let temp_store: i64 = db.query_row("PRAGMA temp_store", [], |row| row.get(0))?;
    let mmap_size: i64 = db.query_row("PRAGMA mmap_size", [], |row| row.get(0))?;
    let locking_mode: String = db.query_row("PRAGMA locking_mode", [], |row| row.get(0))?;
    let foreign_keys: i64 = db.query_row("PRAGMA foreign_keys", [], |row| row.get(0))?;
    let auto_vacuum: i64 = db.query_row("PRAGMA auto_vacuum", [], |row| row.get(0))?;
    if journal_mode != if file_mode { "delete" } else { "memory" }
        || synchronous != 2 || cache_size != -2000 || page_size != 4096 || temp_store != 0
        || mmap_size != 0 || locking_mode != "normal" || foreign_keys != 1 || auto_vacuum != 0
    {
        return Err(format!("pragma mismatch: {journal_mode}, {synchronous}, {cache_size}, {page_size}, {temp_store}, {mmap_size}, {locking_mode}, {foreign_keys}, {auto_vacuum}").into());
    }
    if indexed_mode {
        db.execute_batch("CREATE TABLE t (id INTEGER PRIMARY KEY,path TEXT NOT NULL UNIQUE,filename TEXT NOT NULL,directory TEXT NOT NULL,library_root TEXT NOT NULL,size INTEGER NOT NULL,mtime_ms INTEGER NOT NULL,duration REAL,sample_rate INTEGER,channels INTEGER,bit_depth INTEGER,codec TEXT,favorite INTEGER NOT NULL DEFAULT 0,removed_at INTEGER,last_scanned_at INTEGER NOT NULL,updated_at INTEGER NOT NULL); CREATE INDEX idx_files_active_filename_id ON t(filename,id) WHERE removed_at IS NULL; CREATE INDEX idx_files_active_duration ON t(duration,filename,id) WHERE removed_at IS NULL; CREATE INDEX idx_files_active_root_directory ON t(library_root,directory) WHERE removed_at IS NULL")?;
    } else {
        db.execute_batch("CREATE TABLE t (path TEXT,filename TEXT,directory TEXT,library_root TEXT,size INTEGER,mtime_ms INTEGER,duration REAL,sample_rate INTEGER,channels INTEGER,bit_depth INTEGER,codec TEXT,favorite INTEGER,removed_at INTEGER,last_scanned_at INTEGER,updated_at INTEGER)")?;
    }
    let mut stmt=db.prepare("INSERT INTO t (path,filename,directory,library_root,size,mtime_ms,duration,sample_rate,channels,bit_depth,codec,favorite,removed_at,last_scanned_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")?;
    let c0 = sys::read().cpu_ms;
    let t0 = Instant::now();
    for base in (0..N).step_by(BATCH as usize) {
        db.execute_batch("BEGIN")?;
        for i in base..base + BATCH {
            let r = row_for(i);
            stmt.execute(params![
                r.path,
                r.filename,
                r.directory,
                "root",
                r.size,
                r.mtime,
                r.duration,
                r.rate,
                r.channels,
                r.depth,
                r.codec,
                r.favorite,
                Option::<i64>::None,
                BASE,
                BASE
            ])?;
        }
        db.execute_batch("COMMIT")?;
    }
    let insert_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let insert_cpu = sys::read().cpu_ms - c0;
    let t0 = Instant::now();
    let mut hash = Sha256::new();
    let mut count = 0i64;
    {
        let mut q=db.prepare("SELECT path,filename,directory,library_root,size,mtime_ms,duration,sample_rate,channels,bit_depth,codec,favorite,removed_at,last_scanned_at,updated_at FROM t ORDER BY rowid")?;
        let mut cursor = q.query([])?;
        while let Some(row) = cursor.next()? {
            let path: String = row.get(0)?;
            let filename: String = row.get(1)?;
            let directory: String = row.get(2)?;
            let root: String = row.get(3)?;
            let size: i64 = row.get(4)?;
            let mtime: i64 = row.get(5)?;
            let duration: f64 = row.get(6)?;
            let rate: i64 = row.get(7)?;
            let channels: i64 = row.get(8)?;
            let depth: i64 = row.get(9)?;
            let codec: String = row.get(10)?;
            let favorite: i64 = row.get(11)?;
            let removed: Option<i64> = row.get(12)?;
            let scanned: i64 = row.get(13)?;
            let updated: i64 = row.get(14)?;
            let line = format!(
                "[{},{},{},{},{},{},{},{},{},{},{},{},{},{},{}]\n",
                util::json_string(&path),
                util::json_string(&filename),
                util::json_string(&directory),
                util::json_string(&root),
                size,
                mtime,
                util::js_number(duration),
                rate,
                channels,
                depth,
                util::json_string(&codec),
                favorite,
                removed
                    .map(|v| v.to_string())
                    .unwrap_or_else(|| "null".into()),
                scanned,
                updated
            );
            hash.update(line.as_bytes());
            count += 1;
        }
    }
    let digest_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let output_hash = format!(
        "sha256:{}",
        hash.finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    );
    Ok((
        gen_ms,
        gen_cpu,
        gen_sum,
        insert_ms,
        insert_cpu,
        digest_ms,
        output_hash,
        count,
    ))
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let mode = args.next().unwrap_or_else(|| "memory".into());
    let out = args.next();
    let file = out
        .as_ref()
        .map(|path| PathBuf::from(path).with_extension("sqlite"))
        .unwrap_or_else(|| PathBuf::from("benchmarks/cross-lang/results/c/micro-rust.sqlite"));
    let _ = run(&mode, &file)?;
    let mut samples = Vec::new();
    for _ in 0..5 {
        let (g, gcpu, gcheck, i, icpu, digest, h, n) = run(&mode, &file)?;
        samples.push((g, gcpu, gcheck, i, icpu, digest, h, n));
    }
    let hashes = samples
        .iter()
        .map(|x| x.6.clone())
        .collect::<std::collections::HashSet<_>>();
    if hashes.len() != 1 {
        return Err("microbenchmark outputHash mismatch".into());
    }
    let median_insert = median(samples.iter().map(|x| x.3).collect());
    let median_gen = median(samples.iter().map(|x| x.0).collect());
    let median_cpu = median(samples.iter().map(|x| x.4).collect());
    let median_non_cpu = median(samples.iter().map(|x| (x.3 - x.4).max(0.0)).collect());
    let median_digest = median(samples.iter().map(|x| x.5).collect());
    let p95_insert = p95(samples.iter().map(|x| x.3).collect());
    let runs=samples.iter().map(|x|serde_json::json!({"generatorMs":x.0,"generatorCpuMs":x.1,"generatorChecksum":x.2,"insertMs":x.3,"insertCpuMs":x.4,"digestMs":x.5,"outputHash":x.6,"count":x.7})).collect::<Vec<_>>();
    let state = Connection::open_in_memory()?;
    let compile_options: Vec<String> = state.prepare("PRAGMA compile_options")?.query_map([], |row| row.get(0))?.collect::<Result<_, _>>()?;
    let report = serde_json::to_string_pretty(
        &serde_json::json!({"language":"rust","runtime":"rusqlite","sqlite":rusqlite::version(),"compileOptions":compile_options,"mode":mode,"warmup":1,"runs":runs,"medianMs":median_insert,"p95Ms":p95_insert,"generatorMedianMs":median_gen,"insertCpuMedianMs":median_cpu,"insertNonCpuWallMedianMs":median_non_cpu,"digestMedianMs":median_digest,"outputHash":samples[0].6,"count":samples[0].7,"pragmas":{"journal_mode":if mode=="file"||mode=="indexed_file"{"delete"}else{"memory"},"synchronous":2,"cache_size":-2000,"page_size":4096,"temp_store":0,"mmap_size":0,"locking_mode":"normal","foreign_keys":1,"auto_vacuum":0}}),
    )?;
    if let Some(file) = out {
        if let Some(parent) = PathBuf::from(&file).parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(file, format!("{report}\n"))?;
    }
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let mut sidecar = file.as_os_str().to_os_string();
        sidecar.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(sidecar));
    }
    println!("{report}");
    Ok(())
}
