//! An OS-owned exclusive lease per project/session. Never unlink the lease file:
//! an owner locking the old inode could otherwise disappear from view.
use super::*;
use std::fs::{File, OpenOptions, TryLockError};

pub(super) fn try_session(p: &Project, sid: &str, create: bool) -> R<Option<File>> {
    require(design_harness_core::valid_id(sid), "INVALID_SESSION_ID")?;
    let path = p.meta()?.join(format!("exploration-{sid}.lock"));
    let mut opts = OpenOptions::new();
    opts.read(true).write(true).create(create).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    // A missing file on readback is not proof of death. Do not silently
    // recreate it or release reserved work if the profile was partially restored.
    let file = opts
        .open(path)
        .map_err(|_| "EXPLORATION_LEASE_UNAVAILABLE")?;
    let meta = file.metadata()?;
    require(meta.is_file(), "EXPLORATION_LEASE_UNAVAILABLE")?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // A regular-looking reparse point is not our stable lock.
        require(
            meta.file_attributes() & 0x400 == 0,
            "EXPLORATION_LEASE_UNAVAILABLE",
        )?;
    }
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(TryLockError::WouldBlock) => Ok(None),
        Err(TryLockError::Error(_)) => fail("EXPLORATION_LEASE_UNAVAILABLE"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Child, Command as Process};
    use std::time::{Duration, Instant};

    const TEST: &str =
        "studio::recovery::tests::exploration_owner_survives_reopen_but_not_process_exit";
    const ROLE: &str = "DESIGN_HARNESS_RECOVERY_TEST_ROLE";

    fn invoke() -> Process {
        let mut cmd = Process::new(std::env::current_exe().unwrap());
        cmd.args(["--exact", TEST, "--nocapture"]);
        cmd
    }

    fn envelope(op: &str, input: Value) -> Value {
        app::exchange(
            &serde_json::to_vec(&json!({"v":1,"id":"check","op":op,"input":input})).unwrap(),
        )
    }

    fn wait_at_reservation(_: &Value, deadline: Instant, cancel: &Path) -> R<Value> {
        let dir = crate::home_path()?;
        if std::env::var("DH_TEST_CASE").as_deref() == Ok("crash") {
            // Use the actual worker spawn/capture path, with a disposable,
            // non-model child. Its private witness lock is held until it exits.
            let mut worker = invoke();
            worker.env(ROLE, "worker");
            let _ = cpu::capture(worker, &dir, deadline, cancel, 4096)?;
        } else {
            // A controller which has not yet acknowledged stop.
            fs::write(dir.join("entered"), [])?;
            while Instant::now() < deadline && !dir.join("release").exists() {
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        fail("TEST_WORKER_ENDED")
    }

    struct ChildGuard(Child);
    impl Drop for ChildGuard {
        fn drop(&mut self) {
            if self.0.try_wait().ok().flatten().is_none() {
                let _ = self.0.kill();
                let _ = self.0.wait();
            }
        }
    }

    #[test]
    fn exploration_owner_survives_reopen_but_not_process_exit() {
        let role = std::env::var(ROLE).unwrap_or_default();
        if role.is_empty() {
            let home = tempfile::tempdir().unwrap();
            let status = invoke()
                .env(ROLE, "driver")
                .env("DESIGN_HARNESS_HOME", home.path())
                .status()
                .unwrap();
            assert!(status.success());
            return;
        }
        let dir = crate::home_path().unwrap();
        let request = |revision: Value| json!({"revision":revision,"max_calls":2,"max_studies":1,"max_new_tokens":64,"max_seconds":90});
        if role == "worker" {
            let witness = File::create(dir.join("worker-witness")).unwrap();
            witness.lock().unwrap();
            fs::write(dir.join("entered"), []).unwrap();
            // The timeout is only to self-clean an uncontained failing regression.
            let end = Instant::now() + Duration::from_secs(30);
            while Instant::now() < end && !dir.join("release").exists() {
                std::thread::sleep(Duration::from_millis(20));
            }
            return;
        }
        if role == "owner" {
            let p = crate::project(&std::env::var("DH_TEST_PROJECT").unwrap()).unwrap();
            let sid = std::env::var("DH_TEST_SESSION").unwrap();
            let store = p.store().unwrap();
            let doc = stored(&store, &sid).unwrap().unwrap();
            let req = serde_json::from_value(request(json!(doc.revision))).unwrap();
            let result = explore::start(&p, store, doc, req, wait_at_reservation).unwrap();
            assert_eq!(result["explorations"][0]["status"], "cancelled");
            return;
        }
        assert_eq!(role, "driver");
        let p = crate::register("Recovery test", None).unwrap();
        for scenario in ["crash", "stop", "partial"] {
            let sid = p.store().unwrap().add_session("Separate run").unwrap();
            open(
                &p,
                &sid,
                "Reopen a saved board.",
                Mode::Create,
                &json!({"limits":{"calls":2}}),
            )
            .unwrap();
            // One existing saved board; we are testing reopening its real SQLite
            // metadata and media blob, not whether the synthetic board is attractive.
            const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQjkwFAAGEAOJ2JsKoAAAAAElFTkSuQmCC";
            if scenario == "partial" {
                use base64::{Engine as _, engine::general_purpose::STANDARD};
                let mut s = p.store().unwrap();
                let mut doc = stored(&s, &sid).unwrap().unwrap();
                let frame = s.studio_png(&STANDARD.decode(PNG).unwrap()).unwrap();
                doc.studies.push(
                    serde_json::from_value(
                        json!({"id":"prior-study","question":"Una prova?","query":{},"sources":[]}),
                    )
                    .unwrap(),
                );
                doc.boards.push(serde_json::from_value(json!({"id":"prior-board","study_id":"prior-study","title":"Apertura","concept":"Carta","preserve":"Spazio","behavior":"Leggere","observations":[],"frames":{"desktop":frame},"favorite":true,"notes":[]})).unwrap());
                doc.commit(&mut s).unwrap();
            }
            let base = json!({"project_id":p.key,"session_id":sid});
            let get = || {
                let r = envelope("workspace.get", base.clone());
                assert_eq!(r["ok"], true, "{r}");
                r["output"]["studio"].clone()
            };
            let command = |v: Value| {
                let mut i = base.clone();
                i["command"] = v;
                envelope("studio", i)
            };
            let start_again = |revision: Value| {
                let mut cmd = request(revision);
                cmd["action"] = json!("explore");
                command(cmd)
            };
            let mut child = ChildGuard(
                invoke()
                    .env(ROLE, "owner")
                    .env("DH_TEST_CASE", scenario)
                    .env("DH_TEST_PROJECT", &p.key)
                    .env("DH_TEST_SESSION", &sid)
                    .spawn()
                    .unwrap(),
            );
            let deadline = Instant::now() + Duration::from_secs(30);
            while !dir.join("entered").exists() {
                assert!(
                    child.0.try_wait().unwrap().is_none(),
                    "owner exited before reservation"
                );
                assert!(Instant::now() < deadline, "reservation timed out");
                std::thread::sleep(Duration::from_millis(20));
            }
            let busy = get();
            let r = &busy["explorations"][0];
            assert_eq!(r["status"], "running");
            assert_eq!(r["receipts"][0]["status"], "reserved");
            assert_eq!(get()["revision"], busy["revision"]);
            if scenario == "stop" {
                let cancelled = command(json!({"action":"stop_exploration","id":r["id"]}));
                assert_eq!(cancelled["ok"], true, "{cancelled}");
                let after = get();
                assert_eq!(after["explorations"][0]["status"], "cancelled");
                assert_eq!(after["explorations"][0]["reserved_seconds"], 90);
                assert_eq!(
                    start_again(after["revision"].clone())["error"]["code"],
                    "EXPLORATION_STILL_CLOSING"
                );
                fs::write(dir.join("release"), []).unwrap();
                assert!(child.0.wait().unwrap().success());
                assert!(get()["explorations"][0].get("reserved_seconds").is_none());
                assert_eq!(
                    get()["explorations"][0]["receipts"][0]["status"],
                    "interrupted"
                );
                fs::remove_file(dir.join("release")).unwrap();
            } else if scenario == "partial" {
                child.0.kill().unwrap();
                child.0.wait().unwrap();
                // Reproduce a partially restored profile in a disposable directory.
                let path = p.meta().unwrap().join(format!("exploration-{sid}.lock"));
                fs::remove_file(&path).unwrap();
                let partial = get();
                assert_eq!(partial["revision"], busy["revision"]);
                assert_eq!(partial["recovery_notice"], "EXPLORATION_LEASE_UNAVAILABLE");
                assert_eq!(partial["explorations"], busy["explorations"]);
                assert_eq!(command(json!({"action":"get"}))["output"], partial);
                assert_eq!(
                    command(json!({"action":"picture","id":"prior-board","frame":"desktop"}))["output"]
                        ["png"],
                    PNG
                );
                assert_eq!(
                    start_again(partial["revision"].clone())["error"]["code"],
                    "EXPLORATION_LEASE_UNAVAILABLE"
                );
                let cancelled = command(json!({"action":"stop_exploration","id":r["id"]}));
                assert_eq!(cancelled["ok"], true, "{cancelled}");
                assert_eq!(get()["explorations"][0]["status"], "cancelled");
                assert!(!path.exists());
            } else {
                // Hard-kill our own disposable controller. It cannot run destructors.
                child.0.kill().unwrap();
                child.0.wait().unwrap();
                let after = get();
                let recovered = &after["explorations"][0];
                assert_eq!(recovered["id"], r["id"]);
                assert_eq!(recovered["status"], "open");
                let contained = cfg!(target_os = "linux");
                if contained {
                    let witness = OpenOptions::new()
                        .read(true)
                        .write(true)
                        .open(dir.join("worker-witness"))
                        .unwrap();
                    let deadline = Instant::now() + Duration::from_secs(4);
                    loop {
                        match witness.try_lock() {
                            Ok(()) => break,
                            Err(TryLockError::WouldBlock) => {
                                assert!(
                                    Instant::now() < deadline,
                                    "orphan inference still owns its witness"
                                );
                                std::thread::sleep(Duration::from_millis(10));
                            }
                            Err(e) => panic!("worker exit not verifiable: {e}"),
                        }
                    }
                } else {
                    // The product does not assume this child ended.
                    fs::write(dir.join("release"), []).unwrap();
                }
                assert_eq!(
                    recovered["reason"],
                    if contained {
                        "EXPLORATION_INTERRUPTED"
                    } else {
                        "EXPLORATION_WORKER_UNCONFIRMED"
                    }
                );
                assert_eq!(recovered["receipts"].as_array().unwrap().len(), 1);
                assert_eq!(
                    recovered["receipts"][0]["input_sha256"],
                    r["receipts"][0]["input_sha256"]
                );
                assert_eq!(recovered["receipts"][0]["status"], "interrupted");
                assert_eq!(recovered["elapsed_seconds"], 0);
                assert_eq!(recovered["reserved_seconds"], 90);
                assert_eq!(get(), after); // idempotent including the revision
                assert_eq!(
                    start_again(after["revision"].clone())["error"]["code"],
                    if contained {
                        "CALL_LIMIT"
                    } else {
                        "EXPLORATION_WORKER_UNCONFIRMED"
                    }
                );
                assert_eq!(get(), after);
                if !contained {
                    let witness = OpenOptions::new()
                        .read(true)
                        .write(true)
                        .open(dir.join("worker-witness"))
                        .unwrap();
                    witness.lock().unwrap();
                    fs::remove_file(dir.join("release")).unwrap();
                }
            }
            fs::remove_file(dir.join("entered")).unwrap();
        }
    }
}
