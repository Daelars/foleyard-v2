//! Command-line parsing.
//!
//! `--root` is the only value that can be a non-UTF-8 OS string, so it is
//! parsed from `OsString` directly (`env::args_os`). Everything else is ASCII
//! protocol data and must be valid UTF-8.

use std::ffi::OsString;
use std::path::PathBuf;

pub const PROTOCOL: u32 = 1;
pub const DEFAULT_MAX_DEPTH: u32 = 128;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Order {
    Walk,
    Sorted,
}

impl Order {
    pub fn as_str(self) -> &'static str {
        match self {
            Order::Walk => "walk",
            Order::Sorted => "sorted",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Args {
    pub root: PathBuf,
    pub max_depth: u32,
    pub extensions: Vec<String>,
    pub order: Order,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    Run(Args),
    Version,
    Help,
}

/// Parses arguments after the program name.
pub fn parse<I>(arguments: I) -> Result<Command, String>
where
    I: IntoIterator<Item = OsString>,
{
    let mut arguments = arguments.into_iter();
    let mut root: Option<PathBuf> = None;
    let mut protocol: Option<u32> = None;
    let mut max_depth: Option<u32> = None;
    let mut extensions: Option<Vec<String>> = None;
    let mut order: Option<Order> = None;

    while let Some(argument) = arguments.next() {
        let text = argument.to_string_lossy().into_owned();
        if text == "--version" || text == "-V" {
            return Ok(Command::Version);
        }
        if text == "--help" || text == "-h" {
            return Ok(Command::Help);
        }

        let (key, inline) = match text.split_once('=') {
            Some((key, value)) if key.starts_with("--") => {
                (key.to_string(), Some(value.to_string()))
            }
            _ => (text, None),
        };

        match key.as_str() {
            "--protocol" => {
                let value = take_value(inline, &mut arguments, "--protocol")?;
                protocol = Some(
                    value
                        .parse()
                        .map_err(|_| format!("invalid --protocol value: {value}"))?,
                );
            }
            "--root" => {
                let value = match inline {
                    Some(value) => PathBuf::from(value),
                    None => PathBuf::from(next_argument(&mut arguments, "--root")?),
                };
                root = Some(value);
            }
            "--max-depth" => {
                let value = take_value(inline, &mut arguments, "--max-depth")?;
                max_depth = Some(
                    value
                        .parse()
                        .map_err(|_| format!("invalid --max-depth value: {value}"))?,
                );
            }
            "--extensions" => {
                let value = take_value(inline, &mut arguments, "--extensions")?;
                extensions = Some(normalize_extensions(&value));
            }
            "--order" => {
                let value = take_value(inline, &mut arguments, "--order")?;
                order = Some(match value.as_str() {
                    "walk" => Order::Walk,
                    "sorted" => Order::Sorted,
                    other => return Err(format!("invalid --order value: {other}")),
                });
            }
            other => return Err(format!("unknown argument: {other}")),
        }
    }

    let protocol = protocol.ok_or_else(|| String::from("missing --protocol"))?;
    if protocol != PROTOCOL {
        return Err(format!("unsupported protocol: {protocol}"));
    }

    let root = root.ok_or_else(|| String::from("missing --root"))?;
    if root.as_os_str().is_empty() {
        return Err(String::from("empty --root"));
    }

    let extensions = extensions.ok_or_else(|| String::from("missing --extensions"))?;

    Ok(Command::Run(Args {
        root,
        max_depth: max_depth.unwrap_or(DEFAULT_MAX_DEPTH),
        extensions,
        order: order.unwrap_or(Order::Walk),
    }))
}

fn next_argument<I>(arguments: &mut I, key: &str) -> Result<OsString, String>
where
    I: Iterator<Item = OsString>,
{
    arguments
        .next()
        .ok_or_else(|| format!("missing value for {key}"))
}

fn take_value<I>(inline: Option<String>, arguments: &mut I, key: &str) -> Result<String, String>
where
    I: Iterator<Item = OsString>,
{
    match inline {
        Some(value) => Ok(value),
        None => next_argument(arguments, key)?
            .into_string()
            .map_err(|_| format!("{key} must be valid UTF-8")),
    }
}

/// Mirrors Node's `createExtensionMatcher` normalization: one leading dot is
/// dropped and the value is ASCII-lowercased. Empty entries are dropped so a
/// stray comma cannot accidentally match a dotless name.
fn normalize_extensions(list: &str) -> Vec<String> {
    list.split(',')
        .filter_map(|raw| {
            let extension = raw.strip_prefix('.').unwrap_or(raw);
            if extension.is_empty() {
                None
            } else {
                Some(extension.to_ascii_lowercase())
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_str(arguments: &[&str]) -> Result<Command, String> {
        parse(arguments.iter().map(OsString::from))
    }

    #[test]
    fn parses_the_protocol_invocation() {
        let command = parse_str(&[
            "--protocol",
            "1",
            "--root",
            r"C:\Music",
            "--max-depth",
            "16",
            "--extensions",
            "mp3,wav,ogg,flac,aiff,m4a,aac",
            "--order",
            "sorted",
        ])
        .expect("valid invocation");
        let Command::Run(args) = command else {
            panic!("expected Run");
        };
        assert_eq!(args.root, PathBuf::from(r"C:\Music"));
        assert_eq!(args.max_depth, 16);
        assert_eq!(args.order, Order::Sorted);
        assert_eq!(
            args.extensions,
            vec!["mp3", "wav", "ogg", "flac", "aiff", "m4a", "aac"]
        );
    }

    #[test]
    fn defaults_max_depth_and_order() {
        let Command::Run(args) =
            parse_str(&["--protocol", "1", "--root", "/music", "--extensions", "mp3"])
                .expect("valid invocation")
        else {
            panic!("expected Run");
        };
        assert_eq!(args.max_depth, DEFAULT_MAX_DEPTH);
        assert_eq!(args.order, Order::Walk);
    }

    #[test]
    fn accepts_equals_form_and_normalizes_extensions() {
        let Command::Run(args) =
            parse_str(&["--protocol=1", "--root=/music", "--extensions=.MP3,,Wav"])
                .expect("valid invocation")
        else {
            panic!("expected Run");
        };
        assert_eq!(args.extensions, vec!["mp3", "wav"]);
    }

    #[test]
    fn version_and_help_short_circuit() {
        assert_eq!(parse_str(&["--version"]).unwrap(), Command::Version);
        assert_eq!(parse_str(&["-h"]).unwrap(), Command::Help);
    }

    #[test]
    fn rejects_bad_invocations() {
        assert!(parse_str(&[]).is_err());
        assert!(parse_str(&["--protocol", "2", "--root", "/m", "--extensions", "mp3"]).is_err());
        assert!(parse_str(&["--protocol", "1", "--extensions", "mp3"]).is_err());
        assert!(parse_str(&["--protocol", "1", "--root", "/m"]).is_err());
        assert!(parse_str(&[
            "--protocol",
            "1",
            "--root",
            "/m",
            "--extensions",
            "mp3",
            "--nope"
        ])
        .is_err());
        assert!(parse_str(&[
            "--protocol",
            "1",
            "--root",
            "/m",
            "--extensions",
            "mp3",
            "--order",
            "shuffled"
        ])
        .is_err());
    }

    #[test]
    fn missing_flag_value_is_an_error() {
        assert!(parse_str(&["--protocol"]).is_err());
        assert!(parse_str(&["--protocol", "1", "--root"]).is_err());
    }
}
