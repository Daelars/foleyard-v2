//! `ingest`: build `fixtures/db/library.sqlite` from the pinned synthetic row
//! generator, rebuild the FTS index, touch unchanged rows and `ANALYZE`.
//!
//! The generator and phase order are copied verbatim from
//! `bench-node/lib/bench-ingest.mjs`; `outputHash` is the sha256 of the
//! `JSON.stringify` row digest the reference implementation produces:
//!
//! ```text
//! i = 0 .. 99_999
//! filename      sfx_<i>.wav
//! directory     root/<i % 2000>
//! path          <directory>/<filename>
//! library_root  root
//! size          1000 + ((i * 13) % 90000)
//! mtime_ms      1700000000000 + (i % 86400) * 1000
//! duration      ((i * 37) % 600) / 10
//! sample_rate   [44100, 48000, 96000][i % 3]
//! channels      (i % 2) + 1
//! bit_depth     [16, 24, 32][i % 3]
//! codec         ["pcm_s16le", "pcm_s24le", "pcm_s32le"][i % 3]
//! favorite      i % 7 == 0 ? 1 : 0
//! removed_at    null
//! last_scanned_at / updated_at   1700000000000
//! ```

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Instant;

use rusqlite::{params, params_from_iter, Connection, TransactionBehavior};
use sha2::{Digest, Sha256};

use crate::bench::Outcome;
use crate::harness::{measure, FixtureInfo, Res, RunResult};
use crate::util;

pub const INGEST_ROWS: i64 = 100_000;
const BATCH_SIZE: i64 = 500;
const TOUCH_ROWS: i64 = 10_000;
const TOUCH_TIMESTAMP: i64 = 1_790_000_000_000;
const BASE_TIMESTAMP: i64 = 1_700_000_000_000;
const SAMPLE_RATES: [i64; 3] = [44_100, 48_000, 96_000];
const BIT_DEPTHS: [i64; 3] = [16, 24, 32];
const CODECS: [&str; 3] = ["pcm_s16le", "pcm_s24le", "pcm_s32le"];

const SCHEMA: &str = r#"
CREATE TABLE files (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  directory TEXT NOT NULL,
  library_root TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime_ms INTEGER NOT NULL,
  duration REAL,
  sample_rate INTEGER,
  channels INTEGER,
  bit_depth INTEGER,
  codec TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER,
  last_scanned_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_files_active_filename_id ON files(filename, id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_duration ON files(duration, filename, id) WHERE removed_at IS NULL;
CREATE INDEX idx_files_active_root_directory ON files(library_root, directory) WHERE removed_at IS NULL;
CREATE VIRTUAL TABLE files_fts USING fts5(filename, content='files', content_rowid='id', tokenize='trigram');
"#;

const INSERT_SQL: &str =
    "INSERT INTO files (path, filename, directory, library_root, size, mtime_ms, duration, \
  sample_rate, channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at) \
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)";

// Column order is fixed; it is also the digest order.
const DIGEST_SQL: &str =
    "SELECT id, path, filename, directory, library_root, size, mtime_ms, duration, \
  sample_rate, channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at \
  FROM files ORDER BY id";

struct Row {
    path: String,
    filename: String,
    directory: String,
    size: i64,
    mtime_ms: i64,
    duration: f64,
    sample_rate: i64,
    channels: i64,
    bit_depth: i64,
    codec: &'static str,
    favorite: i64,
    last_scanned_at: i64,
    updated_at: i64,
}

fn row_for(index: i64) -> Row {
    let directory = format!("root/{}", index % 2000);
    let filename = format!("sfx_{}.wav", index);
    Row {
        path: format!("{}/{}", directory, filename),
        filename,
        directory,
        size: 1000 + (index * 13) % 90_000,
        mtime_ms: BASE_TIMESTAMP + (index % 86_400) * 1000,
        duration: ((index * 37) % 600) as f64 / 10.0,
        sample_rate: SAMPLE_RATES[(index % 3) as usize],
        channels: (index % 2) + 1,
        bit_depth: BIT_DEPTHS[(index % 3) as usize],
        codec: CODECS[(index % 3) as usize],
        favorite: if index % 7 == 0 { 1 } else { 0 },
        last_scanned_at: BASE_TIMESTAMP,
        updated_at: BASE_TIMESTAMP,
    }
}

fn next_row(generated: &mut Option<std::vec::IntoIter<Row>>, index: i64) -> Row {
    match generated {
        Some(rows) => rows
            .next()
            .expect("pre-generated row count matches ingest count"),
        None => row_for(index),
    }
}

fn remove_db_files(path: &Path) -> Res<()> {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let mut sidecar = path.as_os_str().to_os_string();
        sidecar.push(suffix);
        let _ = fs::remove_file(PathBuf::from(sidecar));
    }
    // Windows refuses to unlink a file another process holds open; surface that
    // instead of failing later with "table files already exists".
    if path.exists() {
        return Err(format!(
            "could not delete {}; another process holds it open",
            path.display()
        )
        .into());
    }
    Ok(())
}

pub fn db_path(fixtures: &Path) -> PathBuf {
    fixtures.join("db").join("library.sqlite")
}

const LOCK_STALE_SECS: u64 = 600;

fn lock_path(path: &Path) -> PathBuf {
    let mut lock = path.as_os_str().to_os_string();
    lock.push(".ingest.lock");
    PathBuf::from(lock)
}

/// The one writer of the DB creates this marker with O_EXCL (create_new).
fn acquire_ingest_lock(path: &Path) -> Res<PathBuf> {
    let lock = lock_path(path);
    if let Some(parent) = lock.parent() {
        fs::create_dir_all(parent)?;
    }
    for _ in 0..2 {
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&lock)
        {
            Ok(mut file) => {
                let _ = writeln!(file, "pid={}", std::process::id());
                return Ok(lock);
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                let stale = fs::metadata(&lock)
                    .and_then(|metadata| metadata.modified())
                    .ok()
                    .and_then(|modified| modified.elapsed().ok())
                    .map(|age| age.as_secs() >= LOCK_STALE_SECS)
                    .unwrap_or(false);
                if !stale {
                    return Err(
                        format!("ingest is already running (lock: {})", lock.display()).into(),
                    );
                }
                let _ = fs::remove_file(&lock);
            }
            Err(error) => return Err(error.into()),
        }
    }
    Err(format!("cannot acquire ingest lock: {}", lock.display()).into())
}

fn sidecar_bytes(path: &Path) -> u64 {
    let mut total = 0;
    for suffix in ["", "-wal"] {
        let mut sidecar = path.as_os_str().to_os_string();
        sidecar.push(suffix);
        if let Ok(metadata) = fs::metadata(PathBuf::from(sidecar)) {
            total += metadata.len();
        }
    }
    total
}

struct Build {
    phases: Vec<(String, f64)>,
    output_hash: String,
    checksum: String,
    db_bytes: u64,
}

fn build(path: &Path) -> Res<Build> {
    let lock = acquire_ingest_lock(path)?;
    let result = build_locked(path);
    let _ = fs::remove_file(&lock);
    result
}

fn build_locked(path: &Path) -> Res<Build> {
    remove_db_files(path)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let mut phases: Vec<(String, f64)> = Vec::new();
    let mut conn = Connection::open(path)?;
    let journal_mode = std::env::var("PERF_JOURNAL_MODE").unwrap_or_else(|_| "DELETE".into());
    conn.execute_batch(&format!("PRAGMA journal_mode = {journal_mode}"))?;
    for (env, pragma) in [
        ("PERF_SYNC", "synchronous"),
        ("PERF_CACHE_SIZE", "cache_size"),
        ("PERF_TEMP_STORE", "temp_store"),
        ("PERF_LOCKING_MODE", "locking_mode"),
        ("PERF_MMAP_SIZE", "mmap_size"),
        ("PERF_FOREIGN_KEYS", "foreign_keys"),
    ] {
        if let Ok(value) = std::env::var(env) {
            conn.execute_batch(&format!("PRAGMA {pragma} = {value}"))?;
        }
    }

    let start = Instant::now();
    conn.execute_batch(SCHEMA)?;
    phases.push(("schema".to_string(), start.elapsed().as_secs_f64() * 1000.0));

    let mut generated_rows = None;
    if std::env::var("PERF_PREGENERATE").as_deref() == Ok("1") {
        let start = Instant::now();
        generated_rows = Some(
            (0..INGEST_ROWS)
                .map(row_for)
                .collect::<Vec<_>>()
                .into_iter(),
        );
        phases.push((
            "generate".to_string(),
            start.elapsed().as_secs_f64() * 1000.0,
        ));
    }
    let start = Instant::now();
    let mut index = 0i64;
    let immediate = std::env::var("PERF_BEGIN_MODE").as_deref() == Ok("immediate");
    let insert_mode = std::env::var("PERF_INSERT_MODE").unwrap_or_else(|_| "single".into());
    let prepare_mode = std::env::var("PERF_PREPARE_MODE").unwrap_or_else(|_| "cached".into());
    if prepare_mode == "persistent" && insert_mode != "multirow" {
        // Match Node's lifetime: prepare once, execute through each transaction.
        let mut statement = conn.prepare_cached(INSERT_SQL)?;
        while index < INGEST_ROWS {
            let batch_end = (index + BATCH_SIZE).min(INGEST_ROWS);
            let transaction = conn.unchecked_transaction()?;
            while index < batch_end {
                let row = next_row(&mut generated_rows, index);
                statement.execute(params![
                    row.path,
                    row.filename,
                    row.directory,
                    "root",
                    row.size,
                    row.mtime_ms,
                    row.duration,
                    row.sample_rate,
                    row.channels,
                    row.bit_depth,
                    row.codec,
                    row.favorite,
                    Option::<i64>::None,
                    row.last_scanned_at,
                    row.updated_at,
                ])?;
                index += 1;
            }
            transaction.commit()?;
        }
    } else {
        while index < INGEST_ROWS {
            let batch_end = (index + BATCH_SIZE).min(INGEST_ROWS);
            let transaction = if immediate {
                conn.transaction_with_behavior(TransactionBehavior::Immediate)?
            } else {
                conn.transaction()?
            };
            if insert_mode == "multirow" {
                let mut values_sql = Vec::with_capacity(BATCH_SIZE as usize * 15);
                for _ in 0..(batch_end - index) {
                    values_sql.push("(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                }
                let sql = format!(
                "INSERT INTO files (path, filename, directory, library_root, size, mtime_ms, duration, sample_rate, channels, bit_depth, codec, favorite, removed_at, last_scanned_at, updated_at) VALUES {}",
                values_sql.join(",")
            );
                let mut statement = transaction.prepare(&sql)?;
                let mut values = Vec::with_capacity((batch_end - index) as usize * 15);
                while index < batch_end {
                    let row = next_row(&mut generated_rows, index);
                    use rusqlite::types::Value;
                    values.extend([
                        Value::Text(row.path),
                        Value::Text(row.filename),
                        Value::Text(row.directory),
                        Value::Text("root".into()),
                        Value::Integer(row.size),
                        Value::Integer(row.mtime_ms),
                        Value::Real(row.duration),
                        Value::Integer(row.sample_rate),
                        Value::Integer(row.channels),
                        Value::Integer(row.bit_depth),
                        Value::Text(row.codec.into()),
                        Value::Integer(row.favorite),
                        Value::Null,
                        Value::Integer(row.last_scanned_at),
                        Value::Integer(row.updated_at),
                    ]);
                    index += 1;
                }
                statement.execute(params_from_iter(values))?;
            } else {
                if prepare_mode == "uncached" {
                    let mut statement = transaction.prepare(INSERT_SQL)?;
                    while index < batch_end {
                        let row = next_row(&mut generated_rows, index);
                        statement.execute(params![
                            row.path,
                            row.filename,
                            row.directory,
                            "root",
                            row.size,
                            row.mtime_ms,
                            row.duration,
                            row.sample_rate,
                            row.channels,
                            row.bit_depth,
                            row.codec,
                            row.favorite,
                            Option::<i64>::None,
                            row.last_scanned_at,
                            row.updated_at,
                        ])?;
                        index += 1;
                    }
                } else {
                    let mut statement = transaction.prepare_cached(INSERT_SQL)?;
                    while index < batch_end {
                        let row = row_for(index);
                        statement.execute(params![
                            row.path,
                            row.filename,
                            row.directory,
                            "root",
                            row.size,
                            row.mtime_ms,
                            row.duration,
                            row.sample_rate,
                            row.channels,
                            row.bit_depth,
                            row.codec,
                            row.favorite,
                            Option::<i64>::None,
                            row.last_scanned_at,
                            row.updated_at,
                        ])?;
                        index += 1;
                    }
                }
            }
            transaction.commit()?;
        }
    }
    phases.push(("insert".to_string(), start.elapsed().as_secs_f64() * 1000.0));

    let start = Instant::now();
    conn.execute_batch("INSERT INTO files_fts(files_fts) VALUES('rebuild')")?;
    phases.push(("fts".to_string(), start.elapsed().as_secs_f64() * 1000.0));

    let start = Instant::now();
    let mut offset = 0i64;
    while offset < TOUCH_ROWS {
        let transaction = if immediate {
            conn.transaction_with_behavior(TransactionBehavior::Immediate)?
        } else {
            conn.transaction()?
        };
        transaction.execute(
            "UPDATE files SET last_scanned_at = ?1 WHERE id BETWEEN ?2 AND ?3",
            params![TOUCH_TIMESTAMP, offset + 1, offset + BATCH_SIZE],
        )?;
        transaction.commit()?;
        offset += BATCH_SIZE;
    }
    phases.push(("touch".to_string(), start.elapsed().as_secs_f64() * 1000.0));

    let start = Instant::now();
    conn.execute_batch("ANALYZE")?;
    phases.push((
        "analyze".to_string(),
        start.elapsed().as_secs_f64() * 1000.0,
    ));

    // STAT4 is a compile-time feature (rusqlite bundles it, node:sqlite does
    // not); dropping its histograms keeps the planner identical per build.
    let start = Instant::now();
    let stat4: i64 = conn.query_row(
        "SELECT count(*) FROM sqlite_master WHERE name = 'sqlite_stat4'",
        [],
        |row| row.get(0),
    )?;
    if stat4 > 0 {
        conn.execute("DELETE FROM sqlite_stat4", [])?;
    }
    phases.push(("stat4".to_string(), start.elapsed().as_secs_f64() * 1000.0));

    let start = Instant::now();
    let mut hasher = Sha256::new();
    let mut rows = 0i64;
    {
        let mut statement = conn.prepare(DIGEST_SQL)?;
        let mut cursor = statement.query([])?;
        while let Some(row) = cursor.next()? {
            let id: i64 = row.get(0)?;
            let path: String = row.get(1)?;
            let filename: String = row.get(2)?;
            let directory: String = row.get(3)?;
            let library_root: String = row.get(4)?;
            let size: i64 = row.get(5)?;
            let mtime_ms: i64 = row.get(6)?;
            let duration: f64 = row.get(7)?;
            let sample_rate: i64 = row.get(8)?;
            let channels: i64 = row.get(9)?;
            let bit_depth: i64 = row.get(10)?;
            let codec: String = row.get(11)?;
            let favorite: i64 = row.get(12)?;
            let removed_at: Option<i64> = row.get(13)?;
            let last_scanned_at: i64 = row.get(14)?;
            let updated_at: i64 = row.get(15)?;
            let line = format!(
                "[{},{},{},{},{},{},{},{},{},{},{},{},{},{},{},{}]\n",
                id,
                util::json_string(&path),
                util::json_string(&filename),
                util::json_string(&directory),
                util::json_string(&library_root),
                size,
                mtime_ms,
                util::js_number(duration),
                sample_rate,
                channels,
                bit_depth,
                util::json_string(&codec),
                favorite,
                match removed_at {
                    Some(value) => value.to_string(),
                    None => "null".to_string(),
                },
                last_scanned_at,
                updated_at,
            );
            hasher.update(line.as_bytes());
            rows += 1;
        }
    }
    phases.push(("digest".to_string(), start.elapsed().as_secs_f64() * 1000.0));

    drop(conn);
    if rows != INGEST_ROWS {
        return Err(format!("expected {} rows, read {}", INGEST_ROWS, rows).into());
    }

    let db_bytes = sidecar_bytes(path);
    Ok(Build {
        phases,
        output_hash: format!("sha256:{}", util::hex(&hasher.finalize())),
        checksum: format!("rows={}", rows),
        db_bytes,
    })
}

pub fn run(fixtures: &Path, runs: usize, warmup: usize) -> Res<Outcome> {
    let path = db_path(fixtures);
    let mut db_bytes = 0u64;
    let measurement = measure(runs, warmup, "phase", || {
        let build = build(&path)?;
        db_bytes = build.db_bytes;
        Ok(RunResult {
            output_hash: build.output_hash,
            checksum: build.checksum,
            phases: build.phases,
        })
    })?;

    let fixture = FixtureInfo {
        path: util::display_path(&fixtures.join("db")),
        files: INGEST_ROWS as u64,
        bytes: db_bytes,
    };
    Ok(Outcome {
        fixture,
        measurement,
        notes: vec![
            "100000 pinned generated rows, batches of 500, one transaction per batch".to_string(),
            "then fts5 rebuild, 10000-row timestamp touch, ANALYZE, DELETE FROM sqlite_stat4 when present"
                .to_string(),
            "outputHash is sha256 of the final table digest in id order; checksum is rows only"
                .to_string(),
            "dbBytes is main+wal bytes; page layout and free pages differ between SQLite builds, so it is not comparable across languages"
                .to_string(),
            format!("dbBytes={}", db_bytes),
            format!("sqlite={}", rusqlite::version()),
        ],
    })
}
