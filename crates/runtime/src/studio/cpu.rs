//! One local inference in an isolated Python interpreter. The studio owns consent and budget.
use super::{R, require, resources};
use serde_json::Value;
use std::{
    fs::File,
    io::{Cursor, Read, Seek, Write},
    path::{Path, PathBuf},
    process::Command,
    time::{Duration, Instant},
};

const INPUT: usize = 8 * 1024 * 1024;
const OUTPUT: u64 = 256 * 1024;
const DIAGNOSTIC: u64 = 256;
const FAILED: &str = "CPU_WORKER_FAILED";
const MISSING: &str = "CPU_WORKER_MISSING";
const INVALID: &str = "CPU_INVALID_RESPONSE";

pub(super) fn active(deadline: Instant, cancel: &Path) -> R<()> {
    require(!cancel.try_exists().unwrap_or(true), "CANCELLED")?;
    require(Instant::now() < deadline, "WORKER_TIMEOUT")
}

fn python() -> R<Command> {
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or(MISSING)?);
    let executable = local.join("Programs/Python/Python313/python.exe");
    require(
        cfg!(windows) && executable.is_absolute() && executable.is_file(),
        MISSING,
    )?;
    let mut cmd = Command::new(executable);
    cmd.args(["-I", "-B"])
        .env_clear()
        .env("LOCALAPPDATA", local)
        .env("SystemRoot", std::env::var_os("SystemRoot").ok_or(MISSING)?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    Ok(cmd)
}

pub(super) fn infer(input: &Value, deadline: Instant, cancel: &Path) -> R<Value> {
    active(deadline, cancel)?;
    if input["model"] == super::qwen::MODEL {
        return super::qwen::infer(input, deadline, cancel);
    }
    let script = resources()?.join("workers/local/infer.py");
    let trusted = include_bytes!("../../../../workers/local/infer.py");
    require(
        script.is_absolute()
            && crate::bounded(&script, trusted.len()).map_err(|_| MISSING)? == trusted,
        MISSING,
    )?;
    let mut cmd = python()?;
    cmd.arg(script);
    run(cmd, input, deadline, cancel)
}

fn read(mut file: File, cap: u64) -> R<Vec<u8>> {
    file.rewind().map_err(|_| FAILED)?;
    let mut bytes = Vec::new();
    file.take(cap + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| FAILED)?;
    require(bytes.len() as u64 <= cap, INVALID)?;
    Ok(bytes)
}

fn run(mut cmd: Command, input: &Value, deadline: Instant, cancel: &Path) -> R<Value> {
    // File handles keep the controller responsive even if the worker never reads stdin.
    let work = tempfile::tempdir().map_err(|_| FAILED)?;
    let mut stdin = tempfile::tempfile_in(work.path()).map_err(|_| FAILED)?;
    let mut payload = Cursor::new(vec![0u8; INPUT].into_boxed_slice());
    serde_json::to_writer(&mut payload, input).map_err(|_| "INVALID_REQUEST")?;
    stdin
        .write_all(&payload.get_ref()[..payload.position() as usize])
        .map_err(|_| FAILED)?;
    stdin.rewind().map_err(|_| FAILED)?;
    cmd.stdin(stdin);
    let (status, out, err) = capture(cmd, work.path(), deadline, cancel, DIAGNOSTIC)?;
    if status.code() == Some(2) {
        let code = std::str::from_utf8(&err).unwrap_or("").trim();
        let allowed = [
            "INVALID_REQUEST",
            "INVALID_IMAGE",
            "VISION_UNAVAILABLE",
            "MODEL_UNAVAILABLE",
            "TOKEN_LIMIT",
            "INFERENCE_FAILED",
        ];
        return Err(allowed
            .into_iter()
            .find(|&s| s == code)
            .unwrap_or(FAILED)
            .into());
    }
    require(status.success() && err.is_empty(), FAILED)?;
    validate(&out)
}

pub(super) fn capture(
    mut cmd: Command,
    work: &Path,
    deadline: Instant,
    cancel: &Path,
    diagnostic: u64,
) -> R<(std::process::ExitStatus, Vec<u8>, Vec<u8>)> {
    let stdout = tempfile::tempfile_in(work).map_err(|_| FAILED)?;
    let stderr = tempfile::tempfile_in(work).map_err(|_| FAILED)?;
    cmd.current_dir(work)
        .env("TMP", work)
        .env("TEMP", work)
        .stdout(stdout.try_clone().map_err(|_| FAILED)?)
        .stderr(stderr.try_clone().map_err(|_| FAILED)?);
    active(deadline, cancel)?;
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        let owner = std::process::id();
        // SAFETY: executed between fork and exec. Only raw syscalls and error
        // values here; no allocation, locks, logging, signal handlers, or I/O.
        // Check parent identity *after* registration to close the death race.
        unsafe {
            cmd.pre_exec(move || {
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) < 0 {
                    return Err(std::io::Error::last_os_error());
                }
                if libc::getppid() as u32 != owner {
                    return Err(std::io::Error::from_raw_os_error(libc::ECANCELED));
                }
                Ok(())
            });
        }
    }
    let mut child = cmd.spawn().map_err(|_| FAILED)?;
    drop(cmd);
    let poll = || -> R<_> {
        active(deadline, cancel)?;
        require(
            stdout.metadata().map_err(|_| FAILED)?.len() <= OUTPUT
                && stderr.metadata().map_err(|_| FAILED)?.len() <= diagnostic,
            INVALID,
        )?;
        Ok(())
    };
    let status = loop {
        match poll().and_then(|_| child.try_wait().map_err(|_| FAILED.into())) {
            Ok(Some(status)) => break status,
            Ok(None) => std::thread::sleep(
                Duration::from_millis(25).min(deadline.saturating_duration_since(Instant::now())),
            ),
            Err(error) => {
                if child.kill().is_ok() {
                    let _ = child.wait();
                }
                return Err(error);
            }
        }
    };
    let out = read(stdout, OUTPUT)?;
    let err = read(stderr, diagnostic)?;
    active(deadline, cancel)?;
    Ok((status, out, err))
}

// The studio checks model identity and usage against the reserved request.
fn validate(bytes: &[u8]) -> R<Value> {
    #[derive(serde::Serialize, serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Reply {
        text: String,
        model: String,
        input_tokens: u64,
        output_tokens: u64,
        images: u64,
        weights_sha256: String,
    }
    // Serde also accepts positional arrays for structs, but the wire format requires keys.
    require(bytes.trim_ascii_start().starts_with(b"{"), INVALID)?;
    let reply: Reply = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    Ok(serde_json::to_value(reply).map_err(|_| INVALID)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn request() -> Value {
        json!({"model":"SmolLM2-360M-Instruct","prompt":"Synthetic","images":[],"max_new_tokens":8})
    }

    #[test]
    fn preflight_checks_stop_before_the_worker() {
        let root = tempfile::tempdir().unwrap();
        let cancel = root.path().join("cancel");
        let now = Instant::now();
        assert_eq!(
            infer(&request(), now, &cancel).unwrap_err().to_string(),
            "WORKER_TIMEOUT"
        );
        std::fs::write(&cancel, b"").unwrap();
        assert_eq!(
            infer(&request(), now, &cancel).unwrap_err().to_string(),
            "CANCELLED"
        );
    }

    #[test]
    fn protocol_rejects_duplicate_fields_or_free_text() {
        let valid = br#"{"text":"reply","model":"test","input_tokens":2,"output_tokens":1,"images":0,"weights_sha256":"synthetic"}"#;
        let duplicate = br#"{"text":"private","text":"reply","model":"test","input_tokens":2,"output_tokens":1,"images":0,"weights_sha256":"synthetic"}"#;
        assert_eq!(validate(valid).unwrap()["text"], "reply");
        for bytes in [
            duplicate.as_slice(),
            b"private",
            b"{}",
            br#"["reply","test",2,1,0,"synthetic"]"#,
        ] {
            assert_eq!(validate(bytes).unwrap_err().to_string(), INVALID);
        }
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires installed Python 3.13, no weights"]
    fn an_unread_stdin_cannot_block_stop_or_timeout() {
        let root = tempfile::tempdir().unwrap();
        let cancel = root.path().join("cancel");
        let input = json!("a".repeat(1024 * 1024));
        for code in ["WORKER_TIMEOUT", "CANCELLED"] {
            let mut cmd = python().unwrap();
            let seconds = if code == "CANCELLED" {
                cmd.args([
                    "-c",
                    "import sys,time; open(sys.argv[1],'w').close(); time.sleep(20)",
                ])
                .arg(&cancel);
                10
            } else {
                cmd.args(["-c", "import time; time.sleep(20)"]);
                1
            };
            let start = Instant::now();
            let result = run(cmd, &input, start + Duration::from_secs(seconds), &cancel);
            assert_eq!(result.unwrap_err().to_string(), code);
            assert!(start.elapsed() < Duration::from_secs(5));
        }
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires installed Python 3.13, no weights"]
    fn suppresses_arbitrary_diagnostics_and_limits_io() {
        let root = tempfile::tempdir().unwrap();
        let cancel = root.path().join("cancel");
        for (program, payload, expected) in [
            (
                "import sys; sys.stderr.write('private'); sys.exit(2)",
                request(),
                FAILED,
            ),
            (
                "import sys; sys.stderr.write('private'); sys.exit(1)",
                request(),
                FAILED,
            ),
            ("print('x'*300000)", request(), INVALID),
            ("import sys; sys.stderr.write('x'*300)", request(), INVALID),
            (
                "print('not reached')",
                json!("x".repeat(INPUT)),
                "INVALID_REQUEST",
            ),
        ] {
            let mut cmd = python().unwrap();
            cmd.args(["-c", program]);
            let result = run(
                cmd,
                &payload,
                Instant::now() + Duration::from_secs(10),
                &cancel,
            );
            assert_eq!(result.unwrap_err().to_string(), expected);
        }
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires installed Python 3.13, no weights"]
    fn rejects_invalid_request_in_python() {
        let root = tempfile::tempdir().unwrap();
        let cancel = root.path().join("cancel");
        let mut input = request();
        input["model"] = json!("synthetic-private-marker");
        assert_eq!(
            infer(&input, Instant::now() + Duration::from_secs(10), &cancel)
                .unwrap_err()
                .to_string(),
            "INVALID_REQUEST"
        );
    }
}
