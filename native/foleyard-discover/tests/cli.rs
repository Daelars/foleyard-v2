//! Process-level tests: header, exit codes, liveness and the `Z` summary.
//!
//! These spawn the real binary and keep stdin open (like the Node adapter
//! does), then close it once `Z` arrived. Every read has a deadline so a
//! regression cannot hang the suite.

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

const BIN: &str = env!("CARGO_BIN_EXE_foleyard-discover");
const TIMEOUT: Duration = Duration::from_secs(30);

fn read_until_summary(mut child: Child) -> (Vec<String>, ExitStatus) {
    let stdout = child.stdout.take().expect("piped stdout");
    let (sender, receiver) = mpsc::channel();
    let reader = thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            let is_summary = line.starts_with('Z');
            if sender.send(line).is_err() || is_summary {
                break;
            }
        }
    });

    let mut lines = Vec::new();
    let deadline = Instant::now() + TIMEOUT;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            let _ = child.kill();
            panic!("sidecar did not reach Z in time: {lines:?}");
        }
        match receiver.recv_timeout(remaining) {
            Ok(line) => {
                let done = line.starts_with('Z');
                lines.push(line);
                if done {
                    break;
                }
            }
            Err(error) => {
                let _ = child.kill();
                panic!("sidecar output ended early ({error}): {lines:?}");
            }
        }
    }

    // EOF is the parent-gone signal. The process must exit through it.
    drop(child.stdin.take());
    let deadline = Instant::now() + TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                reader.join().expect("reader thread");
                return (lines, status);
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                panic!("sidecar did not exit after stdin EOF");
            }
        }
    }
}

struct TempDir {
    path: std::path::PathBuf,
}

impl TempDir {
    fn new(label: &str) -> Self {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock after epoch")
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "foleyard-discover-cli-{label}-{}-{unique}",
            std::process::id()
        ));
        std::fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

#[test]
fn version_reports_protocol_and_build_id() {
    let output = Command::new(BIN)
        .arg("--version")
        .stdin(Stdio::null())
        .output()
        .expect("run --version");
    assert!(output.status.success());
    let text = String::from_utf8(output.stdout).expect("utf-8 version");
    assert!(text.starts_with("foleyard-discover 0.1.0 "), "{text}");
    assert!(text.contains("protocol 1"), "{text}");
    assert!(text.contains("build "), "{text}");
    assert!(output.stderr.is_empty());
}

#[test]
fn usage_error_exits_two_without_a_header() {
    let output = Command::new(BIN)
        .args([
            "--protocol",
            "2",
            "--root",
            r"C:\music",
            "--extensions",
            "mp3",
        ])
        .stdin(Stdio::null())
        .output()
        .expect("run bad protocol");
    assert_eq!(output.status.code(), Some(2));
    assert!(output.stdout.is_empty());
    assert!(!output.stderr.is_empty());
}

#[test]
fn streams_header_records_and_summary_then_exits_on_stdin_eof() {
    let dir = TempDir::new("walk");
    std::fs::write(dir.path.join("a.mp3"), b"abc").expect("write fixture");

    let child = Command::new(BIN)
        .args([
            "--protocol",
            "1",
            "--root",
            dir.path.to_str().expect("utf-8 temp path"),
            "--extensions",
            "mp3",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn sidecar");

    let (lines, status) = read_until_summary(child);
    assert_eq!(status.code(), Some(0));
    assert_eq!(lines.len(), 3, "{lines:?}");
    assert!(
        lines[0].starts_with(r#"{"kind":"header","protocol":1,"program":"foleyard-discover","#),
        "{}",
        lines[0]
    );
    assert!(lines[0].contains(r#""order":"walk""#), "{}", lines[0]);
    assert!(lines[1].starts_with("R\ta.mp3\t3\t"), "{}", lines[1]);
    assert_eq!(lines[2], "Z\tok\t1\t0\t0\t0\t0");
}

#[test]
fn missing_root_is_a_failed_summary_with_exit_zero() {
    let dir = TempDir::new("missing");
    let missing = dir.path.join("does-not-exist");

    let child = Command::new(BIN)
        .args([
            "--protocol",
            "1",
            "--root",
            missing.to_str().expect("utf-8 temp path"),
            "--extensions",
            "mp3",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn sidecar");

    let (lines, status) = read_until_summary(child);
    assert_eq!(status.code(), Some(0));
    assert_eq!(lines.len(), 3, "{lines:?}");
    assert!(lines[1].starts_with("E\troot\t"), "{}", lines[1]);
    assert_eq!(lines[2], "Z\tfailed\t0\t0\t1\t1\t0");
}
