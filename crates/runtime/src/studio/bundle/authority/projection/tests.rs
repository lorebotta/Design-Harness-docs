//! Synthetic temporary Store fixtures. No browser, providers, registered
//! project, chooser, recovery or writer is involved.
use super::*;
use crate::{Value, digest, fs, json};
use design_harness_core::{Assessment, CandidateIdentity, Check, CheckState, Mode, Phase, Verdict};
use std::{collections::BTreeMap, num::NonZeroU128};

const HTML: &[u8] = b"<!doctype html><html lang='en'><head><title>Fixture</title><link rel='stylesheet' href='styles.css'></head><body><main>Fixture</main></body></html>";
const CSS: &[u8] = b"body{color:black}";
const OTHER_CSS: &[u8] = b"body{color:navy}";

struct Fixture {
    store: Store,
    session: String,
    run: String,
    _temp: tempfile::TempDir,
}

impl Fixture {
    fn new(scoped: bool, unattested_font: bool) -> R<Self> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().join("project");
        fs::create_dir(&root)?;
        let mut store = Store::open(&temp.path().join("data"), &root)?;
        let session = store.add_session("Synthetic export review")?;
        let project = store.project_id().to_owned();
        let initial = json!({
          "project_id":project,"session_id":session,"revision":1,"state":"selected",
          "mode":Mode::Create,"brief":"Synthetic brief never shown in export metadata.","round":1,
          "studies":[{"id":"study-a","question":"A study", "sources":[],
            "query":{"task":"fixture","relation":"fixture","behavior":"fixture","content":"fixture"}}],
          "boards":[{"id":"board-a","study_id":"study-a","title":"A board","concept":"Fixture",
            "preserve":"Fixture","behavior":"Fixture","observations":[],"frames":{},"favorite":false,"notes":[]}],
          "chosen":"board-a","delegation_reserved_seconds":0,"options":{}
        });
        store.save_studio(&session, 0, &initial)?;
        let entry = digest(HTML);
        let mut config = json!({"studio_snapshot":{"board_id":"board-a","entry":entry}});
        if scoped {
            // Presence, even null, must not be reinterpreted as portable.
            config["scope_binding"] = Value::Null;
        }
        let mut files = BTreeMap::from([
            ("index.html".into(), HTML.to_vec()),
            ("styles.css".into(), CSS.to_vec()),
        ]);
        if unattested_font {
            files.insert("unattested.ttf".into(), b"synthetic wrong font".to_vec());
        }
        let run = store.start_studio_verification(&session, 1, config, &files, |rid| {
            let mut active = initial;
            active["state"] = json!("review");
            active["revision"] = json!(2);
            active["active_version"] = json!(rid);
            active["versions"] = json!([{
                "run_id":rid,"board_id":"board-a","sha256":entry,"captures":[]
            }]);
            Ok(active)
        })?;
        Ok(Self {
            store,
            session,
            run,
            _temp: temp,
        })
    }

    fn assess(&mut self, snapshot: &str) -> R<()> {
        self.store
            .candidate(&self.run, "verify", None, snapshot, None)?;
        self.store
            .put_artifact(&self.run, "fixture-proof", "application/json", b"{}")?;
        let proof = self.store.bind_evidence(
            &self.run,
            "verify",
            "fixture-proof",
            "/",
            "ready",
            "390x844",
        )?;
        for phase in [
            Phase::Capture,
            Phase::Critique,
            Phase::Decide,
            Phase::Report,
        ] {
            self.store.transition(&self.run, phase)?;
        }
        let assessment = Assessment {
            candidate: CandidateIdentity {
                run_id: self.run.clone(),
                candidate_id: "verify".into(),
                snapshot: proof.snapshot.clone(),
            },
            required: ["fixture".into()].into(),
            checks: vec![Check {
                id: "fixture".into(),
                result: CheckState::Passed,
                proof: Some(proof),
            }],
            regressions: vec![],
            gates: Default::default(),
        };
        assert_eq!(
            self.store.finalize_assessment(&assessment)?.verdict,
            Verdict::Pass
        );
        Ok(())
    }

    fn target(&self) -> ReviewTarget<'_> {
        ReviewTarget {
            window: NonZeroU128::new(1).unwrap(),
            project: self.store.project_id(),
            session: &self.session,
            revision: 2,
            run: &self.run,
        }
    }

    fn project(&self) -> R<ExportIdentity> {
        project_existing(&self.store, self.target())
    }
}

fn refusal(outcome: R<ExportIdentity>) -> String {
    outcome
        .err()
        .expect("no export review identity")
        .to_string()
}

#[test]
fn exact_best_snapshot_projects_only_identity_and_leaves_existing_rows() -> R<()> {
    let mut f = Fixture::new(false, false)?;
    f.assess("source")?;
    let studio = f.store.studio(&f.session)?;
    let events = json!(f.store.events(&f.run)?);
    let run = json!(f.store.run(&f.run)?);
    let artifact = f.store.artifact(&f.run, "source")?;
    let snapshot = f.store.snapshot(&f.run, "source")?;
    let (_, receipt) = super::super::super::package(&f.store, &snapshot)?;
    let review = f.project()?;
    assert_eq!(review.window, f.target().window);
    assert_eq!(review.project, f.store.project_id());
    assert_eq!(review.session, f.session);
    assert_eq!(review.revision, 2);
    assert_eq!(review.run, f.run);
    assert_eq!(review.snapshot_sha256, digest(&artifact));
    assert_eq!(
        review.manifest_sha256,
        receipt["manifest_sha256"].as_str().unwrap()
    );
    assert!(f.project()? == review);
    assert_eq!(f.store.studio(&f.session)?, studio);
    assert_eq!(json!(f.store.events(&f.run)?), events);
    assert_eq!(json!(f.store.run(&f.run)?), run);
    assert_eq!(f.store.artifact(&f.run, "source")?, artifact);
    assert!(!f.store.project_root().join("index.html").exists());
    Ok(())
}

#[test]
fn live_scope_and_revision_are_not_inferred_from_the_project_name() -> R<()> {
    let mut f = Fixture::new(false, false)?;
    assert_eq!(
        refusal(f.project()),
        "STUDIO_EXPORT_REQUIRES_TECHNICAL_PASS"
    );
    f.assess("source")?;
    assert_eq!(
        refusal(project_existing(
            &f.store,
            ReviewTarget {
                project: "foreign",
                ..f.target()
            }
        )),
        "STUDIO_SCOPE"
    );
    assert_eq!(
        refusal(project_existing(
            &f.store,
            ReviewTarget {
                session: "missing",
                ..f.target()
            }
        )),
        "STUDIO_NOT_OPEN"
    );
    assert_eq!(
        refusal(project_existing(
            &f.store,
            ReviewTarget {
                revision: 1,
                ..f.target()
            }
        )),
        "STALE_STUDIO"
    );
    assert_eq!(
        refusal(project_existing(
            &f.store,
            ReviewTarget {
                run: "not-active",
                ..f.target()
            }
        )),
        "VERSION_NOT_ACTIVE"
    );
    Ok(())
}

#[test]
fn pass_for_same_html_but_different_css_does_not_authorize_active_source() -> R<()> {
    let mut f = Fixture::new(false, false)?;
    let alternative = f.store.proposed_snapshot(
        &f.run,
        "alternative",
        &BTreeMap::from([
            ("index.html".into(), Some(HTML.to_vec())),
            ("styles.css".into(), Some(OTHER_CSS.to_vec())),
        ]),
    )?;
    let current = f.store.snapshot(&f.run, "source")?;
    assert_eq!(current.files["index.html"], alternative.files["index.html"]);
    assert_ne!(current.files["styles.css"], alternative.files["styles.css"]);
    f.assess("alternative")?;
    let source = digest(&f.store.artifact(&f.run, "source")?);
    let other = digest(&f.store.artifact(&f.run, "alternative")?);
    assert!(f.store.best_snapshot_is(&f.run, &other)?);
    assert!(!f.store.best_snapshot_is(&f.run, &source)?);
    assert_eq!(refusal(f.project()), "STUDIO_EXPORT_PASS_SNAPSHOT_MISMATCH");
    Ok(())
}

#[test]
fn registry_purge_scoped_artifact_and_unattested_font_fail_closed() -> R<()> {
    let mut f = Fixture::new(false, false)?;
    f.assess("source")?;
    f.store.purge_run_evidence(&f.run)?;
    assert!(f.store.snapshot(&f.run, "source").is_ok());
    assert_eq!(refusal(f.project()), "RUN_EVIDENCE_PURGED");
    let mut f = Fixture::new(true, false)?;
    f.assess("source")?;
    assert_eq!(refusal(f.project()), "STUDIO_EXPORT_SCOPE_NOT_PORTABLE");
    let mut f = Fixture::new(false, true)?;
    f.assess("source")?;
    assert_eq!(refusal(f.project()), "STUDIO_EXPORT_UNVERIFIED_FONT");
    Ok(())
}

#[test]
fn unknown_or_live_exploration_is_not_recovered_by_the_projection() -> R<()> {
    for (status, reason, reserved) in [
        ("running", None, None),
        ("open", Some("EXPLORATION_WORKER_UNCONFIRMED"), None),
        ("cancelled", None, Some(10)),
        ("unrecognized", None, None),
    ] {
        let mut f = Fixture::new(false, false)?;
        f.assess("source")?;
        let mut doc = f.store.studio(&f.session)?.unwrap();
        doc["revision"] = json!(3);
        doc["explorations"] = json!([{
          "id":"run-owned","status":status,"reason":reason,"reserved_seconds":reserved,
          "request":{"revision":2,"max_studies":1,"max_calls":1,"max_seconds":10,"max_new_tokens":100},
          "receipts":[],"elapsed_seconds":0
        }]);
        f.store.save_studio(&f.session, 2, &doc)?;
        assert_eq!(
            refusal(project_existing(
                &f.store,
                ReviewTarget {
                    revision: 3,
                    ..f.target()
                }
            )),
            "STUDIO_EXPORT_EXISTING_STATE_UNCONFIRMED"
        );
        assert_eq!(f.store.studio(&f.session)?, Some(doc));
    }
    Ok(())
}

fn contest_lock(f: &Fixture) -> R<fs::File> {
    // Standalone handle to the exact, already-created temporary writer.lock.
    // Do not open a second Store or create/unlink anything to probe the lock.
    let project = f.store.project_root().to_str().unwrap();
    Ok(fs::OpenOptions::new().read(true).write(true).open(
        f._temp
            .path()
            .join("data")
            .join(digest(project.as_bytes()))
            .join("writer.lock"),
    )?)
}

fn owned_target(review: &ExportIdentity) -> ReviewTarget<'_> {
    ReviewTarget {
        window: review.window,
        project: &review.project,
        session: &review.session,
        revision: review.revision,
        run: &review.run,
    }
}

fn parent_stamp() -> super::super::CheckedParent {
    super::super::CheckedParent {
        volume: NonZeroU128::new(2).unwrap(),
        directory: NonZeroU128::new(3).unwrap(),
        location: [4; 32],
    }
}

#[test]
fn review_returns_identity_but_drops_real_store_before_modal() -> R<()> {
    use std::fs::TryLockError;
    let mut f = Fixture::new(false, false)?;
    f.assess("source")?;
    let metadata = f.project()?;
    let contender = contest_lock(&f)?;
    assert!(matches!(
        contender.try_lock(),
        Err(TryLockError::WouldBlock)
    ));
    let Fixture { store, _temp, .. } = f;
    assert!(review_owned(store, owned_target(&metadata))? == metadata);
    assert!(contender.try_lock().is_ok());
    contender.unlock()?;
    Ok(())
}

#[test]
fn post_confirm_preparation_compares_current_context_and_consumes_stale_store() -> R<()> {
    let mut f = Fixture::new(false, false)?;
    f.assess("source")?;
    let earlier = f.project()?;
    let mut newer = f.store.studio(&f.session)?.unwrap();
    newer["revision"] = json!(3);
    f.store.save_studio(&f.session, 2, &newer)?;
    let native_now = ReviewTarget {
        revision: 3,
        ..owned_target(&earlier)
    };
    let contender = contest_lock(&f)?;
    let Fixture { store, _temp, .. } = f;
    let reason = prepare_owned(store, native_now, &earlier)
        .err()
        .expect("outdated review does not create a guard");
    assert_eq!(reason.to_string(), "STUDIO_EXPORT_REVIEW_CHANGED");
    assert!(contender.try_lock().is_ok());
    contender.unlock()?;
    Ok(())
}

#[test]
fn exact_package_keeps_real_lock_through_each_terminal_writer_outcome() -> R<()> {
    use super::super::{LeafName, PublishGrant};
    use std::fs::TryLockError;

    for status in 0..4 {
        let new_status = || match status {
            0 => Publication::NotPublished,
            1 => Publication::Committed,
            2 => Publication::VisibilityUnknown,
            _ => Publication::VisibleDurabilityUnconfirmed,
        };
        let mut f = Fixture::new(false, false)?;
        f.assess("source")?;
        let review = f.project()?;
        let contender = contest_lock(&f)?;
        let Fixture { store, _temp, .. } = f;
        let prepared = prepare_owned(store, owned_target(&review), &review)?;
        assert!(matches!(
            contender.try_lock(),
            Err(TryLockError::WouldBlock)
        ));
        let parent = parent_stamp();
        let leaf = LeafName::from_native("Selected Site".to_owned()).unwrap();
        let permit = PublishGrant {
            handle: (),
            parent: &parent,
            leaf: &leaf,
            export: &review,
            same_thread: Default::default(),
        };
        let mut calls = 0;
        let result = prepared.publish_once(permit, |grant, files, receipt| {
            calls += 1;
            assert!(matches!(
                contender.try_lock(),
                Err(TryLockError::WouldBlock)
            ));
            assert!(grant.export == &review);
            assert_eq!(files.len(), 2);
            assert_eq!(files["index.html"], HTML);
            assert_eq!(files["styles.css"], CSS);
            assert_eq!(receipt["manifest_sha256"], review.manifest_sha256);
            new_status()
        });
        assert_eq!(result, new_status());
        assert_eq!(calls, 1);
        assert!(contender.try_lock().is_ok());
        contender.unlock()?;
    }
    Ok(())
}

#[test]
fn wrong_scoped_terminal_grant_is_consumed_without_calling_writer() -> R<()> {
    use super::super::{LeafName, PublishGrant};
    let mut f = Fixture::new(false, false)?;
    f.assess("source")?;
    let review = f.project()?;
    let mut wrong = f.project()?;
    wrong.window = NonZeroU128::new(7).unwrap();
    let contender = contest_lock(&f)?;
    let Fixture { store, _temp, .. } = f;
    let prepared = prepare_owned(store, owned_target(&review), &review)?;
    let parent = parent_stamp();
    let leaf = LeafName::from_native("Selected Site".to_owned()).unwrap();
    let permit = PublishGrant {
        handle: (),
        parent: &parent,
        leaf: &leaf,
        export: &wrong,
        same_thread: Default::default(),
    };
    assert_eq!(
        prepared.publish_once(permit, |_, _, _| panic!(
            "wrong scoped grant must not call writer"
        )),
        Publication::NotPublished
    );
    assert!(contender.try_lock().is_ok());
    contender.unlock()?;
    Ok(())
}

#[test]
fn abandoned_prepared_package_releases_real_lock_without_a_writer() -> R<()> {
    use std::fs::TryLockError;
    let mut f = Fixture::new(false, false)?;
    f.assess("source")?;
    let review = f.project()?;
    let contender = contest_lock(&f)?;
    let Fixture { store, _temp, .. } = f;
    let prepared = prepare_owned(store, owned_target(&review), &review)?;
    assert!(matches!(
        contender.try_lock(),
        Err(TryLockError::WouldBlock)
    ));
    // Models a newly unsafe destination after preparation. Nothing invokes the
    // publisher; no native ACL or other filesystem mutation is being simulated.
    drop(prepared);
    assert!(contender.try_lock().is_ok());
    contender.unlock()?;
    Ok(())
}
