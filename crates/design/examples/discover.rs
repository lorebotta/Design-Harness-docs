//! Opt-in smoke test for the fixed, public metadata connectors. No stdin or project inputs.
//! cargo run -p design-harness-design --example discover -- --online
use std::process::ExitCode;
fn main() -> ExitCode {
    if std::env::args().skip(1).collect::<Vec<_>>() != ["--online"] {
        eprintln!(
            "Pass --online to query public discovery sources with a fixed, non-private test vocabulary."
        );
        return ExitCode::FAILURE;
    }
    let result = design_harness_design::discover_online_report("booking, portfolio");
    let ok = !result.sources.is_empty();
    if serde_json::to_writer_pretty(std::io::stdout(), &result).is_err() {
        return ExitCode::FAILURE;
    }
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
