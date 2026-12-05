pub mod browse;
pub mod discover;
pub mod ingest;
pub mod metadata;
pub mod peaks;

use std::path::Path;

use crate::harness::{FixtureInfo, Measurement, Res};

pub struct Outcome {
    pub fixture: FixtureInfo,
    pub measurement: Measurement,
    pub notes: Vec<String>,
}

pub fn default_runs(benchmark: &str) -> usize {
    if benchmark == "ingest" {
        3
    } else {
        5
    }
}

pub fn dispatch(
    benchmark: &str,
    fixtures: &Path,
    runs: usize,
    warmup: usize,
) -> Res<Outcome> {
    match benchmark {
        "discover" => discover::run(fixtures, runs, warmup),
        "metadata" => metadata::run(fixtures, runs, warmup),
        "peaks" => peaks::run(fixtures, runs, warmup),
        "ingest" => ingest::run(fixtures, runs, warmup),
        "browse" => browse::run(fixtures, runs, warmup),
        other => Err(format!("unknown benchmark {other}").into()),
    }
}
