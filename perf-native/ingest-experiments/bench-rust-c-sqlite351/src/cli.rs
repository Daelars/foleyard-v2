use std::path::PathBuf;

pub const BENCHMARKS: [&str; 5] = ["discover", "metadata", "peaks", "ingest", "browse"];

pub struct Options {
    pub benchmark: String,
    pub fixtures: PathBuf,
    pub out: PathBuf,
    pub runs: Option<usize>,
    pub warmup: Option<usize>,
}

pub fn usage() -> String {
    "usage: bench-rust <discover|metadata|peaks|ingest|browse> --fixtures <dir> --out <file.json> [--runs N] [--warmup N]".to_string()
}

pub fn parse(args: Vec<String>) -> Result<Options, String> {
    let mut positional: Vec<String> = Vec::new();
    let mut fixtures: Option<PathBuf> = None;
    let mut out: Option<PathBuf> = None;
    let mut runs: Option<usize> = None;
    let mut warmup: Option<usize> = None;

    let mut iter = args.into_iter();
    while let Some(arg) = iter.next() {
        // Accept both `--flag value` and `--flag=value`.
        let (flag, inline) = match arg.split_once('=') {
            Some((flag, value)) if flag.starts_with("--") => {
                (flag.to_string(), Some(value.to_string()))
            }
            _ => (arg.clone(), None),
        };
        let mut value = |name: &str| -> Result<String, String> {
            match inline.clone() {
                Some(value) => Ok(value),
                None => iter
                    .next()
                    .ok_or_else(|| format!("{name} requires a value")),
            }
        };
        match flag.as_str() {
            "--fixtures" => fixtures = Some(PathBuf::from(value("--fixtures")?)),
            "--out" => out = Some(PathBuf::from(value("--out")?)),
            "--runs" => {
                let raw = value("--runs")?;
                runs = Some(
                    raw.parse::<usize>()
                        .map_err(|err| format!("invalid --runs value {raw}: {err}"))?,
                );
            }
            "--warmup" => {
                let raw = value("--warmup")?;
                warmup = Some(
                    raw.parse::<usize>()
                        .map_err(|err| format!("invalid --warmup value {raw}: {err}"))?,
                );
            }
            "-h" | "--help" => return Err(usage()),
            other if other.starts_with('-') => {
                return Err(format!("unknown flag {other}\n{}", usage()));
            }
            other => positional.push(other.to_string()),
        }
    }

    if positional.is_empty() {
        return Err(usage());
    }
    let benchmark = positional[0].clone();
    if !BENCHMARKS.contains(&benchmark.as_str()) {
        return Err(format!(
            "unknown benchmark {benchmark}; expected one of {}\n{}",
            BENCHMARKS.join(", "),
            usage()
        ));
    }

    Ok(Options {
        benchmark,
        fixtures: fixtures.ok_or_else(|| format!("--fixtures is required\n{}", usage()))?,
        out: out.ok_or_else(|| format!("--out is required\n{}", usage()))?,
        runs,
        warmup,
    })
}
