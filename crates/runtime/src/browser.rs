use super::*;
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
    time::Duration,
};
/// Execute our shipped, pinned static-site worker. No shell, no project commands or external origins.
pub(crate) fn worker_path() -> R<PathBuf> {
    if let Some(v) = std::env::var_os("DESIGN_HARNESS_BROWSER_WORKER") {
        let p = PathBuf::from(v);
        if p.is_absolute() && p.is_file() {
            return Ok(p);
        }
        return fail("WORKER_NOT_FOUND");
    }
    let p = resources()?.join("workers/browser/dist/worker.js");
    if !p.is_file() {
        return fail("BROWSER_WORKER_NOT_BUILT");
    }
    Ok(p)
}
pub(crate) fn run(
    root: &Path,
    art: &Path,
    run: &str,
    requests: &[Value],
    cancel: &Path,
    remaining: Duration,
) -> R<Vec<Value>> {
    let total_deadline = std::time::Instant::now() + remaining;
    private(art)?;
    let marker = art.join(".worker-lock");
    let lock = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(marker)?;
    lock.try_lock().map_err(|_| "WORKER_BUSY")?;
    let mut cmd = Command::new("node");
    cmd.arg(worker_path()?)
        .arg("--root")
        .arg(root.canonicalize()?)
        .arg("--artifacts")
        .arg(art.canonicalize()?)
        .env_clear();
    for name in [
        "PATH",
        "HOME",
        "TMPDIR",
        "SYSTEMROOT",
        "LOCALAPPDATA",
        "PLAYWRIGHT_BROWSERS_PATH",
        "DESIGN_HARNESS_CHROMIUM",
    ] {
        if let Some(v) = std::env::var_os(name) {
            cmd.env(name, v);
        }
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.spawn()?;
    #[cfg(unix)]
    let pid = child.id();
    let (tx, rx) = std::sync::mpsc::sync_channel::<Option<Vec<u8>>>(2);
    let stdout = child.stdout.take().ok_or("WORKER_PIPE")?;
    std::thread::spawn(move || {
        let mut r = BufReader::new(stdout);
        loop {
            let mut b = vec![];
            let ok = r
                .by_ref()
                .take(1_048_577)
                .read_until(b'\n', &mut b)
                .unwrap_or(0)
                > 0
                && b.len() <= 1_048_576
                && b.last() == Some(&b'\n');
            if !ok {
                let _ = tx.send(None);
                break;
            }
            if tx.send(Some(b)).is_err() {
                break;
            }
        }
    });
    let result = (|| -> R<Vec<Value>> {
        let mut si = child.stdin.take().ok_or("WORKER_PIPE")?;
        let mut out = vec![];
        for (i, q) in std::iter::once(json!({"op":"hello","input":{}}))
            .chain(requests.iter().cloned())
            .chain(std::iter::once(json!({"op":"close","input":{}})))
            .enumerate()
        {
            let available = total_deadline
                .saturating_duration_since(std::time::Instant::now())
                .as_millis();
            if available < 100 {
                return fail("TIME_LIMIT");
            }
            let key = format!("w{i}");
            let env = json!({"v":1,"id":key,"run":run,"op":q["op"],"timeout_ms":available.min(30000) as u64,"input":q["input"]});
            let bytes = serde_json::to_vec(&env)?;
            if bytes.len() > 1_048_000 {
                return fail("FRAME_TOO_LARGE");
            }
            si.write_all(&bytes)?;
            si.write_all(b"\n")?;
            si.flush()?;
            let deadline = std::time::Instant::now() + Duration::from_secs(40);
            let body = loop {
                if cancel.exists() {
                    return fail("CANCELLED");
                }
                let now = std::time::Instant::now();
                if now >= total_deadline {
                    return fail("TIME_LIMIT");
                }
                if now >= deadline {
                    return fail("WORKER_TIMEOUT");
                }
                match rx.recv_timeout(Duration::from_millis(100)) {
                    Ok(Some(b)) => break b,
                    Ok(None) | Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                        return fail("WORKER_PROTOCOL_EOF");
                    }
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                }
            };
            let x: Value = serde_json::from_slice(&body)?;
            if x["v"] != 1 || x["id"] != key || x["run"] != run {
                return fail("WORKER_PROTOCOL_ID");
            }
            if x["ok"] != true {
                if x["error"]["code"] == "INVALID_REQUEST"
                    && let Some(flow) = flow_contract::Diagnostic::from_worker(&x["error"]["flow"])
                {
                    return Err(flow.into());
                }
                return Err(format!(
                    "WORKER: {}",
                    x["error"]["code"].as_str().unwrap_or("PROTOCOL_ERROR")
                )
                .into());
            }
            if i > 0 && i <= requests.len() {
                out.push(x["output"].clone());
            }
        }
        drop(si);
        Ok(out)
    })();
    // Kill only our own subprocess group if teardown is incomplete, including browser descendants.
    if result.is_err() {
        #[cfg(unix)]
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
        }
        let _ = child.kill();
    }
    let until = std::time::Instant::now() + Duration::from_secs(3);
    loop {
        if child.try_wait()?.is_some() {
            break;
        }
        if std::time::Instant::now() >= until {
            #[cfg(unix)]
            unsafe {
                libc::kill(-(pid as i32), libc::SIGKILL);
            }
            let _ = child.kill();
            let _ = child.wait();
            break;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    result
}
