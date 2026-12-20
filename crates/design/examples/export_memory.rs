//! Exercise the memory projection on caller-verified captures. Reads JSON on stdin,
//! emits JSON on stdout; no filesystem writes or network.
use design_harness_design::build_design_memory;
use std::{io::Read, process::ExitCode};
fn main() -> ExitCode {
    let run = || -> Result<(), String> {
        let mut input = Vec::new();
        std::io::stdin()
            .lock()
            .take(8 * 1024 * 1024 + 1)
            .read_to_end(&mut input)
            .map_err(|e| e.to_string())?;
        if input.len() > 8 * 1024 * 1024 {
            return Err("MEMORY_INPUT_TOO_LARGE".into());
        }
        let source = serde_json::from_slice(&input).map_err(|e| e.to_string())?;
        let package = build_design_memory(&source)?;
        serde_json::to_writer(std::io::stdout().lock(), &package).map_err(|e| e.to_string())
    };
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
