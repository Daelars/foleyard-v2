//! `discover`: walk the fixture tree, filter by audio extension, sort relative
//! paths, hash them.
//!
//! Parity notes, copied from `bench-node/lib/bench-discover.mjs`:
//!
//! * relative paths use `/` separators;
//! * `outputHash` hashes `sortedAudioPaths.join("\n")`;
//! * `checksum` is `files=<fileCount>`;
//! * `totalBytes` sums the audio files only (no other entry is stat'ed).

use crate::bench::Outcome;
use crate::harness::{measure, FixtureInfo, Res, RunResult};
use crate::{util, walk};
use std::path::Path;

struct Scan {
    file_count: u64,
    audio_count: u64,
    audio_bytes: u64,
    tree_bytes: u64,
    hash: String,
}

fn scan(root: &Path) -> Res<Scan> {
    let tree = walk::collect(root)?;
    let mut audio: Vec<&walk::Entry> = tree
        .files
        .iter()
        .filter(|entry| walk::is_audio(&entry.relative))
        .collect();
    audio.sort_by(|a, b| a.relative.cmp(&b.relative));

    let joined = audio
        .iter()
        .map(|entry| entry.relative.as_str())
        .collect::<Vec<_>>()
        .join("\n");

    Ok(Scan {
        file_count: tree.files.len() as u64,
        audio_count: audio.len() as u64,
        audio_bytes: audio.iter().map(|entry| entry.size).sum(),
        tree_bytes: tree.total_bytes,
        hash: util::sha256_prefixed(joined.as_bytes()),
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
    let mut tree_bytes = 0u64;
    let measurement = measure(runs, warmup, "phase", || {
        let result = scan(&root)?;
        files = result.file_count;
        bytes = result.audio_bytes;
        audio_count = result.audio_count;
        tree_bytes = result.tree_bytes;
        Ok(RunResult {
            output_hash: result.hash,
            checksum: format!("files={}", result.file_count),
            phases: Vec::new(),
        })
    })?;

    let fixture = FixtureInfo {
        path: util::display_path(&root),
        files,
        bytes: tree_bytes,
    };
    Ok(Outcome {
        fixture,
        measurement,
        notes: vec![
            "audio extensions: wav,mp3,flac,aiff,aif,ogg,opus,m4a,aac,mp4".to_string(),
            "relative paths use / separators and are hashed as sortedPaths.join('\\n')".to_string(),
            format!("fileCount={files} audioCount={audio_count} totalBytes={bytes}"),
        ],
    })
}
