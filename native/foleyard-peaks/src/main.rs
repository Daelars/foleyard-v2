//! `foleyard-peaks` binary: a long-lived NDJSON peaks worker.
//!
//! Startup writes exactly one header line, then each stdin line is one
//! `{"id":N,"method":"peaks","path":"..."}` request and produces exactly one
//! response line on stdout. stdin EOF exits 0; a broken stdout pipe exits 0
//! quietly. Diagnostics only ever go to stderr.
//!
//! Exit codes: `0` clean EOF/broken pipe, `1` fatal stdout I/O error, `2`
//! usage error.

use std::env;
use std::ffi::OsString;
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::path::Path;
use std::process;

use foleyard_peaks::{generate_peaks, guarded_reduce, Waveform, PROGRAM, PROTOCOL};
use serde::{Deserialize, Serialize};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const BUILD_ID: &str = include_str!(concat!(env!("OUT_DIR"), "/build_id.txt"));
const EXIT_IO: i32 = 1;
const EXIT_USAGE: i32 = 2;

const HELP: &str = "\
Usage: foleyard-peaks

  Long-lived NDJSON peaks worker. One header line is written to stdout at
  startup:

    {\"kind\":\"header\",\"protocol\":1,\"program\":\"foleyard-peaks\",\"version\":\"0.1.0\",\"buildId\":\"abc1234\"}

  Then one request per stdin line:

    {\"id\":1,\"method\":\"peaks\",\"path\":\"C:\\\\library\\\\file.wav\"}

  Every request produces exactly one response line:

    {\"id\":1,\"ok\":true,\"supported\":true,\"peaks\":[512 numbers]}
    {\"id\":1,\"ok\":true,\"supported\":false,\"peaks\":[512 zeros]}
    {\"id\":null,\"ok\":false,\"error\":\"invalid request\"}

  Unsupported, unreadable or missing files answer ok=true with
  supported=false and 512 zeros. stdin EOF exits 0.

  --version, -V  Print version, protocol and build id.
  --help, -h     Print this help.
";

#[derive(Deserialize)]
struct Request {
    id: Option<i64>,
    method: Option<String>,
    path: Option<String>,
}

#[derive(Serialize)]
struct PeaksResponse<'a> {
    id: Option<i64>,
    ok: bool,
    supported: bool,
    peaks: &'a [f64],
}

#[derive(Serialize)]
struct ErrorResponse<'a> {
    id: Option<i64>,
    ok: bool,
    error: &'a str,
}

fn main() {
    install_panic_hook();
    process::exit(run());
}

fn run() -> i32 {
    let mut args = env::args_os();
    let _program = args.next();
    let rest: Vec<OsString> = args.collect();
    match rest.as_slice() {
        [] => serve(),
        [flag] => {
            let flag = flag.to_string_lossy();
            match flag.as_ref() {
                "--version" | "-V" => write_stdout(&version_line()),
                "--help" | "-h" => write_stdout(HELP),
                _ => usage(&format!("unknown argument: {flag}")),
            }
        }
        // The shared sidecar transport passes the protocol explicitly; the
        // wire format is fixed, so only version 1 is accepted.
        [flag, protocol] if flag.to_string_lossy() == "--protocol" => {
            let requested = protocol.to_string_lossy();
            if requested.parse::<u32>().ok() == Some(PROTOCOL) {
                serve()
            } else {
                usage(&format!("unsupported protocol: {requested}"))
            }
        }
        _ => usage("too many arguments"),
    }
}

fn serve() -> i32 {
    let stdout = io::stdout();
    let mut out = BufWriter::new(stdout.lock());
    if let Err(error) = write_line(&mut out, &header_line()) {
        return stdout_failure(&error);
    }

    let stdin = io::stdin();
    let mut input = BufReader::new(stdin.lock());
    let mut line = Vec::new();
    loop {
        line.clear();
        match input.read_until(b'\n', &mut line) {
            Ok(0) => return 0,
            Ok(_) => {}
            Err(error) => {
                // A read error means the pipe is gone; do not keep a worker
                // alive for a parent that cannot talk to it.
                if is_broken_pipe(&error) {
                    return 0;
                }
                let _ = writeln!(io::stderr().lock(), "{PROGRAM}: stdin: {error}");
                return EXIT_IO;
            }
        }
        let text = String::from_utf8_lossy(&line);
        let response = handle_line(&text);
        if let Err(error) = write_line(&mut out, &response) {
            return stdout_failure(&error);
        }
    }
}

fn header_line() -> String {
    // Every field is a compile-time constant or sanitized by build.rs, so no
    // escaping is needed and this line cannot fail to serialize.
    format!(
        "{{\"kind\":\"header\",\"protocol\":{PROTOCOL},\"program\":\"{PROGRAM}\",\"version\":\"{VERSION}\",\"buildId\":\"{}\"}}",
        build_id()
    )
}

fn handle_line(line: &str) -> String {
    let request: Request = match serde_json::from_str(line) {
        Ok(request) => request,
        Err(_) => return error_line(None, "invalid request"),
    };
    let Some(id) = request.id else {
        return error_line(None, "missing id");
    };
    let Some(method) = request.method.as_deref() else {
        return error_line(Some(id), "missing method");
    };
    if method != "peaks" {
        return error_line(Some(id), "unknown method");
    }
    let Some(path) = request.path.as_deref().filter(|path| !path.is_empty()) else {
        return error_line(Some(id), "missing path");
    };

    let waveform = match guarded_reduce(|| generate_peaks(Path::new(path))) {
        Some(waveform) => waveform,
        None => {
            let _ = writeln!(
                io::stderr().lock(),
                "{PROGRAM}: request {id} panicked while reducing {path}; returning neutral peaks"
            );
            Waveform::neutral()
        }
    };
    match serde_json::to_string(&PeaksResponse {
        id: Some(id),
        ok: true,
        supported: waveform.supported,
        peaks: &waveform.peaks[..],
    }) {
        Ok(response) => response,
        Err(_) => error_line(Some(id), "encode failed"),
    }
}

fn error_line(id: Option<i64>, error: &str) -> String {
    serde_json::to_string(&ErrorResponse {
        id,
        ok: false,
        error,
    })
    .unwrap_or_else(|_| String::from("{\"id\":null,\"ok\":false,\"error\":\"encode failed\"}"))
}

fn version_line() -> String {
    format!(
        "{PROGRAM} {VERSION} (protocol {PROTOCOL}, build {})\n",
        build_id()
    )
}

fn build_id() -> &'static str {
    BUILD_ID.trim()
}

fn usage(message: &str) -> i32 {
    let _ = writeln!(
        io::stderr().lock(),
        "{PROGRAM}: {message}\nTry '{PROGRAM} --help'."
    );
    EXIT_USAGE
}

fn write_stdout(text: &str) -> i32 {
    let stdout = io::stdout();
    let mut handle = stdout.lock();
    match handle
        .write_all(text.as_bytes())
        .and_then(|()| handle.flush())
    {
        Ok(()) => 0,
        Err(error) => stdout_failure(&error),
    }
}

fn stdout_failure(error: &io::Error) -> i32 {
    if is_broken_pipe(error) {
        return 0;
    }
    let _ = writeln!(io::stderr().lock(), "{PROGRAM}: stdout: {error}");
    EXIT_IO
}

fn is_broken_pipe(error: &io::Error) -> bool {
    if error.kind() == io::ErrorKind::BrokenPipe {
        return true;
    }
    #[cfg(windows)]
    {
        // ERROR_BROKEN_PIPE / ERROR_NO_DATA.
        matches!(error.raw_os_error(), Some(109) | Some(232))
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// A panic must never take the worker down: `catch_unwind` around the
/// reduction turns it into one neutral response. The hook only logs, so a
/// panic while a request is in flight still leaves a diagnostic on stderr.
fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let _ = writeln!(io::stderr().lock(), "{PROGRAM} panic: {info}");
    }));
}

fn write_line(out: &mut impl Write, line: &str) -> io::Result<()> {
    out.write_all(line.as_bytes())?;
    out.write_all(b"\n")?;
    out.flush()
}
