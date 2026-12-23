use super::*;
use std::{
    env, fs, io,
    os::windows::{fs::OpenOptionsExt, process::CommandExt},
};
use windows_sys::Win32::{
    Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation},
    System::Threading::CREATE_NO_WINDOW,
};

const LITERAL: &str = r#"Titolo & $(ignored) "città" \"C:\a b\"#;

// The test executable doubles as a controlled console fixture. An ordinary
// --include-ignored run has no mode argument and cannot start another process.
fn args(mode: &str) -> Vec<OsString> {
    strings(&[
        "--exact",
        "client::windows::tests::fixture",
        "--ignored",
        "--nocapture",
        "--skip",
        LITERAL,
        "--skip",
        &format!("fixture-mode={mode}"),
    ])
}

#[test]
#[ignore = "child of the Windows process tests"]
fn fixture() {
    let Some(mode) = env::args().find_map(|s| s.strip_prefix("fixture-mode=").map(str::to_owned))
    else {
        return;
    };
    assert!(env::args().any(|arg| arg == LITERAL));
    assert!(env::var_os("PATH").is_none());
    assert_eq!(env::var("NO_COLOR").unwrap(), "1");
    assert_eq!(env::var("LC_ALL").unwrap(), "C");
    if mode == "console" {
        use std::io::IsTerminal;
        // Our own pipes would be neither a terminal nor readable by the person.
        assert!(io::stdin().is_terminal() && io::stdout().is_terminal());
        fs::write(env::var_os("DH_SEEN").unwrap(), b"").unwrap();
        return;
    }
    if mode == "leaf" {
        // This handle remains exclusive for the entire lifetime of the descendant.
        let _lock = fs::File::options()
            .write(true)
            .create_new(true)
            .share_mode(0)
            .open("held")
            .unwrap();
        fs::write("ready", b"").unwrap();
        thread::sleep(Duration::from_secs(8));
        return;
    }
    if mode != "echo" {
        #[expect(
            clippy::zombie_processes,
            reason = "The fixture must leave its child to the supervisor"
        )]
        let _leaf = Command::new(env::current_exe().unwrap())
            .args(args("leaf"))
            .stdin(Stdio::inherit())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .unwrap();
        let limit = Instant::now() + Duration::from_secs(4);
        while !Path::new("ready").exists() {
            assert!(Instant::now() < limit);
            thread::sleep(Duration::from_millis(5));
        }
        match mode.as_str() {
            "success" => return,
            "failure" => std::process::exit(7),
            "hold" => thread::sleep(Duration::from_secs(8)),
            "overflow-out" => {
                let _ = io::stdout().write_all(&vec![0; CAP + 1]);
            }
            "overflow-err" => {
                let _ = io::stderr().write_all(&vec![0; CAP + 1]);
            }
            _ => panic!(),
        }
        return;
    }
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input).unwrap();
    io::stdout().write_all(&input).unwrap();
    eprint!("fixture error channel");
}

#[test]
fn suspended_child_is_in_its_private_job_without_unrelated_handles() {
    let _alone = super::super::ORDINARY_SPAWN.lock().unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("unrelated");
    let file = fs::File::options()
        .write(true)
        .create_new(true)
        .share_mode(0)
        .open(&path)
        .unwrap();
    // SAFETY: this test exclusively owns the temporary file.
    let flag = HANDLE_FLAG_INHERIT;
    assert_ne!(
        unsafe { SetHandleInformation(file.as_raw_handle(), flag, flag) },
        0
    );

    let exe = env::current_exe().unwrap();
    let (job, child) = start(&exe, &args("echo"), dir.path()).unwrap();
    let process = child.process.as_raw_handle();
    let mut member = 0;
    // SAFETY: both handles are live, and member is a writable BOOL.
    assert_ne!(
        unsafe { IsProcessInJob(process, job.as_raw_handle(), &mut member) },
        0
    );
    assert_ne!(member, 0);
    drop(file);
    let reopened = fs::File::open(&path);
    let (other_job, other) = start(&exe, &args("echo"), dir.path()).unwrap();
    drop(job);
    // SAFETY: child owns this handle through the wait. No resume or explicit termination.
    assert_eq!(unsafe { WaitForSingleObject(process, 2000) }, WAIT_OBJECT_0);
    assert!(!is_empty(&other_job).unwrap());
    drop(other_job);
    // SAFETY: the other process handle remains live through this wait.
    assert_eq!(
        unsafe { WaitForSingleObject(other.process.as_raw_handle(), 2000) },
        WAIT_OBJECT_0
    );
    reopened.expect("child inherited a handle outside its three pipes");
}

#[test]
fn a_program_shown_to_the_person_has_its_own_console_and_only_the_given_environment() {
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("seen");
    let vars = [
        ("DH_SEEN", out.clone().into_os_string()),
        ("LC_ALL", "C".into()),
        ("NO_COLOR", "1".into()),
        ("SystemRoot", env::var_os("SystemRoot").unwrap()),
    ]
    .map(|(k, v)| (k.into(), v));
    console(&env::current_exe().unwrap(), &args("console"), &vars).unwrap();
    let limit = Instant::now() + Duration::from_secs(10);
    while !out.exists() {
        assert!(Instant::now() < limit, "the console program did not run");
        thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn captures_pipes_and_preserves_literal_arguments() {
    let dir = tempfile::tempdir().unwrap();
    let exe = env::current_exe().unwrap();
    let input = "È ancora una prova\n".as_bytes();
    let c = CancelToken::default();
    let d = Instant::now() + Duration::from_secs(5);
    let mut invalid = args("echo");
    invalid.push("x\0y".into());
    assert_eq!(
        run(&exe, &invalid, input, dir.path(), &c, d)
            .unwrap_err()
            .code,
        "CLI_START_FAILED"
    );
    let (rc, out, stderr) = run(&exe, &args("echo"), input, dir.path(), &c, d).unwrap();
    assert!(rc.success(), "{:?}", String::from_utf8_lossy(&stderr));
    assert!(out.windows(input.len()).any(|w| w == input));
    assert_eq!(stderr, b"fixture error channel");
}

fn tree(mode: &str, input: &[u8], cancel: bool, timeout: Duration) -> R<ExitStatus> {
    let dir = tempfile::tempdir().unwrap();
    let c = CancelToken::default();
    let t = Instant::now();
    let trigger = cancel.then(|| {
        let token = c.clone();
        let ready = dir.path().join("ready");
        thread::spawn(move || {
            while !ready.exists() && t.elapsed() < Duration::from_secs(3) {
                thread::sleep(Duration::from_millis(5));
            }
            token.cancel();
        })
    });
    let outcome = run(
        &env::current_exe().unwrap(),
        &args(mode),
        input,
        dir.path(),
        &c,
        t + timeout,
    );
    if let Some(trigger) = trigger {
        trigger.join().unwrap();
    }
    assert!(
        t.elapsed() < Duration::from_secs(4),
        "blocked on a pipe or surviving process"
    );
    assert!(
        dir.path().join("ready").exists(),
        "no descendant was started"
    );
    fs::File::open(dir.path().join("held")).expect("descendant still holds its exclusive handle");
    outcome.map(|(status, _, _)| status)
}

#[test]
fn deadline_and_cancellation_stop_a_descendant_with_full_stdin() {
    let payload = vec![42; 1024 * 1024];
    assert_eq!(
        tree("hold", &payload, false, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "PROVIDER_TIMEOUT"
    );
    assert_eq!(
        tree("hold", &payload, true, Duration::from_secs(5))
            .unwrap_err()
            .code,
        "CANCELLED"
    );
}

#[test]
fn cleans_up_after_normal_and_abnormal_exit_even_with_inherited_pipes() {
    assert!(
        tree("success", &[], false, Duration::from_secs(5))
            .unwrap()
            .success()
    );
    assert_eq!(
        tree("failure", &[], false, Duration::from_secs(5))
            .unwrap()
            .code(),
        Some(7)
    );
}

#[test]
fn rejects_both_oversized_streams_and_short_input_writes() {
    for mode in ["overflow-out", "overflow-err"] {
        assert_eq!(
            tree(mode, &[], false, Duration::from_secs(5))
                .unwrap_err()
                .code,
            "OUTPUT_LIMIT"
        );
    }
    assert_eq!(
        tree(
            "success",
            &vec![0; 1024 * 1024],
            false,
            Duration::from_secs(5)
        )
        .unwrap_err()
        .code,
        "PROTOCOL_ERROR"
    );
}

#[test]
fn rejects_oversized_input_and_cancelled_work_before_starting_any_process() {
    let dir = tempfile::tempdir().unwrap();
    let exe = dir.path().join("does-not-exist.exe");
    let deadline = Instant::now() + Duration::from_secs(5);
    let cancel = CancelToken::default();
    assert_eq!(
        run(
            &exe,
            &[],
            &vec![0; 24 * 1024 * 1024 + 1],
            dir.path(),
            &cancel,
            deadline
        )
        .unwrap_err()
        .code,
        "INPUT_LIMIT"
    );
    cancel.cancel();
    assert_eq!(
        run(&exe, &[], &[], dir.path(), &cancel, deadline)
            .unwrap_err()
            .code,
        "CANCELLED"
    );
}
