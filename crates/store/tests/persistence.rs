use design_harness_core::*;
use design_harness_store::{Reference, Reservation, Store};
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use tempfile::TempDir;
struct D {
    _temp: TempDir,
    data: PathBuf,
    project: PathBuf,
}
impl D {
    fn new() -> Self {
        let t = tempfile::tempdir().unwrap();
        let project = t.path().join("progetto è");
        std::fs::create_dir(&project).unwrap();
        Self {
            data: t.path().join("privato"),
            project: project.canonicalize().unwrap(),
            _temp: t,
        }
    }
    fn open(&self) -> Store {
        Store::open(&self.data, &self.project).unwrap()
    }
}
fn run(s: &mut Store, cfg: serde_json::Value) -> (String, String) {
    let sid = s.add_session("Prova").unwrap();
    let rid = s
        .create_run(&sid, Mode::Create, Profile::Fast, &digest(b"brief"), &cfg)
        .unwrap();
    (sid, rid)
}
fn seed(key: &str, role: &str, payload: &str) -> Reference {
    Reference {
        id: key.into(),
        origin: format!("fixture:{key}"),
        digest: digest(payload.as_bytes()),
        rights: "owned".into(),
        role: role.into(),
        captured: "2026-12-16".into(),
        task: "trovare evento".into(),
        summary: payload.into(),
        structure: json!({"tags":["agenda","timetable"],"visual_status":"captured_local"}),
    }
}
#[test]
fn durable_unicode_sessions_local_lock_and_distinct_paths() {
    let d = D::new();
    let mut s = d.open();
    let p = s.project_id().to_owned();
    assert!(Store::open(&d.data, &d.project).is_err());
    let (a, id) = run(&mut s, json!({}));
    s.append_message(&a, "user", "Perché? ✓").unwrap();
    s.transition(&id, Phase::Brief).unwrap();
    drop(s);
    let s = d.open();
    assert_eq!(s.project_id(), p);
    assert_eq!(s.messages(&a).unwrap()[0].text, "Perché? ✓");
    assert_eq!(s.run(&id).unwrap().phase, Phase::Brief);
    assert_eq!(s.sessions().unwrap().len(), 1);
    assert_eq!(s.runs(&a).unwrap().len(), 1);
}
#[test]
fn quota_idempotency_after_interruption_and_completion() {
    let d = D::new();
    let mut s = d.open();
    let (_, id) = run(&mut s, json!({"limits":{"calls":1}}));
    let h = digest(b"job");
    assert_eq!(s.reserve(&id, "attempt", &h).unwrap(), Reservation::Granted);
    drop(s);
    let mut s = d.open();
    assert_eq!(
        s.reserve(&id, "attempt", &h).unwrap(),
        Reservation::Uncertain
    );
    assert!(s.reserve(&id, "attempt", &digest(b"different")).is_err());
    assert!(s.reserve(&id, "fresh", &h).is_err());
    s.complete_operation(&id, "attempt", &json!({"ok":true}))
        .unwrap();
    s.complete_operation(&id, "attempt", &json!({"ok":true}))
        .unwrap();
    assert!(s.complete_operation(&id, "attempt", &json!(false)).is_err());
    assert_eq!(
        s.reserve(&id, "attempt", &h).unwrap(),
        Reservation::Completed(json!({"ok":true}))
    );
    assert_eq!(s.run(&id).unwrap().spent, 1);
}
#[test]
fn linked_resume_does_not_restore_spent_quota() {
    let d = D::new();
    let mut s = d.open();
    let (_, id) = run(&mut s, json!({"limits":{"calls":2}}));
    let h = digest(b"a");
    s.reserve(&id, "one", &h).unwrap();
    s.set_state(&id, RunState::Paused, None, "attesa").unwrap();
    assert_eq!(s.resume(&id, &digest(b"brief")).unwrap(), id);
    s.set_state(&id, RunState::Completed, Some(Verdict::Open), "manca prova")
        .unwrap();
    let child = s.resume(&id, &digest(b"brief")).unwrap();
    assert_ne!(child, id);
    assert_eq!(s.resume(&id, &digest(b"brief")).unwrap(), child);
    assert_eq!(s.run(&child).unwrap().spent, 1);
    assert_eq!(
        s.reserve(&child, "one", &h).unwrap(),
        Reservation::Uncertain
    );
    assert_eq!(s.reserve(&child, "two", &h).unwrap(), Reservation::Granted);
    assert!(s.reserve(&child, "three", &h).is_err());
}
#[test]
fn reject_unenforceable_cost_or_token_cap() {
    let d = D::new();
    let mut s = d.open();
    for config in [
        json!({"limits":{"cost_micros":0}}),
        json!({"limits":{"tokens":1}}),
    ] {
        let (_, id) = run(&mut s, config);
        assert!(s.reserve(&id, "call", &digest(b"")).is_err());
        assert_eq!(s.run(&id).unwrap().spent, 0);
    }
}
#[test]
fn future_db_rejected() {
    let d = D::new();
    let s = d.open();
    let db = d
        .data
        .read_dir()
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path()
        .join("project.sqlite");
    drop(s);
    rusqlite::Connection::open(db)
        .unwrap()
        .pragma_update(None, "user_version", 1000)
        .unwrap();
    assert!(Store::open(&d.data, &d.project).is_err());
}
#[test]
fn upgrade_from_v1_is_backed_up_and_data_survives() {
    let d = D::new();
    let vault = d.data.join(digest(d.project.to_str().unwrap().as_bytes()));
    std::fs::create_dir_all(&vault).unwrap();
    let c = rusqlite::Connection::open(vault.join("project.sqlite")).unwrap();
    c.execute_batch(include_str!("../src/migration1.sql"))
        .unwrap();
    c.pragma_update(None, "user_version", 1).unwrap();
    drop(c);
    drop(d.open());
    assert!(vault.read_dir().unwrap().any(|e| {
        e.unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with("pre-v1-")
    }));
}
#[test]
fn artifact_integrity_under_corruption() {
    let d = D::new();
    let mut s = d.open();
    let (_, id) = run(&mut s, json!({}));
    let h = s.put_artifact(&id, "shot", "text/plain", b"good").unwrap();
    assert!(s.put_artifact(&id, "shot", "text/plain", b"bad").is_err());
    let db = d.data.read_dir().unwrap().next().unwrap().unwrap().path();
    std::fs::write(db.join("blobs").join(h), "altered").unwrap();
    assert!(s.artifact(&id, "shot").is_err());
}
#[test]
fn fts_and_fallback_keep_negatives_separate_and_handle_updates() {
    for fts in [true, false] {
        let d = D::new();
        let mut s = Store::open_with_fts(&d.data, &d.project, fts).unwrap();
        let good = seed("local-pos", "direct", "lezione");
        let bad = seed("local-neg", "negative", "lezione");
        s.put_refs(&[good.clone(), bad.clone()]).unwrap();
        s.put_refs(&[good.clone(), bad]).unwrap();
        assert_eq!(s.refs(false).unwrap().len(), 1);
        assert_eq!(s.refs(true).unwrap().len(), 1);
        assert!(s.search_refs("  ", false, 5).unwrap().is_empty());
        assert_eq!(
            s.search_refs("agenda OR ** --", false, 10).unwrap()[0].id,
            "local-pos"
        );
        assert_eq!(
            s.search_refs("agenda", true, 10).unwrap()[0].id,
            "local-neg"
        );
        s.put_refs(&[seed("local-pos", "cross_domain", "prenotazione")])
            .unwrap();
        assert_eq!(s.refs(false).unwrap()[0].role, "cross_domain");
        assert!(s.search_refs("lezione", false, 5).unwrap().is_empty());
        assert_eq!(s.search_refs("prenotazione", false, 5).unwrap().len(), 1);
    }
}
#[test]
fn current_catalogue_filters_before_limit_and_preserves_history() {
    for fts in [true, false] {
        let d = D::new();
        let mut s = Store::open_with_fts(&d.data, &d.project, fts).unwrap();
        assert_eq!(s.fts_available(), fts);
        let mut previous: Vec<_> = (0..50)
            .map(|i| {
                let mut r = seed(&format!("a-retired-{i:02}"), "direct", "catalogue-v1");
                r.task = "fioritura fioritura".into();
                r.summary = "Old fioritura fioritura".into();
                r
            })
            .collect();

        let active = |id: &str| {
            let mut r = seed(id, "direct", "catalogue-v2");
            r.task = "select an opening".into();
            r.summary = "A study of fioritura".into();
            r
        };
        let first = active("z-live-first");
        let second = active("z-live-second");
        previous.extend([first.clone(), second.clone()]);
        s.put_refs(&previous).unwrap();
        let current = [second.clone(), first.clone()];
        s.put_refs(&current).unwrap();
        let historical = s.search_refs("fioritura", false, 50).unwrap();
        assert_eq!(historical.len(), 50);
        assert!(historical.iter().all(|r| r.id.starts_with("a-retired-")));

        let visible = s
            .search_current_refs("fioritura", false, 50, &current)
            .unwrap();
        assert_eq!(
            visible.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(),
            ["z-live-first", "z-live-second"]
        );
        let top = s
            .search_current_refs("fioritura", false, 1, &current)
            .unwrap();
        assert_eq!(top.len(), 1);
        assert_eq!((&top[0].id, &top[0].digest), (&first.id, &first.digest));
        assert!(
            s.search_current_refs("fioritura", false, 0, &current)
                .unwrap()
                .is_empty()
        );
        assert!(
            s.search_current_refs("  ", false, 5, &current)
                .unwrap()
                .is_empty()
        );
        assert!(
            s.search_current_refs("fioritura", false, 5, &[])
                .unwrap()
                .is_empty()
        );
        let mut changed_bytes = first.clone();
        changed_bytes.digest = digest(b"new content not yet in the index");
        assert!(
            s.search_current_refs("fioritura", false, 5, &[changed_bytes])
                .unwrap()
                .is_empty()
        );

        let mut large: Vec<_> = (0..1200)
            .map(|i| {
                seed(
                    &format!("draft-{i:04}"),
                    "direct",
                    "not present in this vault",
                )
            })
            .collect();
        large.push(first.clone());
        let from_large = s
            .search_current_refs("fioritura", false, 50, &large)
            .unwrap();
        assert_eq!(from_large.len(), 1);
        assert_eq!(
            (&from_large[0].id, &from_large[0].digest),
            (&first.id, &first.digest)
        );
        assert_eq!(
            s.search_current_refs("fioritura", false, 50, &[first.clone(), first.clone()])
                .unwrap_err()
                .to_string(),
            "DUPLICATE_REFERENCE_ID"
        );
        let mut malformed = first.clone();
        malformed.digest = "not-a-digest".into();
        assert!(
            s.search_current_refs("fioritura", false, 50, &[malformed])
                .is_err()
        );
        assert_eq!(
            s.search_current_refs("fioritura", false, 50, &vec![first; 10_001])
                .unwrap_err()
                .to_string(),
            "REFERENCE_BATCH_TOO_LARGE"
        );
        // Nothing deleted: history search still returns the old rows.
        assert_eq!(s.refs(false).unwrap().len(), 52);
        assert_eq!(s.search_refs("fioritura", false, 50).unwrap(), historical);
    }
}

#[test]
fn references_batch_rollback_and_fts_repair() {
    let d = D::new();
    let mut s = Store::open_with_fts(&d.data, &d.project, false).unwrap();
    let good = seed("local-positive", "direct", "ok");
    let mut bad = seed("local-negative", "negative", "no");
    bad.rights = "unverified".into();
    assert!(s.put_refs(&[good.clone(), bad]).is_err());
    assert!(s.refs(false).unwrap().is_empty());
    s.put_refs(&[good]).unwrap();
    drop(s);
    let s = d.open();
    assert!(s.fts_available());
    assert_eq!(s.search_refs("agenda", false, 10).unwrap().len(), 1);
    drop(s);
    let mut no = Store::open_with_fts(&d.data, &d.project, false).unwrap();
    assert!(!no.fts_available());
    assert!(no.put_refs(&[seed("x", "direct", "hi")]).is_err());
}
#[test]
fn snapshot_absent_and_symlink_refusal() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    let snap = s
        .save_snapshot(&r, "orig", &["new/index.html".into()])
        .unwrap();
    assert_eq!(snap.files["new/index.html"], None);
    for path in [
        "../bad",
        "/home",
        "x/../../a",
        ".env",
        "secrets/private.pem",
        "src/.git/config",
    ] {
        assert!(s.save_snapshot(&r, "bad", &[path.into()]).is_err())
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&d.data, d.project.join("oops")).unwrap();
        assert!(
            s.save_snapshot(&r, "outside", &["oops/file.txt".into()])
                .is_err()
        );
    }
}
fn ready_assessment(s: &mut Store, r: &str, paths: &[&str], new: &[&str]) -> Assessment {
    let ps = paths.iter().map(|p| p.to_string()).collect::<Vec<_>>();
    s.save_snapshot(r, "original", &ps).unwrap();
    let proposed: BTreeMap<_, _> = paths
        .iter()
        .zip(new)
        .map(|(p, v)| (p.to_string(), Some(v.as_bytes().to_vec())))
        .collect();
    s.proposed_snapshot(r, "snapshot", &proposed).unwrap();
    s.candidate(r, "candidate", None, "snapshot", None).unwrap();
    s.put_artifact(r, "proof", "application/json", b"{\"result\":true}")
        .unwrap();
    let proof = s
        .bind_evidence(r, "candidate", "proof", "/", "ready", "390x844")
        .unwrap();
    for p in [
        Phase::Brief,
        Phase::Research,
        Phase::Concepts,
        Phase::Prototypes,
        Phase::Arena,
        Phase::Implement,
        Phase::Capture,
        Phase::Critique,
        Phase::Decide,
        Phase::Finalize,
        Phase::Report,
    ] {
        s.transition(r, p).unwrap();
    }
    Assessment {
        candidate: CandidateIdentity {
            run_id: r.into(),
            candidate_id: "candidate".into(),
            snapshot: proof.snapshot.clone(),
        },
        required: BTreeSet::from(["P1".to_string()]),
        checks: vec![Check {
            id: "P1".into(),
            result: CheckState::Passed,
            proof: Some(proof.clone()),
        }],
        regressions: vec![],
        gates: DesignGates {
            reviewed_sources: Some(proof.clone()),
            distinct_concepts: 2,
            independent_review: Some(proof.clone()),
            decisive_comparison: Some(proof.clone()),
            technical_verification: Some(proof),
            ..Default::default()
        },
    }
}
#[cfg(target_os = "linux")]
fn approved(s: &mut Store, r: &str, paths: &[&str], new: &[&str]) {
    let a = ready_assessment(s, r, paths, new);
    assert_eq!(s.finalize_assessment(&a).unwrap().verdict, Verdict::Pass);
}
#[cfg(target_os = "linux")]
#[test]
fn real_apply_and_undo_preserve_scope_and_concurrent_user_edits() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    std::fs::write(d.project.join("index.html"), "old").unwrap();
    let paths = ["index.html", "styles/new.css"];
    approved(&mut s, &r, &paths, &["new", "css"]);
    assert!(
        s.apply(&r, "original", &BTreeSet::from(["index.html".into()]))
            .is_err()
    );
    let allowed = paths.map(str::to_string).into_iter().collect();
    let receipt = s.apply(&r, "original", &allowed).unwrap();
    assert_eq!(
        std::fs::read_to_string(d.project.join("index.html")).unwrap(),
        "new"
    );
    assert_eq!(
        std::fs::read_to_string(d.project.join("styles/new.css")).unwrap(),
        "css"
    );
    std::fs::write(d.project.join("index.html"), "user").unwrap();
    assert!(s.restore_snapshot(&r, &receipt.journal, &allowed).is_err());
    assert_eq!(
        std::fs::read_to_string(d.project.join("index.html")).unwrap(),
        "user"
    );
    std::fs::write(d.project.join("index.html"), "new").unwrap();
    s.restore_snapshot(&r, &receipt.journal, &allowed).unwrap();
    assert_eq!(
        std::fs::read_to_string(d.project.join("index.html")).unwrap(),
        "old"
    );
    assert!(!d.project.join("styles/new.css").exists());
}
#[cfg(target_os = "linux")]
#[test]
fn late_edits_block_all_files_before_apply() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    let paths = ["a.txt", "b.txt"];
    std::fs::write(d.project.join("a.txt"), "before").unwrap();
    approved(&mut s, &r, &paths, &["new", "new"]);
    std::fs::write(d.project.join("b.txt"), "external").unwrap();
    assert!(
        s.apply(
            &r,
            "original",
            &paths.map(str::to_string).into_iter().collect()
        )
        .is_err()
    );
    assert_eq!(
        std::fs::read_to_string(d.project.join("a.txt")).unwrap(),
        "before"
    );
}
#[test]
fn insufficient_or_unbound_verdict_cannot_apply() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    assert!(
        s.set_state(
            &r,
            RunState::Completed,
            Some(Verdict::Pass),
            "model said yes"
        )
        .is_err()
    );
    assert!(s.apply(&r, "a", &BTreeSet::new()).is_err());
}
#[cfg(target_os = "linux")]
#[test]
fn crash_after_first_swap_and_before_second_install_is_resumable() {
    // Reconstruct the durable on-disk boundary produced by the per-file journal:
    // first change committed; second original inode archived; proposed file not installed.
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    let paths = ["one.txt", "two.txt"];
    for p in paths {
        std::fs::write(d.project.join(p), "original").unwrap()
    }
    approved(&mut s, &r, &paths, &["updated one", "updated two"]);
    let vault = d.data.read_dir().unwrap().next().unwrap().unwrap().path();
    let key = s.project_id().to_owned();
    drop(s);
    let id = "recoverable";
    let c = rusqlite::Connection::open(vault.join("project.sqlite")).unwrap();
    let prepared = json!({"project":key,"changes":[{"path":"one.txt","before":digest(b"original"),"after":digest(b"updated one"),"slot":"first"},{"path":"two.txt","before":digest(b"original"),"after":digest(b"updated two"),"slot":"second"}]});
    c.execute(
        "INSERT INTO apply_journals VALUES(?1,?2,?3,'prepared',1)",
        rusqlite::params![id, r, prepared.to_string()],
    )
    .unwrap();
    drop(c);
    std::fs::rename(
        d.project.join("one.txt"),
        vault.join("recovery/.design-harness-first-before"),
    )
    .unwrap();
    std::fs::write(d.project.join("one.txt"), "updated one").unwrap();
    std::fs::rename(
        d.project.join("two.txt"),
        vault.join("recovery/.design-harness-second-before"),
    )
    .unwrap();
    let mut s = d.open();
    assert_eq!(
        s.journals(&r).unwrap()[0],
        ("recoverable".to_owned(), "prepared".to_owned())
    );
    let done = s.resume_journal(id).unwrap();
    assert_eq!(done.changed, paths);
    assert_eq!(
        std::fs::read_to_string(d.project.join("two.txt")).unwrap(),
        "updated two"
    );
    let allowed = paths.map(str::to_string).into_iter().collect();
    s.restore_snapshot(&r, id, &allowed).unwrap();
    assert_eq!(
        std::fs::read_to_string(d.project.join("one.txt")).unwrap(),
        "original"
    );
    assert_eq!(std::fs::read_dir(&d.project).unwrap().count(), 2); // no original bytes leaked into tracked source
}
#[test]
fn historical_v1_run_survives_migration() {
    let d = D::new();
    let vault = d.data.join(digest(d.project.to_str().unwrap().as_bytes()));
    std::fs::create_dir_all(&vault).unwrap();
    let db = vault.join("project.sqlite");
    let c = rusqlite::Connection::open(db).unwrap();
    c.execute_batch(include_str!("../src/migration1.sql"))
        .unwrap();
    c.execute("INSERT INTO runs(id,phase,state,input_hash,cfg,spent,cap,created_at,verdict) VALUES('legacy','report','completed',?1,'{\"mode\":\"research\"}',2,3,'2026-01-03T11:12:13Z','INFO')",[digest(b"old")]).unwrap();
    c.pragma_update(None, "user_version", 1).unwrap();
    drop(c);
    let s = d.open();
    let old = s.run("legacy").unwrap();
    assert_eq!(old.verdict, Some(Verdict::Info));
    assert_eq!(old.mode, Mode::Research);
    assert_eq!(s.runs(&old.session_id).unwrap().len(), 1);
    assert_eq!(old.spent, 2);
}
#[test]
fn bounds_charge_only_enforceable_maxima_and_do_not_create_free_unknowns() {
    use design_harness_store::CallBounds;
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(
        &mut s,
        json!({"limits":{"turns":2,"tokens":100,"cost_micros":5}}),
    );
    let h = digest(b"");
    let bound = CallBounds {
        turns: Some(1),
        tokens: Some(50),
        cost_micros: Some(3),
    };
    assert_eq!(
        s.reserve_bounded(&r, "one", &h, bound).unwrap(),
        Reservation::Granted
    );
    assert!(s.reserve_bounded(&r, "two", &h, bound).is_err());
    assert!(
        s.reserve_bounded(
            &r,
            "three",
            &h,
            CallBounds {
                tokens: None,
                ..bound
            }
        )
        .is_err()
    );
    assert_eq!(s.reserved_usage(&r).unwrap().cost_micros, Some(3));
    assert_eq!(s.reserved_usage(&r).unwrap().calls, 1);
    let (_, r2) = run(&mut s, json!({}));
    s.reserve(&r2, "unknown", &h).unwrap();
    assert_eq!(s.reserved_usage(&r2).unwrap().cost_micros, None);
}
#[test]
fn committed_bounds_always_fit_sqlite_totals() {
    use design_harness_store::{CallBounds, Error};
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({"limits":{"cost_micros":u64::MAX}}));
    let h = digest(b"job");
    let maximum = CallBounds {
        cost_micros: Some(i64::MAX as u64),
        tokens: Some(i64::MAX as u64),
        ..Default::default()
    };
    s.reserve_bounded(&r, "large", &h, maximum).unwrap();
    for (tokens, cost) in [(0, 1), (1, 0)] {
        let next = CallBounds {
            tokens: Some(tokens),
            cost_micros: Some(cost),
            ..Default::default()
        };
        assert!(matches!(
            s.reserve_bounded(&r, "small", &h, next),
            Err(Error::Guard("RESOURCE_BOUND_RANGE"))
        ));
    }
    assert_eq!(
        s.reserved_usage(&r).unwrap().cost_micros,
        maximum.cost_micros
    );
    assert_eq!(s.run(&r).unwrap().spent, 1);
}
#[test]
fn concurrent_repairs_cannot_spend_the_final_review() {
    use design_harness_store::{CallBounds, Error};
    use std::{sync::Barrier, thread, time::Duration};

    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({"limits":{"calls":3,"cost_micros":12}}));
    let (_, capped) = run(&mut s, json!({"limits":{"cost_micros":8}}));
    for phase in [
        Phase::Brief,
        Phase::Research,
        Phase::Concepts,
        Phase::Prototypes,
        Phase::Arena,
        Phase::Implement,
        Phase::Capture,
        Phase::Critique,
        Phase::Decide,
        Phase::Repair,
    ] {
        s.transition(&r, phase).unwrap();
    }
    drop(s);

    let h = digest(b"job");
    let bound = CallBounds {
        cost_micros: Some(4),
        ..Default::default()
    };
    let race = |id: &str, expected| {
        let start = Barrier::new(3);
        let compete = |key| {
            start.wait();
            // The vault is single-writer. Release it before work, leaving the claim in flight.
            for _ in 0..500 {
                match Store::open(&d.data, &d.project) {
                    Err(Error::Guard("PROJECT_BUSY")) => thread::sleep(Duration::from_millis(10)),
                    other => return other.unwrap().reserve_bounded(id, key, &h, bound),
                }
            }
            panic!("writer lock was not released")
        };
        thread::scope(|scope| {
            let workers = ["a", "b", "c"].map(|key| scope.spawn(move || compete(key)));
            let results = workers.map(|worker| worker.join().unwrap());
            assert_eq!(
                results
                    .iter()
                    .filter(|v| matches!(v, Ok(Reservation::Granted)))
                    .count(),
                2,
                "{results:?}"
            );
            assert!(
                results
                    .iter()
                    .any(|v| matches!(v, Err(Error::Guard(code)) if *code == expected))
            );
        });
    };
    race(&r, "FINAL_VERIFICATION_RESERVE");
    race(&capped, "COST_LIMIT_OR_UNENFORCEABLE");
    let mut s = d.open();
    assert_eq!(s.reserved_usage(&capped).unwrap().cost_micros, Some(8));
    assert_eq!(s.reserved_usage(&r).unwrap().cost_micros, Some(8));
    s.transition(&r, Phase::Capture).unwrap();
    assert!(matches!(
        s.reserve_bounded(&r, "repeat", &h, bound),
        Err(Error::Guard("FINAL_VERIFICATION_RESERVE"))
    ));
    s.transition(&r, Phase::Critique).unwrap();
    assert!(s.reserve(&r, "unknown", &h).is_err());
    assert!(
        s.reserve_bounded(
            &r,
            "expensive",
            &h,
            CallBounds {
                cost_micros: Some(5),
                ..bound
            }
        )
        .is_err()
    );
    assert_eq!(
        s.reserve_bounded(&r, "final", &h, bound).unwrap(),
        Reservation::Granted
    );
    assert_eq!(s.reserved_usage(&r).unwrap().cost_micros, Some(12));
    assert_eq!(s.run(&r).unwrap().spent, 3);
    let free = CallBounds {
        cost_micros: Some(0),
        ..bound
    };
    assert!(matches!(
        s.reserve_bounded(&r, "extra", &h, free),
        Err(Error::Guard("CALL_LIMIT"))
    ));
}
#[test]
fn final_call_capacity_is_preserved() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({"limits":{"calls":3}}));
    let h = digest(b"");
    s.reserve(&r, "one", &h).unwrap();
    s.reserve(&r, "two", &h).unwrap();
    assert!(s.reserve(&r, "three", &h).is_err());
    for ph in [
        Phase::Brief,
        Phase::Research,
        Phase::Concepts,
        Phase::Prototypes,
        Phase::Arena,
        Phase::Implement,
        Phase::Capture,
        Phase::Critique,
    ] {
        s.transition(&r, ph).unwrap()
    }
    assert_eq!(s.reserve(&r, "final", &h).unwrap(), Reservation::Granted);
}
#[test]
fn a_capture_id_cannot_be_relabelled_for_another_candidate() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    s.save_snapshot(&r, "s", &["doc.txt".into()]).unwrap();
    s.candidate(&r, "a", None, "s", None).unwrap();
    s.candidate(&r, "b", None, "s", None).unwrap();
    s.put_artifact(&r, "first-image", "image/png", b"fixture")
        .unwrap();
    s.bind_evidence(&r, "a", "first-image", "/", "ready", "390x844")
        .unwrap();
    assert!(
        s.bind_evidence(&r, "b", "first-image", "/", "ready", "390x844")
            .is_err()
    );
}

#[test]
fn refusal_creates_no_private_dir_in_project_or_dangling_db_targets() {
    let d = D::new();
    let bad = d.project.join("new/private");
    assert!(Store::open(&bad, &d.project).is_err());
    assert!(!d.project.join("new").exists());
    #[cfg(unix)]
    {
        let vault = d.data.join(digest(d.project.to_str().unwrap().as_bytes()));
        std::fs::create_dir_all(&vault).unwrap();
        let outside = d.project.join("unrelated-db");
        std::os::unix::fs::symlink(&outside, vault.join("project.sqlite")).unwrap();
        assert!(Store::open(&d.data, &d.project).is_err());
        assert!(!outside.exists());
    }
}
fn image_bytes(color: u8) -> Vec<u8> {
    let mut data = vec![];
    {
        let mut enc = png::Encoder::new(&mut data, 2, 2);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        enc.write_header()
            .unwrap()
            .write_image_data(&[color; 12])
            .unwrap();
    }
    data
}
fn assessment_pair(mode: &str) -> Result<Verdict, design_harness_store::Error> {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    let mut a = ready_assessment(&mut s, &r, &["index.html"], &["new"]);
    a.gates.required_reference = true;
    if mode != "missing" {
        let media = if mode == "metadata" {
            "text/plain"
        } else {
            "image/png"
        };
        let li = if mode == "fake" {
            b"plain text".to_vec()
        } else {
            image_bytes(0)
        };
        let ri = if mode == "fake" {
            b"other text".to_vec()
        } else {
            image_bytes(255)
        };
        s.put_artifact(&r, "left", media, &li)?;
        s.put_artifact(&r, "right", media, &ri)?;
        let mut left = s.bind_evidence(&r, "candidate", "left", "/home", "ready", "390x844")?;
        let right = s.bind_evidence(
            &r,
            "candidate",
            "right",
            "/app",
            "ready",
            if mode == "different" {
                "1440x900"
            } else {
                "390x844"
            },
        )?;
        left.artifacts.extend(right.artifacts);
        a.gates.compared_reference = Some(left);
    }
    Ok(s.finalize_assessment(&a)?.verdict)
}
#[test]
fn visual_pair_two_decoded_captures_or_explicitly_missing() {
    assert_eq!(assessment_pair("pair").unwrap(), Verdict::Pass);
    assert_eq!(assessment_pair("missing").unwrap(), Verdict::Open);
}
#[test]
fn text_masquerading_as_visual_or_wrong_view_is_rejected() {
    for mode in ["metadata", "fake", "different"] {
        assert!(assessment_pair(mode).is_err(), "{mode}");
    }
}

#[test]
#[cfg(target_os = "linux")]
fn unchanged_dependency_must_still_match_when_only_index_is_allowed() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    std::fs::write(d.project.join("index.html"), "old").unwrap();
    std::fs::write(d.project.join("style.css"), "current").unwrap();
    approved(
        &mut s,
        &r,
        &["index.html", "style.css"],
        &["new", "current"],
    );
    let allow = BTreeSet::from(["index.html".into()]);
    std::fs::write(d.project.join("style.css"), "user").unwrap();
    assert!(s.apply(&r, "original", &allow).is_err());
    assert_eq!(
        std::fs::read_to_string(d.project.join("index.html")).unwrap(),
        "old"
    );
    std::fs::write(d.project.join("style.css"), "current").unwrap();
    let result = s.apply(&r, "original", &allow).unwrap();
    assert_eq!(result.changed.as_slice(), ["index.html"]);
    assert_eq!(
        std::fs::read_to_string(d.project.join("style.css")).unwrap(),
        "current"
    );
}

#[test]
#[cfg(target_os = "linux")]
fn selective_rollback_does_not_touch_an_unselected_external_edit() {
    let d = D::new();
    let mut s = d.open();
    let (_, r) = run(&mut s, json!({}));
    let paths = ["index.html", "theme.css"];
    for path in paths {
        std::fs::write(d.project.join(path), "old").unwrap();
    }
    approved(&mut s, &r, &paths, &["updated entry", "updated theme"]);
    let allow = paths.map(str::to_string).into_iter().collect();
    let receipt = s.apply(&r, "original", &allow).unwrap();
    std::fs::write(d.project.join("theme.css"), "designer's edit").unwrap();
    let part = s
        .restore_selected(
            &r,
            &receipt.journal,
            &BTreeSet::from(["index.html".into()]),
            &allow,
        )
        .unwrap();
    assert_eq!(part.changed.as_slice(), ["index.html"]);
    assert_eq!(
        std::fs::read_to_string(d.project.join("theme.css")).unwrap(),
        "designer's edit"
    );
    assert_eq!(
        std::fs::read_to_string(d.project.join("index.html")).unwrap(),
        "old"
    );
    assert!(s.restore_snapshot(&r, &receipt.journal, &allow).is_err());
}

fn closed(s: &mut Store, id: &str) {
    s.set_state(
        id,
        RunState::Completed,
        Some(Verdict::Open),
        "coverage pending",
    )
    .unwrap();
}
#[test]
fn purge_preserves_original_material_and_its_working_png() {
    let d = D::new();
    let mut store = d.open();
    let (_, run_id) = run(&mut store, json!({}));
    let png = image_bytes(34);
    // Opaque fixture. The worker tests cover decoding before registration.
    let original = b"private encoded original";
    let record = json!({"id":"logo","client":store.project_id(),"sha256":digest(&png),
        "original":{"format":"webp","sha256":digest(original)}});
    assert!(
        store
            .add_visual_source_with_original(&record, &png, Some(b"changed"))
            .is_err()
    );
    store
        .add_visual_source_with_original(&record, &png, Some(original))
        .unwrap();
    store
        .put_artifact(&run_id, "copy", "image/webp", original)
        .unwrap();
    store
        .put_artifact(&run_id, "work", "image/png", &png)
        .unwrap();
    closed(&mut store, &run_id);
    let receipt = store.purge_run_evidence(&run_id).unwrap();
    assert_eq!(receipt.protected_or_shared_blobs, 2);
    drop(store);
    let store = d.open();
    assert_eq!(store.read_blob(&digest(original)).unwrap(), original);
    assert_eq!(store.read_blob(&digest(&png)).unwrap(), png);
}
#[test]
fn explicit_purge_is_idempotent_and_keeps_shared_and_snapshotted_bytes() {
    let d = D::new();
    let mut s = d.open();
    let (_, a) = run(&mut s, json!({}));
    let (_, b) = run(&mut s, json!({}));
    let private = s
        .put_artifact(&a, "capture", "image/png", b"run A unique capture")
        .unwrap();
    let shared = s
        .put_artifact(&a, "shared", "application/zip", b"both runs hold")
        .unwrap();
    s.put_artifact(&b, "own", "application/zip", b"both runs hold")
        .unwrap();
    let indirect = s
        .put_artifact(
            &a,
            "also-project-file",
            "text/plain",
            b"another snapshot owns me",
        )
        .unwrap();
    s.proposed_snapshot(
        &b,
        "baseline",
        &BTreeMap::from([(
            "index.html".into(),
            Some(b"another snapshot owns me".to_vec()),
        )]),
    )
    .unwrap();
    assert!(s.purge_run_evidence(&a).is_err());
    assert!(s.evidence_purge(&a).unwrap().is_none());
    closed(&mut s, &a);
    let receipt = s.purge_run_evidence(&a).unwrap();
    assert_eq!(receipt.status, "finished");
    assert_eq!(receipt.detached_artifacts, 3);
    assert_eq!(receipt.absent_blobs, 1);
    assert_eq!(receipt.absent_bytes, 20);
    assert_eq!(receipt.protected_or_shared_blobs, 2);
    drop(s);
    let mut s = d.open();
    assert_eq!(s.purge_run_evidence(&a).unwrap(), receipt);
    assert_eq!(s.evidence_purge(&a).unwrap(), Some(receipt));
    assert!(s.evidence_purge(&b).unwrap().is_none());
    assert!(s.read_blob(&private).is_err());
    assert!(s.artifact(&a, "shared").is_err());
    assert_eq!(s.read_blob(&shared).unwrap(), b"both runs hold");
    assert_eq!(s.artifact(&b, "own").unwrap(), b"both runs hold");
    assert_eq!(s.read_blob(&indirect).unwrap(), b"another snapshot owns me");
    assert!(s.resume(&a, &digest(b"brief")).is_err());
    assert!(
        s.put_artifact(&a, "no", "text/plain", b"never save this")
            .is_err()
    );
    assert!(s.read_blob(&digest(b"never save this")).is_err());
    assert!(
        s.proposed_snapshot(
            &a,
            "later",
            &BTreeMap::from([(
                "index.html".into(),
                Some(b"never save new snapshot".to_vec())
            )])
        )
        .is_err()
    );
    assert!(s.read_blob(&digest(b"never save new snapshot")).is_err());
    assert!(s.retention_candidates(0).is_err());
    assert!(s.retention_candidates(30).unwrap().is_empty());
}
#[test]
fn interrupted_purge_rechecks_before_unlinking_or_finishing() {
    let d = D::new();
    let mut s = d.open();
    let (_, a) = run(&mut s, json!({}));
    let (_, b) = run(&mut s, json!({}));
    let sha = s
        .put_artifact(&a, "test", "application/zip", b"original backup")
        .unwrap();
    closed(&mut s, &a);
    let vault = d.data.read_dir().unwrap().next().unwrap().unwrap().path();
    let blob = vault.join("blobs").join(&sha);
    std::fs::write(&blob, b"different bytes").unwrap();
    assert!(s.purge_run_evidence(&a).is_err());
    assert_eq!(s.evidence_purge(&a).unwrap().unwrap().status, "prepared");
    assert_eq!(std::fs::read(&blob).unwrap(), b"different bytes");
    drop(s);
    std::fs::write(&blob, b"original backup").unwrap();
    let mut s = d.open();
    s.put_artifact(
        &b,
        "registered-between-attempts",
        "application/zip",
        b"original backup",
    )
    .unwrap();
    let receipt = s.purge_run_evidence(&a).unwrap();
    assert_eq!(receipt.absent_blobs, 0);
    assert_eq!(receipt.protected_or_shared_blobs, 1);
    assert_eq!(std::fs::read(blob).unwrap(), b"original backup");
}
#[cfg(target_os = "linux")]
#[test]
fn purged_pass_never_applies_and_active_recovery_is_never_purged() {
    let d = D::new();
    let mut s = d.open();
    let (_, a) = run(&mut s, json!({}));
    approved(&mut s, &a, &["index.html"], &["new"]);
    let allow = BTreeSet::from(["index.html".into()]);
    s.purge_run_evidence(&a).unwrap();
    assert!(s.apply(&a, "original", &allow).is_err());
    assert!(s.best(&a).unwrap().is_none());
    assert!(!d.project.join("index.html").exists());
    let (_, b) = run(&mut s, json!({}));
    approved(&mut s, &b, &["index.html"], &["second"]);
    let j = s.apply(&b, "original", &allow).unwrap();
    assert!(s.purge_run_evidence(&b).is_err());
    assert!(s.evidence_purge(&b).unwrap().is_none());
    s.restore_snapshot(&b, &j.journal, &allow).unwrap();
    assert!(!d.project.join("index.html").exists());
}

#[test]
fn final_seconds_are_held_once_across_retries_and_resume() {
    let d = D::new();
    let mut s = d.open();
    let (_, id) = run(&mut s, json!({"limits":{"minutes":2,"final_seconds":80}}));
    let h = digest(b"job");
    let first = s.work_time_remaining(&id).unwrap().as_secs();
    assert!(first <= 40);
    s.reserve(&id, "one", &h).unwrap();
    assert_eq!(s.reserve(&id, "one", &h).unwrap(), Reservation::Uncertain);
    closed(&mut s, &id);
    let child = s.resume(&id, &digest(b"brief")).unwrap();
    assert!(s.work_time_remaining(&child).unwrap().as_secs() <= first);
    for phase in [
        Phase::Brief,
        Phase::Research,
        Phase::Concepts,
        Phase::Prototypes,
        Phase::Arena,
        Phase::Implement,
        Phase::Capture,
    ] {
        s.transition(&child, phase).unwrap();
    }
    assert!(s.final_capture_time_remaining(&child).unwrap().as_secs() > first);
    assert!(s.work_time_remaining(&child).unwrap().as_secs() <= first);
    s.transition(&child, Phase::Critique).unwrap();
    assert!(s.work_time_remaining(&child).unwrap().as_secs() > first);
    let (_, only_final) = run(&mut s, json!({"limits":{"minutes":1,"final_seconds":60}}));
    assert!(s.reserve(&only_final, "blocked", &h).is_err());
    assert_eq!(s.run(&only_final).unwrap().spent, 0);
}
#[test]
fn budget_deadline_stops_new_local_work_even_without_a_provider() {
    let d = D::new();
    let mut s = d.open();
    let (_, id) = run(&mut s, json!({"limits":{"minutes":0}}));
    assert!(s.work_time_remaining(&id).is_err());
    assert!(s.transition(&id, Phase::Brief).is_err());
    assert_eq!(s.run(&id).unwrap().phase, Phase::Preflight);
    closed(&mut s, &id);
    assert_eq!(s.run(&id).unwrap().verdict, Some(Verdict::Open));
}

#[test]
fn retention_only_lists_old_terminal_evidence_never_runs_implicitly() {
    let d = D::new();
    let mut s = d.open();
    let (_, old) = run(&mut s, json!({}));
    let (_, active) = run(&mut s, json!({}));
    let (_, recent) = run(&mut s, json!({}));
    closed(&mut s, &old);
    closed(&mut s, &recent);
    drop(s);
    let vault = d.data.read_dir().unwrap().next().unwrap().unwrap().path();
    let c = rusqlite::Connection::open(vault.join("project.sqlite")).unwrap();
    c.execute(
        "UPDATE events SET ts='2020-01-02T03:04:05Z' WHERE run_id IN (?1,?2)",
        rusqlite::params![old, active],
    )
    .unwrap();
    drop(c);
    let s = d.open();
    assert_eq!(s.retention_candidates(30).unwrap(), vec![old.clone()]);
    assert!(s.evidence_purge(&old).unwrap().is_none());
}

#[test]
#[cfg(target_os = "linux")]
fn journal_inventory_is_persistent_scoped_and_distinguishes_undo_receipt() {
    use design_harness_store::{JournalKind, JournalState};
    let d = D::new();
    let mut s = d.open();
    let (_, a) = run(&mut s, json!({}));
    let (_, b) = run(&mut s, json!({}));
    std::fs::write(d.project.join("index.html"), "original").unwrap();
    approved(&mut s, &a, &["index.html"], &["updated"]);
    let allow = BTreeSet::from(["index.html".into()]);
    let first = s.apply(&a, "original", &allow).unwrap();
    drop(s);
    let mut s = d.open();
    let js = s.journals_for_run(&a).unwrap();
    assert_eq!(js.len(), 1);
    assert_eq!(js[0].id, first.journal);
    assert_eq!(js[0].state, JournalState::Applied);
    assert_eq!(js[0].kind, JournalKind::Apply);
    assert!(js[0].can_undo && !js[0].can_resume);
    assert_eq!(
        serde_json::to_value(&js[0]).unwrap(),
        json!({"id":first.journal,"state":"applied","kind":"apply","source_journal":null,"can_resume":false,"can_undo":true})
    );
    assert!(s.journals_for_run(&b).unwrap().is_empty());
    assert!(s.resume_run_journal(&b, &first.journal).is_err());
    let undo = s.restore_snapshot(&a, &first.journal, &allow).unwrap();
    let js = s.journals_for_run(&a).unwrap();
    assert_eq!(js[0].state, JournalState::Reverted);
    assert_eq!(js[1].id, undo.journal);
    assert_eq!(js[1].kind, JournalKind::Restore);
    assert_eq!(
        js[1].source_journal.as_deref(),
        Some(first.journal.as_str())
    );
    assert!(!js.iter().any(|j| j.can_undo || j.can_resume));
    assert!(
        s.purge_run_evidence(&a).is_ok(),
        "completed undo does not keep evidence locked unnecessarily"
    );
    assert_eq!(
        std::fs::read_to_string(d.project.join("index.html")).unwrap(),
        "original"
    );
}

#[test]
#[cfg(target_os = "linux")]
fn prepared_reverse_journal_recovers_both_receipts_or_exposes_conflict() {
    use design_harness_store::{JournalKind, JournalState};
    let d = D::new();
    let mut s = d.open();
    let (_, a) = run(&mut s, json!({}));
    let p = d.project.join("index.html");
    std::fs::write(&p, "original").unwrap();
    approved(&mut s, &a, &["index.html"], &["updated"]);
    let allow = BTreeSet::from(["index.html".into()]);
    let first = s.apply(&a, "original", &allow).unwrap();
    let project = s.project_id().to_owned();
    drop(s);
    let vault = d.data.read_dir().unwrap().next().unwrap().unwrap().path();
    let conn = rusqlite::Connection::open(vault.join("project.sqlite")).unwrap();
    let reverse = json!({"project":project,"changes":[{"path":"index.html","before":digest(b"updated"),"after":digest(b"original"),"slot":"restored"}],"kind":"restore","source_journal":first.journal,"reverts_source":true});
    conn.execute(
        "INSERT INTO apply_journals VALUES('interrupted',?1,?2,'prepared',9999999999)",
        rusqlite::params![a, reverse.to_string()],
    )
    .unwrap();
    drop(conn);
    // Disk already reached the postcondition but the old process never committed its receipt.
    std::fs::write(&p, "original").unwrap();
    let mut s = d.open();
    let js = s.journals_for_run(&a).unwrap();
    assert_eq!(js[1].state, JournalState::Prepared);
    assert_eq!(js[1].kind, JournalKind::Restore);
    assert!(js[1].can_resume && !js[1].can_undo);
    s.resume_run_journal(&a, "interrupted").unwrap();
    let js = s.journals_for_run(&a).unwrap();
    assert_eq!(js[0].state, JournalState::Reverted);
    assert_eq!(js[1].state, JournalState::Applied);

    // A genuinely conflicting edit cannot be overwritten by recovery.
    drop(s);
    let conn = rusqlite::Connection::open(vault.join("project.sqlite")).unwrap();
    conn.execute(
        "INSERT INTO apply_journals VALUES('conflicting',?1,?2,'prepared',9999999999)",
        rusqlite::params![a, reverse.to_string()],
    )
    .unwrap();
    drop(conn);
    std::fs::write(&p, "external").unwrap();
    let mut s = d.open();
    assert!(s.resume_run_journal(&a, "conflicting").is_err());
    let js = s.journals_for_run(&a).unwrap();
    assert_eq!(js[2].state, JournalState::Conflict);
    assert!(!js[2].can_resume && !js[2].can_undo);
    assert_eq!(std::fs::read_to_string(p).unwrap(), "external");
}
