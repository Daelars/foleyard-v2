//! Directory walking.
//!
//! Uses `std::fs::read_dir` rather than `walkdir` because on Windows the
//! `DirEntry` created by the directory iterator carries the file attributes and
//! size from the directory listing, so `metadata()` costs no extra syscall. The
//! contract asks us not to `stat` every file.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub struct Entry {
    /// Relative path with forward slashes, e.g. `a/b/sfx_1.wav`.
    pub relative: String,
    pub size: u64,
}

pub struct Tree {
    pub files: Vec<Entry>,
    /// Total size of every file in the tree, in bytes.
    pub total_bytes: u64,
    #[allow(dead_code)]
    pub error_count: u64,
}

fn join_relative(prefix: &str, name: &str) -> String {
    if prefix.is_empty() {
        name.to_string()
    } else {
        format!("{prefix}/{name}")
    }
}

pub fn collect(root: &Path) -> io::Result<Tree> {
    let mut files = Vec::new();
    let mut total_bytes = 0u64;
    let mut error_count = 0u64;

    let mut stack: Vec<(PathBuf, String)> = vec![(root.to_path_buf(), String::new())];
    while let Some((dir, prefix)) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) => {
                error_count += 1;
                continue;
            }
        };
        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(_) => {
                    error_count += 1;
                    continue;
                }
            };
            let name = entry.file_name().to_string_lossy().to_string();
            let relative = join_relative(&prefix, &name);
            let metadata = match entry.metadata() {
                Ok(metadata) => metadata,
                Err(_) => {
                    error_count += 1;
                    continue;
                }
            };
            let file_type = entry.file_type();
            let is_dir = file_type.as_ref().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir {
                stack.push((entry.path(), relative));
                continue;
            }
            if !file_type.map(|t| t.is_file()).unwrap_or(false) {
                continue;
            }
            total_bytes += metadata.len();
            files.push(Entry {
                relative,
                size: metadata.len(),
            });
        }
    }

    files.sort_by(|a, b| a.relative.cmp(&b.relative));

    Ok(Tree {
        files,
        total_bytes,
        error_count,
    })
}

/// Extensions counted as audio, lower-cased, without the dot.
pub const AUDIO_EXTENSIONS: [&str; 10] = [
    "wav", "mp3", "flac", "aiff", "aif", "ogg", "opus", "m4a", "aac", "mp4",
];

pub fn extension(relative: &str) -> String {
    match relative.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => ext.to_ascii_lowercase(),
        _ => String::new(),
    }
}

pub fn is_audio_name(name: &std::ffi::OsStr) -> bool {
    std::path::Path::new(name)
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .is_some_and(|extension| {
            AUDIO_EXTENSIONS
                .iter()
                .any(|supported| extension.eq_ignore_ascii_case(supported))
        })
}


