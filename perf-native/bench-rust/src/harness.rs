use std::error::Error;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::Serialize;

use crate::sys;
use crate::util;
use crate::util::MachineInfo;

pub type Res<T> = Result<T, Box<dyn Error>>;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Machine {
    pub os: String,
    pub arch: String,
    pub cpu: String,
    pub runtime: String,
}

impl From<MachineInfo> for Machine {
    fn from(info: MachineInfo) -> Self {
        Machine {
            os: info.os,
            arch: info.arch,
            cpu: info.cpu,
            runtime: info.runtime,
        }
    }
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct FixtureInfo {
    pub path: String,
    pub files: u64,
    pub bytes: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub ms: f64,
    pub cpu_ms: f64,
    #[serde(rename = "rssMiB")]
    pub rss_mib: u64,
}

/// What one benchmark run produced.
pub struct RunResult {
    pub output_hash: String,
    pub checksum: String,
    /// `(phase, milliseconds)` pairs, e.g. `("insert", 1234.5)`.
    pub phases: Vec<(String, f64)>,
}

pub struct Measurement {
    pub samples: Vec<Sample>,
    pub phases: Vec<(String, f64)>,
    pub note_prefix: String,
    pub output_hash: String,
    pub checksum: String,
}

/// Run `warmup` unmeasured passes, then `runs` measured passes.
///
/// A run is rejected (and the benchmark marked failed) when it returns a
/// different `outputHash` than another run: that means the workload is not
/// deterministic.
pub fn measure<F>(runs: usize, warmup: usize, note_prefix: &str, mut step: F) -> Res<Measurement>
where
    F: FnMut() -> Res<RunResult>,
{
    for _ in 0..warmup {
        step()?;
    }

    let runs = runs.max(1);
    let mut samples = Vec::with_capacity(runs);
    let mut hashes: Vec<String> = Vec::with_capacity(runs);
    let mut phase_values: Vec<(String, Vec<f64>)> = Vec::new();
    let mut checksum = String::new();

    for _ in 0..runs {
        let before = sys::read();
        let start = Instant::now();
        let result = step()?;
        let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
        let after = sys::read();

        samples.push(Sample {
            ms: util::round3(elapsed_ms),
            cpu_ms: util::round3((after.cpu_ms - before.cpu_ms).max(0.0)),
            rss_mib: after.rss_mib.round() as u64,
        });

        if let Some(first) = hashes.first() {
            if *first != result.output_hash {
                return Err(format!(
                    "outputHash differs between runs: {} vs {}",
                    first, result.output_hash
                )
                .into());
            }
        }
        hashes.push(result.output_hash);
        checksum = result.checksum;
        for (name, value) in result.phases {
            match phase_values.iter_mut().find(|(key, _)| *key == name) {
                Some((_, values)) => values.push(value),
                None => phase_values.push((name, vec![value])),
            }
        }
    }

    let phases = phase_values
        .into_iter()
        .map(|(name, mut values)| {
            let value = util::median(&mut values);
            (name, value)
        })
        .collect();

    Ok(Measurement {
        samples,
        phases,
        note_prefix: note_prefix.to_string(),
        output_hash: hashes.pop().unwrap_or_default(),
        checksum,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub benchmark: String,
    pub language: String,
    pub implementation: String,
    pub run_at: String,
    pub machine: Machine,
    pub fixture: FixtureInfo,
    pub warmup: usize,
    pub runs: Vec<Sample>,
    pub median_ms: f64,
    pub p95_ms: f64,
    pub output_hash: Option<String>,
    pub checksum: Option<String>,
    pub notes: Vec<String>,
    pub error: Option<String>,
}

impl Report {
    pub fn new(benchmark: &str, machine: Machine, run_at: String, warmup: usize) -> Self {
        Report {
            benchmark: benchmark.to_string(),
            language: "rust".to_string(),
            implementation: format!("bench-rust {}", env!("CARGO_PKG_VERSION")),
            run_at,
            machine,
            fixture: FixtureInfo::default(),
            warmup,
            runs: Vec::new(),
            median_ms: 0.0,
            p95_ms: 0.0,
            output_hash: None,
            checksum: None,
            notes: Vec::new(),
            error: None,
        }
    }

    pub fn apply(&mut self, fixture: FixtureInfo, measurement: Measurement, notes: Vec<String>) {
        let mut times: Vec<f64> = measurement.samples.iter().map(|sample| sample.ms).collect();
        let sorted = util::sorted_copy(&times);
        self.fixture = fixture;
        self.median_ms = util::round3(util::median(&mut times));
        self.p95_ms = util::round3(util::percentile_sorted(&sorted, 95.0));
        self.runs = measurement.samples;
        self.output_hash = Some(measurement.output_hash);
        self.checksum = Some(measurement.checksum);
        self.notes = measurement
            .phases
            .iter()
            .map(|(name, ms)| format!("{}:{}={:.3}", measurement.note_prefix, name, ms))
            .collect();
        self.notes.extend(notes);
    }
}

/// Write the result file and an append-only history copy.
pub fn write_result(out: &Path, report: &Report) -> io::Result<()> {
    if let Some(parent) = out.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    let text = serde_json::to_string_pretty(report).map_err(io::Error::other)?;
    fs::write(out, format!("{text}\n"))?;

    if let Some(results_dir) = out.parent() {
        if let Some(root) = results_dir.parent() {
            let history = root.join("history");
            if fs::create_dir_all(&history).is_ok() {
                let stamp = report.run_at.replace(':', "-");
                let name = format!("{}-rust-{}.json", stamp, report.benchmark);
                let _ = fs::write(history.join(PathBuf::from(name)), format!("{text}\n"));
            }
        }
    }
    Ok(())
}
