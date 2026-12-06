use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let file: PathBuf = std::env::temp_dir().join(format!(
        "foleyard-rust-sqlite-state-{}.db",
        std::process::id()
    ));
    let _ = std::fs::remove_file(&file);
    let db = Connection::open(&file)?;
    let mut pragmas = Map::new();
    for name in [
        "synchronous",
        "journal_mode",
        "cache_size",
        "page_size",
        "temp_store",
        "mmap_size",
        "locking_mode",
        "foreign_keys",
    ] {
        let value: Value = db.query_row(&format!("PRAGMA {name}"), [], |row| {
            let value: rusqlite::types::Value = row.get(0)?;
            Ok(match value {
                rusqlite::types::Value::Integer(v) => json!(v),
                rusqlite::types::Value::Real(v) => json!(v),
                rusqlite::types::Value::Text(v) => json!(v),
                rusqlite::types::Value::Blob(v) => json!(v),
                rusqlite::types::Value::Null => Value::Null,
            })
        })?;
        pragmas.insert(name.to_string(), value);
    }
    let compile_options: Vec<String> = db
        .prepare("PRAGMA compile_options")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    println!(
        "{}",
        serde_json::to_string_pretty(&json!({
            "runtime": "rusqlite bundled",
            "sqliteVersion": rusqlite::version(),
            "sqliteVersionSql": db.query_row("SELECT sqlite_version()", [], |row| row.get::<_, String>(0))?,
            "pragmas": pragmas,
            "compileOptions": compile_options,
        }))?
    );
    drop(db);
    let _ = std::fs::remove_file(file);
    Ok(())
}
