use super::*;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};

static CALLS: AtomicUsize = AtomicUsize::new(0);
static WORK_DEADLINE_MS: AtomicU64 = AtomicU64::new(0);

fn spy(_: &Value, deadline: Instant, _: &Path) -> R<Value> {
    CALLS.fetch_add(1, Ordering::SeqCst);
    WORK_DEADLINE_MS.store(
        deadline
            .saturating_duration_since(Instant::now())
            .as_millis() as u64,
        Ordering::SeqCst,
    );
    // Deterministic failure after the reservation; this is never a real provider.
    fail("TEST_INFERENCE_SPY")
}

#[test]
fn explicit_final_margin_is_reserved_before_studio_dispatch() -> R<()> {
    const TEST: &str =
        "studio::explore::budget_tests::explicit_final_margin_is_reserved_before_studio_dispatch";
    let child = std::env::var_os("HARNESS_FINAL_MARGIN_CHILD").is_some();
    if !child {
        let home = tempfile::tempdir()?;
        let status = std::process::Command::new(std::env::current_exe()?)
            .args(["--exact", TEST, "--nocapture"])
            .env("DESIGN_HARNESS_HOME", home.path())
            .env("HARNESS_FINAL_MARGIN_CHILD", "1")
            .status()?;
        assert!(status.success());
        return Ok(());
    }

    let p = crate::register("Budget synthetic", None)?;
    let session = |calls: u32, final_seconds: Option<u32>| -> R<String> {
        let sid = p.store()?.add_session("Reserve time independently")?;
        let mut limits = json!({"calls":calls,"minutes":1});
        if let Some(seconds) = final_seconds {
            limits["final_seconds"] = json!(seconds);
        }
        open(
            &p,
            &sid,
            "Test a local print selection.",
            Mode::Create,
            &json!({"limits":limits}),
        )?;
        Ok(sid)
    };
    let start_record = |sid: &str, seconds| -> R<Value> {
        let s = p.store()?;
        let doc = load(&s, sid)?;
        let request = serde_json::from_value(json!({"revision":doc.revision,
            "max_studies":1,"max_calls":2,"max_seconds":seconds,"max_new_tokens":64}))?;
        start(&p, s, doc, request, spy)
    };
    let previous = session(1, Some(50))?;
    assert_eq!(
        start_record(&previous, 11).unwrap_err().to_string(),
        "CALL_LIMIT"
    );
    assert_eq!(CALLS.load(Ordering::SeqCst), 0);

    let sid = session(4, Some(50))?;
    let frozen = p.store()?.studio(&sid)?;
    let deny = start_record(&sid, 11);
    assert_eq!(
        deny.as_ref().err().map(|e| e.to_string()).as_deref(),
        Some("TIME_LIMIT")
    );
    assert_eq!(CALLS.load(Ordering::SeqCst), 0);
    assert_eq!(p.store()?.studio(&sid)?, frozen);

    // Exactly ten seconds fit beside the explicit 50-second margin.
    let recorded = start_record(&sid, 10)?;
    let run = &recorded["explorations"][0];
    assert_eq!(CALLS.load(Ordering::SeqCst), 1);
    assert_eq!(run["status"], "open");
    assert_eq!(run["reason"], "TEST_INFERENCE_SPY");
    assert_eq!(run["receipts"].as_array().unwrap().len(), 1);
    assert_eq!(run["receipts"][0]["status"], "interrupted");
    assert_eq!(run["request"]["max_seconds"], 10);
    assert!((1..=10_000).contains(&WORK_DEADLINE_MS.load(Ordering::SeqCst)));

    // Reopening the same profile cannot reset consumption or replay a call.
    let saved = p.store()?.studio(&sid)?;
    assert_eq!(
        start_record(&sid, 10).unwrap_err().to_string(),
        "TIME_LIMIT"
    );
    assert_eq!(CALLS.load(Ordering::SeqCst), 1);
    assert_eq!(p.store()?.studio(&sid)?, saved);

    // An older session with no explicit final margin keeps its prior behavior.
    let previous = session(4, None)?;
    let legacy = start_record(&previous, 11)?;
    assert_eq!(CALLS.load(Ordering::SeqCst), 2);
    assert_eq!(legacy["explorations"][0]["request"]["max_seconds"], 11);
    Ok(())
}

#[test]
fn explicit_no_network_declines_studio_inference_without_system_attestation() -> R<()> {
    const TEST: &str = "studio::explore::budget_tests::explicit_no_network_declines_studio_inference_without_system_attestation";
    if std::env::var_os("HARNESS_STRICT_NETWORK_CHILD").is_none() {
        let home = tempfile::tempdir()?;
        let status = std::process::Command::new(std::env::current_exe()?)
            .args(["--exact", TEST, "--nocapture"])
            .env("DESIGN_HARNESS_HOME", home.path())
            .env("HARNESS_STRICT_NETWORK_CHILD", "1")
            .status()?;
        assert!(status.success());
        return Ok(());
    }

    let p = crate::register("Network guard synthetic", None)?;
    let session = |options: Value| -> R<String> {
        let sid = p.store()?.add_session("Local fixture with no model")?;
        open(
            &p,
            &sid,
            "Test a local print selection.",
            Mode::Create,
            &options,
        )?;
        Ok(sid)
    };
    fn request(revision: u32, engine: &str) -> R<Request> {
        Ok(serde_json::from_value(
            json!({"revision":revision,"engine":engine,
            "max_studies":1,"max_calls":2,"max_seconds":8,"max_new_tokens":64}),
        )?)
    }
    let probe = |sid: &str, engine: &str| -> R<Value> {
        let s = p.store()?;
        let doc = load(&s, sid)?;
        let req = request(doc.revision, engine)?;
        start(&p, s, doc, req, spy)
    };

    for offline in [true, false] {
        let sid = session(json!({"no_network":true,"offline":offline,
            "allow_remote":true,"limits":{"calls":2}}))?;
        let before = p.store()?.studio(&sid)?;
        for engine in ["compact", "qwen3_vl"] {
            assert_eq!(
                probe(&sid, engine).unwrap_err().to_string(),
                "NETWORK_ISOLATION_UNVERIFIED"
            );
        }
        let doc = load(&p.store()?, &sid)?;
        assert_eq!(
            budget(&doc, &request(doc.revision, "codex_sol")?)
                .unwrap_err()
                .to_string(),
            "REMOTE_NOT_ALLOWED",
        );
        assert_eq!(CALLS.load(Ordering::SeqCst), 0);
        assert_eq!(p.store()?.studio(&sid)?, before);
        assert!(p.store()?.runs(&sid)?.is_empty());
    }
    for (i, options) in [
        json!({"offline":true}),
        json!({"no_network":false,"offline":false}),
    ]
    .into_iter()
    .enumerate()
    {
        let sid = session(options)?;
        let output = probe(&sid, "compact")?;
        assert_eq!(CALLS.load(Ordering::SeqCst), i + 1);
        assert_eq!(output["explorations"][0]["reason"], "TEST_INFERENCE_SPY");
        assert_eq!(
            output["explorations"][0]["receipts"][0]["status"],
            "interrupted"
        );
    }
    Ok(())
}
