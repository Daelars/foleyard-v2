//! Directory walk.
//!
//! Mirrors `streamAudioFileBatches` in `src/lib/scanner/filesystem.ts`:
//! depth-first, continue on a failed directory, skip symlinks/junctions, and
//! count every error even when only the first 100 are emitted.

use std::fs::{self, Metadata};
use std::io;
use std::path::{Path, PathBuf};

use crate::ext::ExtensionMatcher;
use crate::mtime;
use crate::output::Sink;

/// Only the first 100 `E` lines are emitted; the counts stay exact.
pub const MAX_EMITTED_ERRORS: u32 = 100;
pub const MAX_DEPTH_MESSAGE: &str = "Maximum scan depth exceeded";
/// Code used for a synthesized (non-OS) walk error such as depth rejection.
pub const SYNTHESIZED_ERROR_CODE: &str = "OTHER";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    Dir,
    Entry,
    Root,
}

impl Scope {
    pub fn as_str(self) -> &'static str {
        match self {
            Scope::Dir => "dir",
            Scope::Entry => "entry",
            Scope::Root => "root",
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Summary {
    pub records: u64,
    pub stat_errors: u64,
    pub walk_errors: u64,
    pub dir_errors: u64,
    pub truncated: bool,
    pub root_failed: bool,
}

impl Summary {
    pub fn status(&self) -> &'static str {
        if self.root_failed {
            "failed"
        } else if self.walk_errors > 0 || self.stat_errors > 0 {
            "partial"
        } else {
            "ok"
        }
    }
}

struct Directory {
    path: PathBuf,
    /// Root-relative path with `/` separators; empty for the root itself.
    rel: String,
    depth: u32,
    is_root: bool,
}

pub fn walk(
    root: &Path,
    matcher: &ExtensionMatcher,
    max_depth: u32,
    sink: &mut dyn Sink,
) -> io::Result<Summary> {
    let mut state = WalkState {
        sink,
        summary: Summary::default(),
        emitted_errors: 0,
    };
    let mut pending = vec![Directory {
        path: root.to_path_buf(),
        rel: String::new(),
        depth: 0,
        is_root: true,
    }];

    while let Some(directory) = pending.pop() {
        let entries = match fs::read_dir(&directory.path) {
            Ok(entries) => entries,
            Err(error) => {
                if directory.is_root {
                    state.summary.root_failed = true;
                    state.record_walk_error(Scope::Root, "", &error, None)?;
                } else {
                    state.record_walk_error(Scope::Dir, &directory.rel, &error, None)?;
                }
                continue;
            }
        };

        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) => {
                    state.record_walk_error(Scope::Entry, &directory.rel, &error, None)?;
                    continue;
                }
            };

            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                Err(error) => {
                    state.record_walk_error(Scope::Entry, &directory.rel, &error, None)?;
                    continue;
                }
            };

            let name = entry.file_name();
            let name = name.to_string_lossy();
            let rel = join_rel(&directory.rel, &name);

            if file_type.is_dir() {
                if directory.depth < max_depth {
                    pending.push(Directory {
                        path: entry.path(),
                        rel,
                        depth: directory.depth + 1,
                        is_root: false,
                    });
                } else {
                    let error = io::Error::other(MAX_DEPTH_MESSAGE);
                    state.record_walk_error(
                        Scope::Dir,
                        &rel,
                        &error,
                        Some(SYNTHESIZED_ERROR_CODE),
                    )?;
                }
                continue;
            }

            // Symlinks, junctions and other reparse points are neither files
            // nor directories under `file_type()`; they are skipped, never
            // followed.
            if !file_type.is_file() || !matcher.matches(&name) {
                continue;
            }

            match entry.metadata() {
                Ok(metadata) => state.record_file(&rel, &metadata)?,
                Err(error) => state.record_stat_error(&rel, &error)?,
            }
        }
    }

    Ok(state.summary)
}

fn join_rel(parent: &str, name: &str) -> String {
    if parent.is_empty() {
        name.to_owned()
    } else {
        let mut rel = String::with_capacity(parent.len() + 1 + name.len());
        rel.push_str(parent);
        rel.push('/');
        rel.push_str(name);
        rel
    }
}

struct WalkState<'a> {
    sink: &'a mut dyn Sink,
    summary: Summary,
    emitted_errors: u32,
}

impl WalkState<'_> {
    fn record_file(&mut self, rel: &str, metadata: &Metadata) -> io::Result<()> {
        self.sink
            .file(rel, metadata.len(), mtime::metadata_mtime_ms(metadata))?;
        self.summary.records += 1;
        Ok(())
    }

    fn record_stat_error(&mut self, rel: &str, error: &io::Error) -> io::Result<()> {
        self.sink.stat_error(rel, errno_code(error))?;
        self.summary.stat_errors += 1;
        Ok(())
    }

    fn record_walk_error(
        &mut self,
        scope: Scope,
        rel: &str,
        error: &io::Error,
        code: Option<&'static str>,
    ) -> io::Result<()> {
        self.summary.walk_errors += 1;
        if matches!(scope, Scope::Dir | Scope::Root) {
            self.summary.dir_errors += 1;
        }
        if self.emitted_errors < MAX_EMITTED_ERRORS {
            self.emitted_errors += 1;
            let message = error.to_string();
            self.sink.walk_error(
                scope,
                rel,
                code.unwrap_or_else(|| errno_code(error)),
                &message,
            )?;
        } else {
            self.summary.truncated = true;
        }
        Ok(())
    }
}

/// Node-style error code used in `S` and `E` lines.
pub fn errno_code(error: &io::Error) -> &'static str {
    #[cfg(windows)]
    {
        match error.raw_os_error() {
            Some(5) => return "EACCES",
            Some(2) | Some(3) => return "ENOENT",
            Some(32) | Some(33) => return "EBUSY",
            Some(145) => return "ENOTEMPTY",
            Some(123) => return "EINVAL",
            _ => {}
        }
    }
    match error.kind() {
        io::ErrorKind::PermissionDenied => "EACCES",
        io::ErrorKind::NotFound => "ENOENT",
        io::ErrorKind::AlreadyExists => "EEXIST",
        io::ErrorKind::InvalidInput | io::ErrorKind::InvalidData => "EINVAL",
        io::ErrorKind::WouldBlock => "EAGAIN",
        io::ErrorKind::TimedOut => "ETIMEDOUT",
        io::ErrorKind::Interrupted => "EINTR",
        _ => "UNKNOWN",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write as _;

    #[derive(Debug, Default)]
    struct CollectSink {
        files: Vec<(String, u64, i64)>,
        stats: Vec<(String, String)>,
        errors: Vec<(Scope, String, String, String)>,
        finished: Option<Summary>,
    }

    impl Sink for CollectSink {
        fn file(&mut self, rel: &str, size: u64, mtime_ms: i64) -> io::Result<()> {
            self.files.push((rel.to_owned(), size, mtime_ms));
            Ok(())
        }

        fn stat_error(&mut self, rel: &str, code: &str) -> io::Result<()> {
            self.stats.push((rel.to_owned(), code.to_owned()));
            Ok(())
        }

        fn walk_error(
            &mut self,
            scope: Scope,
            rel: &str,
            code: &str,
            message: &str,
        ) -> io::Result<()> {
            self.errors
                .push((scope, rel.to_owned(), code.to_owned(), message.to_owned()));
            Ok(())
        }

        fn finish(&mut self, summary: &Summary) -> io::Result<()> {
            self.finished = Some(*summary);
            Ok(())
        }
    }

    impl CollectSink {
        fn sorted_names(&self) -> Vec<String> {
            let mut names: Vec<String> = self.files.iter().map(|(rel, _, _)| rel.clone()).collect();
            names.sort();
            names
        }
    }

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(label: &str) -> Self {
            let unique = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("clock after epoch")
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "foleyard-discover-{label}-{}-{unique}",
                std::process::id()
            ));
            fs::create_dir_all(&path).expect("create temp dir");
            Self { path }
        }

        fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn matcher(extensions: &[&str]) -> ExtensionMatcher {
        ExtensionMatcher::new(
            &extensions
                .iter()
                .map(|extension| (*extension).to_owned())
                .collect::<Vec<_>>(),
        )
    }

    fn write_file(path: &Path, contents: &[u8]) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent");
        }
        let mut file = fs::File::create(path).expect("create file");
        file.write_all(contents).expect("write file");
    }

    #[test]
    fn discovers_audio_files_with_slash_relative_paths() {
        let dir = TempDir::new("basic");
        write_file(&dir.path().join("a.mp3"), b"abc");
        write_file(&dir.path().join("notes.txt"), b"ignored");
        write_file(&dir.path().join("sub").join("b.FLAC"), b"xy");
        fs::create_dir_all(dir.path().join("empty")).unwrap();

        let mut sink = CollectSink::default();
        let summary = walk(dir.path(), &matcher(&["mp3", "flac"]), 128, &mut sink).unwrap();

        assert_eq!(sink.sorted_names(), vec!["a.mp3", "sub/b.FLAC"]);
        let sizes: Vec<u64> = {
            let mut files = sink.files.clone();
            files.sort_by(|left, right| left.0.cmp(&right.0));
            files.iter().map(|(_, size, _)| *size).collect()
        };
        assert_eq!(sizes, vec![3, 2]);
        assert!(sink.files.iter().all(|(_, _, mtime)| *mtime > 0));
        assert_eq!(summary.records, 2);
        assert_eq!(summary.walk_errors, 0);
        assert_eq!(summary.status(), "ok");
        assert!(sink.errors.is_empty());
    }

    #[test]
    fn max_depth_reports_dir_error_and_does_not_descend() {
        let dir = TempDir::new("depth");
        write_file(&dir.path().join("root.mp3"), b"0");
        write_file(&dir.path().join("d1").join("one.mp3"), b"1");
        write_file(&dir.path().join("d1").join("d2").join("two.mp3"), b"2");

        let mut sink = CollectSink::default();
        let summary = walk(dir.path(), &matcher(&["mp3"]), 1, &mut sink).unwrap();

        assert_eq!(sink.sorted_names(), vec!["d1/one.mp3", "root.mp3"]);
        assert_eq!(summary.walk_errors, 1);
        assert_eq!(summary.dir_errors, 1);
        assert!(!summary.truncated);
        assert_eq!(sink.errors.len(), 1);
        let (scope, rel, code, message) = &sink.errors[0];
        assert_eq!(*scope, Scope::Dir);
        assert_eq!(rel, "d1/d2");
        assert_eq!(code, SYNTHESIZED_ERROR_CODE);
        assert_eq!(message, MAX_DEPTH_MESSAGE);
        assert_eq!(summary.status(), "partial");
    }

    #[test]
    fn caps_emitted_errors_but_keeps_exact_counts() {
        let dir = TempDir::new("cap");
        for index in 0..120 {
            fs::create_dir_all(dir.path().join(format!("sub-{index:03}"))).unwrap();
        }

        let mut sink = CollectSink::default();
        let summary = walk(dir.path(), &matcher(&["mp3"]), 0, &mut sink).unwrap();

        assert_eq!(summary.records, 0);
        assert_eq!(summary.walk_errors, 120);
        assert_eq!(summary.dir_errors, 120);
        assert!(summary.truncated);
        assert_eq!(sink.errors.len(), MAX_EMITTED_ERRORS as usize);
        assert_eq!(summary.status(), "partial");
    }

    #[test]
    fn root_failure_reports_root_scope_and_failed_status() {
        let dir = TempDir::new("root-failure");
        let missing = dir.path().join("missing");

        let mut sink = CollectSink::default();
        let summary = walk(&missing, &matcher(&["mp3"]), 128, &mut sink).unwrap();

        assert_eq!(summary.records, 0);
        assert_eq!(summary.walk_errors, 1);
        assert_eq!(summary.dir_errors, 1);
        assert!(summary.root_failed);
        assert_eq!(summary.status(), "failed");
        assert_eq!(sink.errors.len(), 1);
        let (scope, rel, code, _) = &sink.errors[0];
        assert_eq!(*scope, Scope::Root);
        assert_eq!(rel, "");
        assert!(!code.is_empty());
    }

    #[test]
    fn root_that_is_a_file_is_a_root_failure() {
        let dir = TempDir::new("root-file");
        let file = dir.path().join("not-a-dir.mp3");
        write_file(&file, b"x");

        let mut sink = CollectSink::default();
        let summary = walk(&file, &matcher(&["mp3"]), 128, &mut sink).unwrap();

        assert!(summary.root_failed);
        assert_eq!(summary.status(), "failed");
        assert_eq!(sink.files.len(), 0);
    }

    #[test]
    fn depth_zero_only_walks_the_root_directory() {
        let dir = TempDir::new("depth-zero");
        write_file(&dir.path().join("root.mp3"), b"0");
        write_file(&dir.path().join("sub").join("child.mp3"), b"1");

        let mut sink = CollectSink::default();
        let summary = walk(dir.path(), &matcher(&["mp3"]), 0, &mut sink).unwrap();

        assert_eq!(sink.sorted_names(), vec!["root.mp3"]);
        assert_eq!(summary.walk_errors, 1);
        assert_eq!(sink.errors[0].1, "sub");
    }

    #[test]
    fn percent_characters_in_names_are_preserved_for_the_sink_to_escape() {
        let dir = TempDir::new("percent");
        write_file(&dir.path().join("100% hit.mp3"), b"x");

        let mut sink = CollectSink::default();
        walk(dir.path(), &matcher(&["mp3"]), 128, &mut sink).unwrap();

        assert_eq!(sink.sorted_names(), vec!["100% hit.mp3"]);
    }

    #[cfg(windows)]
    #[test]
    fn unreadable_directory_is_reported_and_walk_continues() {
        use std::os::windows::fs::OpenOptionsExt;

        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;

        let dir = TempDir::new("locked-dir");
        let locked = dir.path().join("locked");
        write_file(&locked.join("hidden.mp3"), b"hidden");
        write_file(&dir.path().join("visible.mp3"), b"visible");

        // Deny all sharing on the directory handle so read_dir hits a sharing
        // violation. Skip when the platform does not let us create the lock.
        let lock = match fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(&locked)
        {
            Ok(lock) => lock,
            Err(error) => {
                eprintln!("skip: cannot create a share-mode lock for a directory: {error}");
                return;
            }
        };
        if fs::read_dir(&locked).is_ok() {
            // The lock does not deny enumeration here; the fixture is not
            // representable on this machine.
            eprintln!("skip: share-mode lock does not deny directory enumeration");
            return;
        }

        let mut sink = CollectSink::default();
        let summary = walk(dir.path(), &matcher(&["mp3"]), 128, &mut sink).unwrap();
        drop(lock);

        assert_eq!(sink.sorted_names(), vec!["visible.mp3"]);
        assert_eq!(summary.records, 1);
        assert_eq!(summary.walk_errors, 1);
        assert_eq!(summary.dir_errors, 1);
        assert!(!summary.root_failed);
        assert_eq!(sink.errors.len(), 1);
        assert_eq!(sink.errors[0].0, Scope::Dir);
        assert_eq!(sink.errors[0].1, "locked");
    }

    #[cfg(windows)]
    #[test]
    fn symlinks_are_skipped_and_not_followed() {
        use std::os::windows::fs;

        let root = TempDir::new("symlink-root");
        let outside = TempDir::new("symlink-outside");
        let real_file = root.path().join("real.mp3");
        write_file(&real_file, b"real");
        let outside_file = outside.path().join("outside.mp3");
        write_file(&outside_file, b"outside");

        // Creating symlinks needs Developer Mode or elevation; skip the
        // fixture gracefully when it is not available.
        if let Err(error) = fs::symlink_file(&real_file, root.path().join("link.mp3")) {
            eprintln!("skip: cannot create a file symlink: {error}");
            return;
        }
        if let Err(error) = fs::symlink_dir(outside.path(), root.path().join("linked-dir")) {
            eprintln!("skip: cannot create a directory symlink: {error}");
            return;
        }

        let mut sink = CollectSink::default();
        let summary = walk(root.path(), &matcher(&["mp3"]), 128, &mut sink).unwrap();

        assert_eq!(sink.sorted_names(), vec!["real.mp3"]);
        assert_eq!(summary.records, 1);
        assert_eq!(summary.walk_errors, 0);
    }

    #[test]
    fn join_rel_uses_forward_slashes() {
        assert_eq!(join_rel("", "a.mp3"), "a.mp3");
        assert_eq!(join_rel("a", "b.mp3"), "a/b.mp3");
        assert_eq!(join_rel("a/b", "c"), "a/b/c");
    }
}
