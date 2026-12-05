//! Stamps a build id into `OUT_DIR/build_id.txt`. The binary includes that
//! file so the protocol header and `--version` can report which build is
//! running (the app logs it once per worker start).
//!
//! Resolution order: `FOLEYARD_BUILD_ID` env, `git rev-parse --short HEAD`,
//! then `dev`. The value is sanitized so it cannot inject a newline into a
//! protocol line.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-env-changed=FOLEYARD_BUILD_ID");
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=src");
    println!("cargo:rerun-if-changed=Cargo.toml");

    // In a worktree `.git` is a file; `--absolute-git-dir` resolves it.
    if let Some(git_dir) = git(&["rev-parse", "--absolute-git-dir"]) {
        let head = PathBuf::from(git_dir).join("HEAD");
        println!("cargo:rerun-if-changed={}", head.display());
    }

    let out_dir = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo"));
    fs::write(out_dir.join("build_id.txt"), build_id()).expect("write build id");
}

fn build_id() -> String {
    if let Ok(value) = env::var("FOLEYARD_BUILD_ID") {
        let value = sanitize(&value);
        if !value.is_empty() {
            return value;
        }
    }
    if let Some(value) = git(&["rev-parse", "--short", "HEAD"]) {
        let value = sanitize(&value);
        if !value.is_empty() {
            return value;
        }
    }
    String::from("dev")
}

fn git(args: &[&str]) -> Option<String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(env::var_os("CARGO_MANIFEST_DIR")?)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8(output.stdout).ok()?;
    let text = text.trim();
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

fn sanitize(value: &str) -> String {
    value
        .trim()
        .chars()
        .filter(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.')
        })
        .take(64)
        .collect()
}
