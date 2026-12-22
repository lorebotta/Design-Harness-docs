use super::*;

const REASON: &str = "synthetic reject-all reason";
fn setup() -> (tempfile::TempDir, Store, String, String) {
    let root = tempfile::tempdir().unwrap();
    let proj = root.path().join("synthetic-project");
    std::fs::create_dir(&proj).unwrap();
    let mut store = Store::open(&root.path().join("vaults"), &proj).unwrap();
    let sid = store.add_session("Synthetic session").unwrap();
    let run = store
        .create_run(
            &sid,
            Mode::Create,
            Profile::Fast,
            &core::digest(b"source"),
            &json!({}),
        )
        .unwrap();
    // Metadata-only fixture, no real job, file or provider.
    store
        .conn
        .execute(
            "UPDATE runs SET state='completed', created_at='2000' WHERE id=?1",
            [&run],
        )
        .unwrap();
    (root, store, sid, run)
}
fn attempt(store: &mut Store, sid: &str, prior: &str) -> Result<String> {
    store.create_rejection_run(
        sid,
        prior,
        REASON,
        Mode::Create,
        Profile::Fast,
        |messages| {
            assert_eq!(messages.last().unwrap().text, REASON);
            json!({"brief":REASON,"rejected_run":prior})
        },
    )
}
fn counts(store: &Store, sid: &str) -> (usize, usize, i64) {
    (
        store.messages(sid).unwrap().len(),
        store.runs(sid).unwrap().len(),
        store
            .conn
            .query_row("SELECT count(*) FROM events", [], |r| r.get(0))
            .unwrap(),
    )
}
#[test]
fn rejection_commits_one_message_and_one_start_event_on_one_new_run() {
    let (_root, mut store, sid, prior) = setup();
    let before = counts(&store, &sid);
    let next = attempt(&mut store, &sid, &prior).unwrap();
    assert_ne!(prior, next);
    assert_eq!(
        counts(&store, &sid),
        (before.0 + 1, before.1 + 1, before.2 + 1)
    );
    let run = store.run(&next).unwrap();
    assert_eq!(run.config["rejected_run"], prior);
    assert_eq!(run.config["brief"], REASON);
    let (seq, op_key, kind, data): (i64, String, String, String) = store
        .conn
        .query_row(
            "SELECT seq,op_key,kind,data FROM events WHERE run_id=?1",
            [&next],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap();
    assert_eq!(
        (seq, op_key.as_str(), kind.as_str(), data.as_str()),
        (1, "start", "running", "{}")
    );
    assert!(attempt(&mut store, &sid, &prior).is_err());
    assert_eq!(
        counts(&store, &sid),
        (before.0 + 1, before.1 + 1, before.2 + 1)
    );
}
#[test]
fn stale_source_does_not_invoke_config_or_commit_any_rows() {
    let (_root, mut store, sid, prior) = setup();
    let other = store
        .create_run(
            &sid,
            Mode::Create,
            Profile::Fast,
            &core::digest(b"new"),
            &json!({}),
        )
        .unwrap();
    store
        .conn
        .execute(
            "UPDATE runs SET state='completed',created_at='2001' WHERE id=?1",
            [other],
        )
        .unwrap();
    let before = counts(&store, &sid);
    let err = store
        .create_rejection_run(&sid, &prior, REASON, Mode::Create, Profile::Fast, |_| {
            panic!("stale input must not read dialogue or build config")
        })
        .unwrap_err();
    assert_eq!(err.to_string(), "REJECTION_SOURCE_CHANGED");
    assert_eq!(counts(&store, &sid), before);
}
#[test]
fn bad_config_after_append_rolls_back_message_and_run() {
    let (_root, mut store, sid, prior) = setup();
    let before = counts(&store, &sid);
    let err = store
        .create_rejection_run(
            &sid,
            &prior,
            REASON,
            Mode::Create,
            Profile::Fast,
            |_| json!({"brief":REASON,"rejected_run":prior,"padding":"x".repeat(65536)}),
        )
        .unwrap_err();
    assert_eq!(err.to_string(), "INVALID_CONFIG");
    assert_eq!(counts(&store, &sid), before);
}
#[test]
fn each_write_fault_has_no_partial_commit_on_reopen() {
    for table in ["messages", "runs", "events"] {
        let (root, mut store, sid, prior) = setup();
        let before = counts(&store, &sid);
        store
            .conn
            .execute_batch(&format!(
                "CREATE TEMP TRIGGER fault BEFORE INSERT ON {table}
            BEGIN SELECT RAISE(ABORT,'fixture fault'); END;"
            ))
            .unwrap();
        let err = attempt(&mut store, &sid, &prior).unwrap_err();
        assert!(matches!(&err, Error::Sql(_)) && err.to_string().contains("fixture fault"));
        assert_eq!(counts(&store, &sid), before);
        drop(store);
        let reopened = Store::open(
            &root.path().join("vaults"),
            &root.path().join("synthetic-project"),
        )
        .unwrap();
        assert_eq!(counts(&reopened, &sid), before);
    }
}
