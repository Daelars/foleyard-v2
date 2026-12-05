//! Process-level tests: one header, one response per request, clean exit.
//!
//! These spawn the real binary, send requests over stdin, close stdin (the
//! worker's EOF signal) and check every response line. Reads have a deadline so
//! a regression cannot hang the suite.

use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use serde_json::Value;

const BIN: &str = env!("CARGO_BIN_EXE_foleyard-peaks");
const TIMEOUT: Duration = Duration::from_secs(30);

struct TempWav {
    path: PathBuf,
}

impl TempWav {
    fn new(label: &str, bytes: &[u8]) -> Self {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock after epoch")
            .as_nanos();
        let path = env::temp_dir().join(format!(
            "foleyard-peaks-cli-{label}-{}-{unique}.wav",
            std::process::id()
        ));
        fs::write(&path, bytes).expect("write fixture");
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempWav {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Minimal 16-bit mono WAV with two frames: -1.0 then +1.0 (well, 32767).
fn fixture() -> Vec<u8> {
    let mut data = Vec::new();
    data.extend_from_slice(&i16::MIN.to_le_bytes());
    data.extend_from_slice(&i16::MAX.to_le_bytes());
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"RIFF");
    let riff_size = 4 + 8 + 16 + 8 + data.len();
    bytes.extend_from_slice(&(riff_size as u32).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16_u32.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes());
    bytes.extend_from_slice(&48_000_u32.to_le_bytes());
    bytes.extend_from_slice(&96_000_u32.to_le_bytes());
    bytes.extend_from_slice(&2_u16.to_le_bytes());
    bytes.extend_from_slice(&16_u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&(data.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&data);
    bytes
}

fn wait_for_exit(child: &mut Child) -> std::process::ExitStatus {
    let deadline = Instant::now() + TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                panic!("worker did not exit after stdin EOF");
            }
        }
    }
}

#[test]
fn two_requests_get_one_response_each_and_clean_exit() {
    let wav = TempWav::new("two-requests", &fixture());
    let mut child = Command::new(BIN)
        .arg("--protocol")
        .arg("1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn worker");

    let stdout = child.stdout.take().expect("piped stdout");
    let (sender, receiver) = mpsc::channel();
    let reader = thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            if sender.send(line).is_err() {
                break;
            }
        }
    });

    let mut stdin = child.stdin.take().expect("piped stdin");
    let valid = serde_json::json!({
        "id": 1,
        "method": "peaks",
        "path": wav.path().to_string_lossy(),
    });
    writeln!(stdin, "{valid}").expect("write valid request");
    let unknown = r#"{"id":2,"method":"loudness","path":"x.wav"}"#;
    writeln!(stdin, "{unknown}").expect("write unknown-method request");
    writeln!(stdin, "not json").expect("write invalid request");
    drop(stdin);

    let mut lines = Vec::new();
    let deadline = Instant::now() + TIMEOUT;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match receiver.recv_timeout(remaining) {
            Ok(line) => lines.push(line),
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let _ = child.kill();
                panic!("worker did not close stdout in time: {lines:?}");
            }
        }
    }

    let status = wait_for_exit(&mut child);
    reader.join().expect("reader thread");
    assert!(status.success(), "worker exited with {status}");
    assert_eq!(lines.len(), 4, "expected header + 3 responses: {lines:?}");

    let header: Value = serde_json::from_str(&lines[0]).expect("header is JSON");
    assert_eq!(header["kind"], "header");
    assert_eq!(header["protocol"], 1);
    assert_eq!(header["program"], "foleyard-peaks");
    assert!(header["version"].is_string());
    assert!(header["buildId"].is_string());

    let peaks: Value = serde_json::from_str(&lines[1]).expect("response is JSON");
    assert_eq!(peaks["id"], 1);
    assert_eq!(peaks["ok"], true);
    assert_eq!(peaks["supported"], true);
    assert_eq!(peaks["peaks"].as_array().map(Vec::len), Some(512));
    assert_eq!(peaks["peaks"][0], 1.0);

    let unknown: Value = serde_json::from_str(&lines[2]).expect("response is JSON");
    assert_eq!(unknown["id"], 2);
    assert_eq!(unknown["ok"], false);
    assert!(unknown["error"].is_string());
    assert!(unknown.get("peaks").is_none());

    let invalid: Value = serde_json::from_str(&lines[3]).expect("response is JSON");
    assert!(invalid["id"].is_null());
    assert_eq!(invalid["ok"], false);
    assert!(invalid["error"].is_string());
}
