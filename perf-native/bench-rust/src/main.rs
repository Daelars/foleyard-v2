mod bench;
mod cli;
mod harness;
mod sys;
mod util;
mod walk;

use std::error::Error;

fn main() {
    let options = match cli::parse(std::env::args().skip(1).collect()) {
        Ok(options) => options,
        Err(message) => {
            eprintln!("{message}");
            std::process::exit(2);
        }
    };

    let code = match run(options) {
        Ok(code) => code,
        Err(error) => {
            eprintln!("error: {error}");
            1
        }
    };
    std::process::exit(code);
}

fn run(options: cli::Options) -> Result<i32, Box<dyn Error>> {
    let runs = options
        .runs
        .unwrap_or_else(|| bench::default_runs(&options.benchmark));
    let warmup = options.warmup.unwrap_or(1);

    let machine = util::machine_info();
    let run_at = util::iso_now();
    let mut report = harness::Report::new(
        &options.benchmark,
        machine.into(),
        run_at,
        warmup,
    );

    match bench::dispatch(&options.benchmark, &options.fixtures, runs, warmup) {
        Ok(outcome) => report.apply(outcome.fixture, outcome.measurement, outcome.notes),
        Err(error) => {
            report.error = Some(error.to_string());
            eprintln!("error: {error}");
        }
    }

    harness::write_result(&options.out, &report)?;
    Ok(if report.error.is_some() { 1 } else { 0 })
}
