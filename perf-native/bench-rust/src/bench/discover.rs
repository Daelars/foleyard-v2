//! `discover`: walk the fixture tree, filter by audio extension, sort relative
//! paths, hash them.
//!
//! Directory roots are scanned in parallel. Only audio paths are materialized;
//! filenames are borrowed from `DirEntry` until an entry is known to be audio.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

use sha2::{Digest, Sha256};

use crate::bench::Outcome;
use crate::harness::{measure, FixtureInfo, Res, RunResult};
use crate::{util, walk};

struct Scan {
    file_count: u64,
    audio_count: u64,
    audio_bytes: u64,
    hash: String,
}

#[derive(Default)]
struct PartialScan {
    audio: Vec<walk::Entry>,
    file_count: u64,
    audio_count: u64,
    audio_bytes: u64,
}

struct Directory {
    path: PathBuf,
    relative: String,
}

fn join_relative(prefix: &str, name: &str) -> String {
    if prefix.is_empty() {
        name.to_owned()
    } else {
        let mut relative = String::with_capacity(prefix.len() + 1 + name.len());
        relative.push_str(prefix);
        relative.push('/');
        relative.push_str(name);
        relative
    }
}

fn add_file(entry: &fs::DirEntry, prefix: &str, partial: &mut PartialScan) {
    partial.file_count += 1;
    let name = entry.file_name();
    if !walk::is_audio_name(&name) {
        return;
    }

    partial.audio_count += 1;
    let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
    partial.audio_bytes += size;
    let name = name.to_string_lossy();
    partial.audio.push(walk::Entry {
        relative: join_relative(prefix, &name),
        size,
    });
}

fn scan_directory(root: &Directory, partial: &mut PartialScan) {
    let mut stack = vec![(root.path.clone(), root.relative.clone())];
    while let Some((directory, prefix)) = stack.pop() {
        let entries = match fs::read_dir(&directory) {
            Ok(entries) => entries,
            Err(_) => continue,
        };

        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(_) => continue,
            };
            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                Err(_) => continue,
            };
            if file_type.is_dir() {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                stack.push((entry.path(), join_relative(&prefix, &name)));
            } else if file_type.is_file() {
                add_file(&entry, &prefix, partial);
            }
        }
    }
}

fn scan(root: &Path) -> Res<Scan> {
    let mut directories = Vec::new();
    let mut partial = PartialScan::default();
    for entry in fs::read_dir(root)? {
        let entry = match entry {
            Ok(entry) => entry,
            Err(_) => continue,
        };
        let file_type = match entry.file_type() {
            Ok(file_type) => file_type,
            Err(_) => continue,
        };
        if file_type.is_dir() {
            let name = entry.file_name();
            let relative = name.to_string_lossy().into_owned();
            directories.push(Directory {
                path: entry.path(),
                relative,
            });
        } else if file_type.is_file() {
            add_file(&entry, "", &mut partial);
        }
    }

    if !directories.is_empty() {
        let worker_count = thread::available_parallelism()
            .map(|count| count.get())
            .unwrap_or(1)
            .min(directories.len());
        let next = AtomicUsize::new(0);
        let workers = thread::scope(|scope| {
            let handles: Vec<_> = (0..worker_count)
                .map(|_| {
                    scope.spawn(|| {
                        let mut worker_scan = PartialScan::default();
                        loop {
                            let index = next.fetch_add(1, Ordering::Relaxed);
                            let Some(directory) = directories.get(index) else {
                                break;
                            };
                            scan_directory(directory, &mut worker_scan);
                        }
                        worker_scan
                    })
                })
                .collect();

            handles
                .into_iter()
                .map(|handle| handle.join().map_err(|_| "discover worker panicked"))
                .collect::<Result<Vec<_>, _>>()
        })?;

        for worker in workers {
            partial.audio.extend(worker.audio);
            partial.file_count += worker.file_count;
            partial.audio_count += worker.audio_count;
            partial.audio_bytes += worker.audio_bytes;
        }
    }

    partial
        .audio
        .sort_by(|left, right| util::utf16_cmp(&left.relative, &right.relative));
    let mut hasher = Sha256::new();
    for (index, entry) in partial.audio.iter().enumerate() {
        if index > 0 {
            hasher.update(b"\n");
        }
        hasher.update(entry.relative.as_bytes());
    }

    Ok(Scan {
        file_count: partial.file_count,
        audio_count: partial.audio_count,
        audio_bytes: partial.audio_bytes,
        hash: format!("sha256:{}", util::hex(&hasher.finalize())),
    })
}

pub fn run(fixtures: &Path, runs: usize, warmup: usize) -> Res<Outcome> {
    let root = fixtures.join("discover");
    if !root.is_dir() {
        return Err(format!("fixture directory not found: {}", root.display()).into());
    }

    let mut files = 0u64;
    let mut bytes = 0u64;
    let mut audio_count = 0u64;
    let measurement = measure(runs, warmup, "phase", || {
        let result = scan(&root)?;
        files = result.file_count;
        bytes = result.audio_bytes;
        audio_count = result.audio_count;
        Ok(RunResult {
            output_hash: result.hash,
            checksum: format!("files={}", result.file_count),
            phases: Vec::new(),
        })
    })?;

    let fixture = FixtureInfo {
        path: util::display_path(&root),
        files,
        bytes,
    };
    Ok(Outcome {
        fixture,
        measurement,
        notes: vec![
            "audio extensions: wav,mp3,flac,aiff,aif,ogg,opus,m4a,aac,mp4".to_string(),
            "relative paths use / separators and are hashed as sortedPaths.join('\\n')".to_string(),
            "paths sort by UTF-16 code units, matching JavaScript's default string order"
                .to_string(),
            format!("fileCount={files} audioCount={audio_count} totalBytes={bytes}"),
        ],
    })
}
