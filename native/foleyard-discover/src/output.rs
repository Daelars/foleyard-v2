//! Wire output: the JSON header, `R`/`S`/`E` records and the final `Z`.
//!
//! `StreamSink` writes through a `BufWriter` and flushes periodically (and
//! before `Z`) so the parent sees batches while the walk is still running.
//! `SortedSink` buffers records for `--order sorted`, a test-only mode.

use std::fmt::Write as _;
use std::io::{self, BufWriter, Write};

use serde::Serialize;

use crate::escape;
use crate::order::utf16_cmp;
use crate::walk::{Scope, Summary};

/// Flush at most this many bytes after the last flush. A pipe write of this
/// size is cheap and keeps the first batch arriving promptly.
pub const FLUSH_THRESHOLD: usize = 64 * 1024;
const BUFFER_CAPACITY: usize = 256 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Header<'a> {
    pub kind: &'static str,
    pub protocol: u32,
    pub program: &'static str,
    pub version: &'a str,
    pub build_id: &'a str,
    pub root: &'a str,
    pub order: &'a str,
    pub max_depth: u32,
}

pub fn header_json(header: &Header<'_>) -> String {
    serde_json::to_string(header).expect("header serialization cannot fail")
}

pub trait Sink {
    fn file(&mut self, rel: &str, size: u64, mtime_ms: i64) -> io::Result<()>;
    fn stat_error(&mut self, rel: &str, code: &str) -> io::Result<()>;
    fn walk_error(&mut self, scope: Scope, rel: &str, code: &str, message: &str) -> io::Result<()>;
    /// Writes any buffered records, then the final `Z` line.
    fn finish(&mut self, summary: &Summary) -> io::Result<()>;
}

pub struct StreamSink<W: Write> {
    writer: BufWriter<W>,
    line: String,
    since_flush: usize,
}

impl<W: Write> StreamSink<W> {
    pub fn new(writer: W) -> Self {
        Self {
            writer: BufWriter::with_capacity(BUFFER_CAPACITY, writer),
            line: String::with_capacity(512),
            since_flush: 0,
        }
    }

    pub fn write_header(&mut self, json: &str) -> io::Result<()> {
        self.line.clear();
        self.line.push_str(json);
        self.emit()?;
        self.flush()
    }

    pub fn flush(&mut self) -> io::Result<()> {
        self.writer.flush()?;
        self.since_flush = 0;
        Ok(())
    }

    fn emit(&mut self) -> io::Result<()> {
        self.writer.write_all(self.line.as_bytes())?;
        self.writer.write_all(b"\n")?;
        self.since_flush += self.line.len() + 1;
        if self.since_flush >= FLUSH_THRESHOLD {
            self.flush()?;
        }
        Ok(())
    }
}

impl<W: Write> Sink for StreamSink<W> {
    fn file(&mut self, rel: &str, size: u64, mtime_ms: i64) -> io::Result<()> {
        self.line.clear();
        self.line.push_str("R\t");
        escape::escape_into(rel, &mut self.line);
        let _ = write!(self.line, "\t{size}\t{mtime_ms}");
        self.emit()
    }

    fn stat_error(&mut self, rel: &str, code: &str) -> io::Result<()> {
        self.line.clear();
        self.line.push_str("S\t");
        escape::escape_into(rel, &mut self.line);
        let _ = write!(self.line, "\t{code}");
        self.emit()
    }

    fn walk_error(&mut self, scope: Scope, rel: &str, code: &str, message: &str) -> io::Result<()> {
        self.line.clear();
        self.line.push_str("E\t");
        self.line.push_str(scope.as_str());
        let _ = write!(self.line, "\t{code}\t");
        escape::escape_into(rel, &mut self.line);
        self.line.push('\t');
        escape::escape_into(message, &mut self.line);
        self.emit()
    }

    fn finish(&mut self, summary: &Summary) -> io::Result<()> {
        // Flush pending records before the terminal line, as the protocol
        // requires, then write and flush `Z`.
        self.flush()?;
        self.line.clear();
        let _ = write!(
            self.line,
            "Z\t{}\t{}\t{}\t{}\t{}\t{}",
            summary.status(),
            summary.records,
            summary.stat_errors,
            summary.walk_errors,
            summary.dir_errors,
            u8::from(summary.truncated)
        );
        self.emit()?;
        self.flush()
    }
}

enum Buffered {
    File {
        rel: String,
        size: u64,
        mtime_ms: i64,
        tie: u64,
    },
    Stat {
        rel: String,
        code: String,
        tie: u64,
    },
}

impl Buffered {
    fn rel(&self) -> &str {
        match self {
            Buffered::File { rel, .. } | Buffered::Stat { rel, .. } => rel,
        }
    }

    fn tie(&self) -> u64 {
        match self {
            Buffered::File { tie, .. } | Buffered::Stat { tie, .. } => *tie,
        }
    }
}

/// `--order sorted`: buffers records and writes them ordered by UTF-16 code
/// units. `E` lines are diagnostics and stay in walk order.
pub struct SortedSink<W: Write> {
    inner: StreamSink<W>,
    pending: Vec<Buffered>,
    next_tie: u64,
}

impl<W: Write> SortedSink<W> {
    pub fn new(inner: StreamSink<W>) -> Self {
        Self {
            inner,
            pending: Vec::new(),
            next_tie: 0,
        }
    }

    fn tie(&mut self) -> u64 {
        let tie = self.next_tie;
        self.next_tie += 1;
        tie
    }
}

impl<W: Write> Sink for SortedSink<W> {
    fn file(&mut self, rel: &str, size: u64, mtime_ms: i64) -> io::Result<()> {
        let tie = self.tie();
        self.pending.push(Buffered::File {
            rel: rel.to_owned(),
            size,
            mtime_ms,
            tie,
        });
        Ok(())
    }

    fn stat_error(&mut self, rel: &str, code: &str) -> io::Result<()> {
        let tie = self.tie();
        self.pending.push(Buffered::Stat {
            rel: rel.to_owned(),
            code: code.to_owned(),
            tie,
        });
        Ok(())
    }

    fn walk_error(&mut self, scope: Scope, rel: &str, code: &str, message: &str) -> io::Result<()> {
        self.inner.walk_error(scope, rel, code, message)
    }

    fn finish(&mut self, summary: &Summary) -> io::Result<()> {
        self.pending.sort_by(|left, right| {
            utf16_cmp(left.rel(), right.rel()).then_with(|| left.tie().cmp(&right.tie()))
        });
        for record in std::mem::take(&mut self.pending) {
            match record {
                Buffered::File {
                    rel,
                    size,
                    mtime_ms,
                    ..
                } => self.inner.file(&rel, size, mtime_ms)?,
                Buffered::Stat { rel, code, .. } => self.inner.stat_error(&rel, &code)?,
            }
        }
        self.inner.finish(summary)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn header_matches_the_protocol_example() {
        let header = Header {
            kind: "header",
            protocol: 1,
            program: "foleyard-discover",
            version: "0.1.0",
            build_id: "abc1234",
            root: r"C:\Music",
            order: "walk",
            max_depth: 128,
        };
        assert_eq!(
            header_json(&header),
            r#"{"kind":"header","protocol":1,"program":"foleyard-discover","version":"0.1.0","buildId":"abc1234","root":"C:\\Music","order":"walk","maxDepth":128}"#
        );
    }

    #[test]
    fn writes_records_and_the_summary_line() {
        let mut buffer = Vec::new();
        {
            let mut sink = StreamSink::new(&mut buffer);
            sink.file("dir/a\tb.mp3", 42, -7).unwrap();
            sink.stat_error("dir/locked.mp3", "EACCES").unwrap();
            sink.walk_error(Scope::Dir, "dir/sub", "EACCES", "Access denied.\nnext")
                .unwrap();
            let summary = Summary {
                records: 1,
                stat_errors: 1,
                walk_errors: 1,
                dir_errors: 1,
                truncated: false,
                root_failed: false,
            };
            sink.finish(&summary).unwrap();
        }
        let text = String::from_utf8(buffer).expect("utf-8 output");
        assert_eq!(
            text,
            "R\tdir/a%09b.mp3\t42\t-7\n\
             S\tdir/locked.mp3\tEACCES\n\
             E\tdir\tEACCES\tdir/sub\tAccess denied.%0Anext\n\
             Z\tpartial\t1\t1\t1\t1\t0\n"
        );
    }

    #[test]
    fn root_failure_summary_flags_failed() {
        let mut buffer = Vec::new();
        {
            let mut sink = StreamSink::new(&mut buffer);
            sink.walk_error(Scope::Root, "", "ENOENT", "not found")
                .unwrap();
            sink.finish(&Summary {
                walk_errors: 1,
                dir_errors: 1,
                root_failed: true,
                ..Summary::default()
            })
            .unwrap();
        }
        let text = String::from_utf8(buffer).expect("utf-8 output");
        assert_eq!(
            text,
            "E\troot\tENOENT\t\tnot found\nZ\tfailed\t0\t0\t1\t1\t0\n"
        );
    }

    #[test]
    fn truncated_flag_is_written_as_one() {
        let mut buffer = Vec::new();
        {
            let mut sink = StreamSink::new(&mut buffer);
            sink.finish(&Summary {
                walk_errors: 120,
                dir_errors: 120,
                truncated: true,
                ..Summary::default()
            })
            .unwrap();
        }
        let text = String::from_utf8(buffer).expect("utf-8 output");
        assert_eq!(text, "Z\tpartial\t0\t0\t120\t120\t1\n");
    }

    #[test]
    fn sorted_sink_orders_by_utf16_code_units() {
        let mut buffer = Vec::new();
        {
            let mut sink = SortedSink::new(StreamSink::new(&mut buffer));
            sink.file("\u{E000}.mp3", 1, 0).unwrap();
            sink.file("a.mp3", 2, 0).unwrap();
            sink.file("\u{10000}.mp3", 3, 0).unwrap();
            sink.finish(&Summary {
                records: 3,
                ..Summary::default()
            })
            .unwrap();
        }
        let text = String::from_utf8(buffer).expect("utf-8 output");
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(
            lines,
            vec![
                "R\ta.mp3\t2\t0",
                "R\t\u{10000}.mp3\t3\t0",
                "R\t\u{E000}.mp3\t1\t0",
                "Z\tok\t3\t0\t0\t0\t0",
            ]
        );
    }

    #[test]
    fn sorted_sink_keeps_walk_errors_in_walk_order() {
        let mut buffer = Vec::new();
        {
            let mut sink = SortedSink::new(StreamSink::new(&mut buffer));
            sink.walk_error(Scope::Dir, "z", "EACCES", "z first")
                .unwrap();
            sink.file("b.mp3", 1, 0).unwrap();
            sink.file("a.mp3", 1, 0).unwrap();
            sink.walk_error(Scope::Dir, "a", "EACCES", "a second")
                .unwrap();
            sink.finish(&Summary {
                records: 2,
                walk_errors: 2,
                dir_errors: 2,
                ..Summary::default()
            })
            .unwrap();
        }
        let text = String::from_utf8(buffer).expect("utf-8 output");
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(
            lines,
            vec![
                "E\tdir\tEACCES\tz\tz first",
                "E\tdir\tEACCES\ta\ta second",
                "R\ta.mp3\t1\t0",
                "R\tb.mp3\t1\t0",
                "Z\tpartial\t2\t0\t2\t2\t0",
            ]
        );
    }
}
