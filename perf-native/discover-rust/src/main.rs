use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{env, fs, io, path::{Path, PathBuf}, time::{Instant, UNIX_EPOCH}};

#[derive(Clone, Serialize)]
struct Row { rel: String, size: u64, mtime: i128 }

fn audio(name: &str) -> bool {
    let ext = Path::new(name).extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
    matches!(ext.as_str(), "mp3" | "wav" | "ogg" | "flac" | "aiff" | "m4a" | "aac")
}

fn walk(root: &Path) -> io::Result<Vec<Row>> {
    let mut pending = vec![root.to_path_buf()];
    let mut rows = Vec::new();
    while let Some(dir) = pending.pop() {
        // Production reports unreadable directories through onError and keeps
        // scanning; only a failed root is fatal here.
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(error) if dir.as_path() == root => return Err(error),
            Err(_) => continue,
        };
        for entry in entries {
            let entry = match entry { Ok(entry) => entry, Err(_) => continue };
            let ft = match entry.file_type() { Ok(ft) => ft, Err(_) => continue };
            if ft.is_dir() { pending.push(entry.path()); continue; }
            if !ft.is_file() || !audio(&entry.file_name().to_string_lossy()) { continue; }
            // Dirent::is_file is false for symlinks/junctions, matching Node's
            // readdir({withFileTypes:true}) Dirent.isFile in production.
            let meta = match entry.metadata() { Ok(meta) => meta, Err(_) => continue };
            let rel = entry.path().strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            rows.push(Row { rel, size: meta.len(), mtime: mtime_ms(&meta) });
        }
    }
    // Node compares UTF-16 code units, not UTF-8 bytes.
    rows.sort_by(|a, b| a.rel.encode_utf16().cmp(b.rel.encode_utf16()));
    Ok(rows)
}

/// Node's `stat.mtimeMs` is a signed float and `Math.trunc` keeps pre-1970
/// timestamps negative (on POSIX). Match that signed conversion for both
/// directions. Note: Node/libuv on Windows wraps pre-1970 seconds through an
/// unsigned 32-bit value (a 1960 file reports ~2096), so Windows Node diverges
/// from this signed result for pre-1970 files; see A.md.
fn mtime_ms(meta: &fs::Metadata) -> i128 {
    let modified = match meta.modified() { Ok(modified) => modified, Err(_) => return 0 };
    let (ticks, negative) = match modified.duration_since(UNIX_EPOCH) {
        Ok(duration) => (duration.as_nanos() / 100, false),
        Err(error) => (error.duration().as_nanos() / 100, true),
    };
    // Converting to f64 milliseconds can round a sub-ms FILETIME up; trunc
    // matches Math.trunc, including toward zero for negative values.
    let value = ((ticks as f64) / 10_000.0).trunc();
    if negative { -(value as i128) } else { value as i128 }
}

fn output_hash(rows: &[Row]) -> String {
    let mut h = Sha256::new();
    for (i, row) in rows.iter().enumerate() {
        if i != 0 { h.update(b"\n"); }
        h.update(format!("{}\t{}\t{}", row.rel, row.size, row.mtime).as_bytes());
    }
    format!("{:x}", h.finalize())
}

fn run(root: &Path) -> io::Result<(Vec<Row>, f64)> {
    let start = Instant::now();
    let rows = walk(root)?;
    Ok((rows, start.elapsed().as_secs_f64() * 1000.0))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    if args.len() != 3 { return Err("usage: discover-rust --stream|--bench <root>".into()); }
    let mode = &args[1];
    let root = PathBuf::from(&args[2]);
    if mode == "--stream" {
        for row in walk(&root)? { println!("{}\t{}\t{}", row.rel, row.size, row.mtime); }
    } else if mode == "--bench" {
        let _ = run(&root)?;
        let mut samples = Vec::new();
        let mut last = Vec::new();
        for _ in 0..5 { let (rows, ms) = run(&root)?; last = rows; samples.push(ms); }
        let mut ordered = samples.clone();
        ordered.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let median = ordered[2];
        let p95 = ordered[4];
        println!("{}", serde_json::json!({"language":"rust","implementation":"discover-rust 0.1.0","warmup":1,"runs":samples,"medianMs":median,"p95Ms":p95,"outputHash":output_hash(&last),"files":last.len(),"audioFiles":last.len(),"audioBytes":last.iter().map(|r| r.size).sum::<u64>()}));
    } else { return Err("mode must be --stream or --bench".into()); }
    Ok(())
}
