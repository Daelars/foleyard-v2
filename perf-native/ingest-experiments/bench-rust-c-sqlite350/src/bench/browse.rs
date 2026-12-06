//! `browse`: run the six contract queries 100 times each against
//! `fixtures/db/library.sqlite` (created by `ingest`) and hash the returned ids.
//!
//! The SQL strings are byte-identical to the contract; nothing is built by an
//! ORM. Parameters are pinned constants:
//!
//! * query 4 `directory = "root/7"`
//! * query 5 `files_fts MATCH "sfx_1234"`
//! * query 6 `directory LIKE "root/1%"`

use std::path::Path;
use std::time::Instant;

use rusqlite::{Connection, OpenFlags, Rows};

use crate::bench::Outcome;
use crate::harness::{measure, FixtureInfo, Res, RunResult};
use crate::util;

const ITERATIONS: usize = 100;

const Q1: &str =
    "SELECT id FROM files WHERE removed_at IS NULL ORDER BY filename, id LIMIT 100 OFFSET 0";
const Q2: &str =
    "SELECT id FROM files WHERE removed_at IS NULL ORDER BY filename, id LIMIT 100 OFFSET 50000";
const Q3: &str =
    "SELECT id FROM files WHERE removed_at IS NULL ORDER BY duration, filename, id LIMIT 100";
const Q4: &str = "SELECT id FROM files WHERE removed_at IS NULL AND directory = ? ORDER BY filename, id LIMIT 100";
const Q5: &str = "SELECT id FROM files WHERE removed_at IS NULL AND id IN (SELECT rowid FROM files_fts WHERE files_fts MATCH ?) LIMIT 100";
const Q6: &str = "SELECT id FROM files INDEXED BY idx_files_active_filename_id WHERE removed_at IS NULL AND favorite = 1 AND duration BETWEEN 1 AND 60 AND directory LIKE ? ORDER BY filename, id LIMIT 100";

const DIRECTORY: &str = "root/17";
const FTS_MATCH: &str = "sfx_1";
const DIRECTORY_LIKE: &str = "root/1%";

fn queries() -> [(&'static str, &'static str, Option<&'static str>); 6] {
    [
        ("q1", Q1, None),
        ("q2", Q2, None),
        ("q3", Q3, None),
        ("q4", Q4, Some(DIRECTORY)),
        ("q5", Q5, Some(FTS_MATCH)),
        ("q6", Q6, Some(DIRECTORY_LIKE)),
    ]
}

fn drain(cursor: &mut Rows<'_>, ids: Option<&mut Vec<i64>>) -> Res<usize> {
    let mut ids = ids;
    let mut produced = 0usize;
    while let Some(row) = cursor.next()? {
        if let Some(list) = ids.as_deref_mut() {
            list.push(row.get::<_, i64>(0)?);
        }
        produced += 1;
    }
    Ok(produced)
}

fn run_queries(
    db: &Path,
    phases: &mut Vec<(String, f64)>,
    lists: &mut Vec<Vec<i64>>,
    counts: &mut Vec<(String, usize)>,
) -> Res<()> {
    let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    for (env, pragma) in [
        ("PERF_CACHE_SIZE", "cache_size"),
        ("PERF_MMAP_SIZE", "mmap_size"),
    ] {
        if let Ok(value) = std::env::var(env) {
            conn.execute_batch(&format!("PRAGMA {pragma} = {value}"))?;
        }
    }
    lists.clear();
    counts.clear();

    for (name, sql, parameter) in queries() {
        let mut statement = conn.prepare(sql)?;
        if std::env::var_os("BENCH_EXPLAIN").is_some() {
            let mut explain = conn.prepare(&format!("EXPLAIN QUERY PLAN {}", sql))?;
            let mut plan = match parameter {
                Some(value) => explain.query([value])?,
                None => explain.query([])?,
            };
            while let Some(row) = plan.next()? {
                eprintln!("eqp {}: {}", name, row.get::<_, String>(3)?);
            }
        }
        let mut samples: Vec<f64> = Vec::with_capacity(ITERATIONS);
        let mut first_ids: Vec<i64> = Vec::new();

        for iteration in 0..ITERATIONS {
            let start = Instant::now();
            let produced = match parameter {
                Some(value) => {
                    let mut cursor = statement.query([value])?;
                    drain(
                        &mut cursor,
                        if iteration == 0 {
                            Some(&mut first_ids)
                        } else {
                            None
                        },
                    )?
                }
                None => {
                    let mut cursor = statement.query([])?;
                    drain(
                        &mut cursor,
                        if iteration == 0 {
                            Some(&mut first_ids)
                        } else {
                            None
                        },
                    )?
                }
            };
            samples.push(start.elapsed().as_secs_f64() * 1000.0);
            if iteration == 0 {
                counts.push((name.to_string(), produced));
            }
        }

        let sorted = util::sorted_copy(&samples);
        phases.push((
            format!("{name}:p50"),
            util::percentile_sorted(&sorted, 50.0),
        ));
        phases.push((
            format!("{name}:p95"),
            util::percentile_sorted(&sorted, 95.0),
        ));
        lists.push(first_ids);
    }

    Ok(())
}

pub fn run(fixtures: &Path, runs: usize, warmup: usize) -> Res<Outcome> {
    let db = fixtures.join("db").join("library.sqlite");
    if !db.is_file() {
        return Err(format!(
            "database not found: {} (run the ingest benchmark first)",
            db.display()
        )
        .into());
    }
    let db_bytes = std::fs::metadata(&db)
        .map(|metadata| metadata.len())
        .unwrap_or(0);

    let mut row_counts: Vec<(String, usize)> = Vec::new();
    let measurement = measure(runs, warmup, "query", || {
        let mut phases: Vec<(String, f64)> = Vec::new();
        let mut lists: Vec<Vec<i64>> = Vec::new();
        let mut counts: Vec<(String, usize)> = Vec::new();
        run_queries(&db, &mut phases, &mut lists, &mut counts)?;
        if lists.iter().any(|list| list.is_empty()) {
            return Err("a query returned no rows".into());
        }
        row_counts = counts;

        // Same byte stream as the reference: per query `ids.join(",")`, then the
        // six strings joined by "\n".
        let mut text = String::new();
        let mut total = 0usize;
        for (index, list) in lists.iter().enumerate() {
            if index > 0 {
                text.push('\n');
            }
            total += list.len();
            for (position, id) in list.iter().enumerate() {
                if position > 0 {
                    text.push(',');
                }
                text.push_str(&id.to_string());
            }
        }

        Ok(RunResult {
            output_hash: util::sha256_prefixed(text.as_bytes()),
            checksum: format!("queries={},ids={}", lists.len(), total),
            phases,
        })
    })?;

    let fixture = FixtureInfo {
        path: util::display_path(&fixtures.join("db")),
        files: 1,
        bytes: db_bytes,
    };
    let rows_note = row_counts
        .iter()
        .map(|(name, count)| format!("{name}={count}"))
        .collect::<Vec<_>>()
        .join(",");
    Ok(Outcome {
        fixture,
        measurement,
        notes: vec![
            format!("params:q4={DIRECTORY},q5={FTS_MATCH},q6={DIRECTORY_LIKE}"),
            format!("rowsReturned={rows_note}"),
            "outputHash=sha256(six id lists joined by ',' and '\\n'); ids of iteration 0"
                .to_string(),
            format!("sqlite={}", rusqlite::version()),
        ],
    })
}
