//! Render a content concept to editable assets on stdout. No filesystem/network/model writes.
use design_harness_design::{Concept, render_candidate};
use std::{
    io::{Read, Write},
    process::ExitCode,
};
fn main() -> ExitCode {
    let mut buf = Vec::new();
    if let Err(e) = std::io::stdin()
        .lock()
        .take(1024 * 1024 + 1)
        .read_to_end(&mut buf)
    {
        eprintln!("{e}");
        return ExitCode::FAILURE;
    }
    let result: Result<(), String> = (|| {
        if buf.len() > 1024 * 1024 {
            return Err("CONCEPT_TOO_LARGE".into());
        }
        let concept: Concept = serde_json::from_slice(&buf).map_err(|e| e.to_string())?;
        let artifact = render_candidate(&concept)?;
        let stdout = std::io::stdout();
        let mut out = stdout.lock();
        serde_json::to_writer(&mut out, &artifact).map_err(|e| e.to_string())?;
        out.write_all(b"\n").map_err(|e| e.to_string())
    })();
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
