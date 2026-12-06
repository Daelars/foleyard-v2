//! `foleyard-discover` binary: wires the protocol crate to a process.
//!
//! Exit codes: `0` protocol completed (including `Z status=failed` and a quiet
//! broken-pipe exit), `2` usage or unsupported arguments, `70` fatal failure
//! after startup or a panic. See `PROTOCOL.md`.

use std::env;
use std::io::{self, Write};
use std::process;

use foleyard_discover::args::{self, Command, Order};
use foleyard_discover::ext::ExtensionMatcher;
use foleyard_discover::output::{header_json, Header, Sink, SortedSink, StreamSink};
use foleyard_discover::walk;

const PROGRAM: &str = "foleyard-discover";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const BUILD_ID: &str = include_str!(concat!(env!("OUT_DIR"), "/build_id.txt"));
const EXIT_USAGE: i32 = 2;
const EXIT_FATAL: i32 = 70;

const HELP: &str = "\
Usage: foleyard-discover --protocol 1 --root <ABSOLUTE_ROOT> \
[--max-depth <N>] --extensions <list> [--order walk|sorted]

  --protocol <N>      Protocol version; only 1 is supported (required).
  --root <PATH>       Already-normalized absolute library root (required).
  --max-depth <N>     Maximum directory depth; defaults to 128.
  --extensions <list> Comma-separated lowercase audio extensions, no dots
                      (required). Pass the caller's real list.
  --order <mode>      walk (default) or sorted (tests only).
  --version, -V       Print version, protocol and build id.
  --help, -h          Print this help.

stdout carries protocol lines only. stdin EOF means the parent is gone and the
process exits immediately.
";

fn main() {
    install_panic_hook();
    let exit_code = match run() {
        Ok(()) => 0,
        Err(Failure::Usage(message)) => {
            let _ = writeln!(io::stderr().lock(), "{PROGRAM}: {message}");
            EXIT_USAGE
        }
        Err(Failure::Io(error)) => {
            if is_broken_pipe(&error) {
                0
            } else {
                let _ = writeln!(io::stderr().lock(), "{PROGRAM}: {error}");
                EXIT_FATAL
            }
        }
    };
    process::exit(exit_code);
}

fn run() -> Result<(), Failure> {
    let mut raw = env::args_os();
    let _program = raw.next();
    match args::parse(raw).map_err(Failure::Usage)? {
        Command::Version => write_stdout(&version_line()),
        Command::Help => write_stdout(HELP),
        Command::Run(options) => run_scan(options),
    }
}

fn run_scan(options: args::Args) -> Result<(), Failure> {
    spawn_liveness_thread();

    let matcher = ExtensionMatcher::new(&options.extensions);
    let root_display = options.root.to_string_lossy();
    let header = Header {
        kind: "header",
        protocol: args::PROTOCOL,
        program: PROGRAM,
        version: VERSION,
        build_id: build_id(),
        root: &root_display,
        order: options.order.as_str(),
        max_depth: options.max_depth,
    };

    let stdout = io::stdout();
    let mut stream = StreamSink::new(stdout.lock());
    stream.write_header(&header_json(&header))?;

    let mut sink: Box<dyn Sink> = match options.order {
        Order::Walk => Box::new(stream),
        Order::Sorted => Box::new(SortedSink::new(stream)),
    };

    let summary = walk::walk(&options.root, &matcher, options.max_depth, sink.as_mut())?;
    sink.finish(&summary)?;
    Ok(())
}

fn version_line() -> String {
    format!(
        "{PROGRAM} {VERSION} (protocol {}, build {})\n",
        args::PROTOCOL,
        build_id()
    )
}

fn build_id() -> &'static str {
    BUILD_ID.trim()
}

fn write_stdout(text: &str) -> Result<(), Failure> {
    let stdout = io::stdout();
    let mut handle = stdout.lock();
    match handle
        .write_all(text.as_bytes())
        .and_then(|()| handle.flush())
    {
        Ok(()) => Ok(()),
        Err(error) if is_broken_pipe(&error) => Ok(()),
        Err(error) => Err(Failure::Io(error)),
    }
}

/// The parent keeps stdin open as a liveness channel; EOF means it is gone and
/// filesystem work must stop immediately (no orphan scan process).
fn spawn_liveness_thread() {
    let _ = std::thread::Builder::new()
        .name(String::from("stdin-liveness"))
        .spawn(|| {
            let mut stdin = io::stdin().lock();
            let mut buffer = [0_u8; 256];
            loop {
                match io::Read::read(&mut stdin, &mut buffer) {
                    Ok(0) | Err(_) => process::exit(0),
                    Ok(_) => {}
                }
            }
        });
}

/// A panic leaves a truncated stream (no `Z`), so the parent discards it and
/// falls back. Exiting here bypasses `panic = "abort"`'s abort code and keeps
/// the diagnostic on stderr.
fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let _ = writeln!(io::stderr().lock(), "{PROGRAM} panic: {info}");
        process::exit(EXIT_FATAL);
    }));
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

enum Failure {
    Usage(String),
    Io(io::Error),
}

impl From<io::Error> for Failure {
    fn from(error: io::Error) -> Self {
        Failure::Io(error)
    }
}
