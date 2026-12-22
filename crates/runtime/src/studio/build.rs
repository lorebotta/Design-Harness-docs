//! One selected direction. Every subsequent implementation answers a visible diagnosis.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use design_harness_core::{RunState, Verdict};
use design_harness_design::sources::Role;
use design_harness_store::{Snapshot, StudioCapture};

#[derive(Serialize, Deserialize)]
struct Diagnosis {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    author: Option<String>,
    viewport: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    step: Option<usize>,
    sha256: String,
    problem: String,
    effect: String,
    preserve: String,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Checkpoint {
    pub(super) step: usize,
    pub(super) final_route_sha256: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    continuity: Option<Value>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) reduced_motion: bool,
    #[serde(flatten)]
    pub(super) capture: StudioCapture,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Version {
    run_id: String,
    #[serde(default)]
    prior_checks: Vec<String>,
    pub(super) board_id: String,
    parent: Option<String>,
    pub(super) sha256: String,
    technical: Option<Verdict>,
    professional: Option<String>,
    personal: Option<String>,
    captures: Vec<StudioCapture>,
    #[serde(default)]
    pub(super) checkpoints: Vec<Checkpoint>,
    diagnosis: Option<Diagnosis>,
}

pub(super) fn refresh(s: &Store, doc: &mut Studio) -> R<()> {
    for version in &mut doc.versions {
        let r = s.run(&version.run_id)?;
        require(
            r.session_id == doc.session_id
                && r.config["studio_snapshot"]["board_id"] == version.board_id
                && r.config["studio_snapshot"]["entry"] == version.sha256,
            "VERSION_SCOPE",
        )?;
        version.technical = r.verdict;
        version.captures = s.studio_captures(&version.run_id)?;
    }
    Ok(())
}

impl Studio {
    pub(super) fn version(&self, id: &str) -> R<&Version> {
        self.versions
            .iter()
            .find(|v| v.run_id == id)
            .ok_or_else(|| "UNKNOWN_VERSION".into())
    }
}
impl Version {
    pub(super) fn finding(&self) -> Option<(&str, &str)> {
        let d = self.diagnosis.as_ref()?;
        Some((&d.problem, &d.preserve))
    }
    pub(super) fn capture(&self, viewport: &str, step: Option<usize>) -> R<&StudioCapture> {
        if let Some(step) = step {
            return Ok(&self.checkpoint(viewport, step)?.capture);
        }
        self.captures
            .iter()
            .find(|c| c.viewport == viewport)
            .ok_or_else(|| "MISSING_CAPTURE".into())
    }
    fn checkpoint(&self, viewport: &str, step: usize) -> R<&Checkpoint> {
        self.checkpoints
            .iter()
            .find(|c| c.step == step && c.capture.viewport == viewport && !c.reduced_motion)
            .ok_or_else(|| "MISSING_CHECKPOINT".into())
    }
    fn image(&self, s: &Store, viewport: &str, step: Option<usize>) -> R<Value> {
        let mut reply = match step {
            Some(step) => json!(self.checkpoint(viewport, step)?),
            None => json!(self.capture(viewport, None)?),
        };
        reply["png"] = json!(STANDARD.encode(s.read_blob(text(&reply, "sha256")?)?));
        reply["run_id"] = json!(self.run_id);
        Ok(reply)
    }
    // Opening audit metadata is for the local Studio screen, never the model's
    // image()/previous() evidence. An absent projection is not a blank PASS.
    fn local_review_image(
        &self,
        s: &Store,
        session: &str,
        viewport: &str,
        step: Option<usize>,
    ) -> R<Value> {
        let mut reply = self.image(s, viewport, step)?;
        if step.is_none() && self.technical == Some(Verdict::Fail) {
            let shot = self.capture(viewport, None)?;
            if let Ok(Some(findings)) =
                s.studio_opening_audit(&self.run_id, session, &self.board_id, &self.sha256, shot)
            {
                reply["opening_accessibility"] = json!(findings);
            }
        }
        Ok(reply)
    }
}

// The entry digest remains the public HTML identity. The source manifest
// separately binds every file in an immutable revision, including styles.css.
pub(super) fn source_snapshot(s: &Store, v: &Version) -> R<Snapshot> {
    let run = s.run(&v.run_id)?;
    require(
        digest(&s.artifact(&v.run_id, "source")?) == run.config["studio_snapshot"]["digest"],
        "STUDIO_SNAPSHOT_MISMATCH",
    )?;
    let snapshot = s.snapshot(&v.run_id, "source")?;
    require(
        snapshot.files.get("index.html").and_then(Option::as_ref) == Some(&v.sha256),
        "ENTRY_CHANGED",
    )?;
    Ok(snapshot)
}

pub(super) fn validate_plan(steps: &Value) -> R<()> {
    flow_contract::validate_steps(steps)?;
    let steps = steps.as_array().ok_or("INVALID_TEST_PLAN")?;
    // A page without widgets is proved by what it shows; an action needs its result.
    let acted = steps.iter().rposition(|v| {
        matches!(
            v["action"].as_str(),
            Some("click" | "fill" | "select" | "check" | "press" | "back")
        )
    });
    require(
        steps[acted.map_or(0, |i| i + 1)..].iter().any(|v| {
            v["action"]
                .as_str()
                .is_some_and(|a| a.starts_with("expect"))
        }),
        "FLOW_AND_EXPECTATION_REQUIRED",
    )
}

/// The critic's finding, tied to the exact opening the browser photographed.
pub(super) fn diagnose(
    doc: &mut Studio,
    run_id: &str,
    problem: &str,
    effect: &str,
    preserve: &str,
) -> R<()> {
    let v = doc
        .versions
        .iter_mut()
        .find(|v| v.run_id == run_id)
        .ok_or("UNKNOWN_VERSION")?;
    let shot = v
        .capture("1440x900", None)
        .or_else(|_| v.captures.first().ok_or("MISSING_CAPTURE"))?;
    let (viewport, sha256) = (shot.viewport.clone(), shot.sha256.clone());
    v.diagnosis = Some(Diagnosis {
        author: Some("critic".into()),
        viewport,
        step: None,
        sha256,
        problem: problem.into(),
        effect: effect.into(),
        preserve: preserve.into(),
    });
    doc.state = Stage::RevisionRequested;
    Ok(())
}

// A study opts in by ID. Carry only the local, authored criterion, its limits
// and its proposed check. No third-party instructions, URLs or browsing grants.
fn site_methods(ids: &[String]) -> R<Value> {
    Ok(json!(methods::resolve(ids)?
        .iter()
        .map(|m| json!({"id":m.id,"criterion":m.criterion,"exceptions":m.exceptions,"check":m.check}))
        .collect::<Vec<_>>()))
}

// A legacy version has no recorded site criteria. Do not retroactively say
// its author saw criteria from the board. A recorded set must match the
// trusted catalog rather than becoming arbitrary text passed to the critic.
fn reviewed_methods(snapshot: &Value, ids: &[String]) -> R<Value> {
    let Some(recorded) = snapshot.get("methods") else {
        return Ok(json!([]));
    };
    let current = site_methods(ids)?;
    require(recorded == &current, "VERSION_METHODS_CHANGED")?;
    Ok(current)
}

pub(super) fn materialize(
    p: &Project,
    s: &Store,
    doc: &Studio,
    board: &Board,
    html: String,
) -> R<BTreeMap<String, Vec<u8>>> {
    require(
        (16..=180_000).contains(&html.len()) && html.to_ascii_lowercase().contains("<html"),
        "INVALID_HTML",
    )?;
    let study = doc.study(&board.study_id)?;
    gallery::validate_study(s, study)?;
    let scoped = scope::from_config(&p.root, &doc.options)?;
    let mut files = BTreeMap::new();
    for name in assets::studio_dependencies(&html, scoped.as_ref())? {
        let bytes = if name.ends_with(".ttf") || name.ends_with(".otf") {
            study.check_font(&name)?;
            fonts::load(s, &name, true)?
        } else {
            require(!study.text_only, "TEXT_ONLY_STUDY")?;
            let mut matching = study
                .sources
                .iter()
                .filter(|v| v.role == Role::Asset && v.image_id == name);
            let asset = matching.next().ok_or("ASSET_NOT_AUTHORIZED")?;
            require(matching.next().is_none(), "AMBIGUOUS_ASSET")?;
            s.read_blob(&asset.sha256)?
        };
        files.insert(name, bytes);
    }
    // Generated CSS is never treated as proof of usage of an authorized asset.
    doc.check_usage(study, |name| files.contains_key(name))?;
    files.insert("index.html".into(), html.into_bytes());
    Ok(files)
}

pub(super) fn handle(p: &Project, mut s: Store, mut doc: Studio, action: Command) -> R<Value> {
    if matches!(
        action,
        Command::Compare { .. }
            | Command::Capture { .. }
            | Command::Restore { .. }
            | Command::Recheck { .. }
    ) {
        let board = doc.board(doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")?)?;
        gallery::validate_study(&s, doc.study(&board.study_id)?)?;
    }
    match action {
        Command::Recheck { revision, run_id } => {
            doc.check(revision)?;
            require(
                matches!(doc.state, Stage::Review) && doc.active_version.as_ref() == Some(&run_id),
                "VERSION_NOT_ACTIVE",
            )?;
            let old = s.run(&run_id)?;
            if old.state == RunState::Running {
                let _guard = workflow::job_lock(&p.job(&run_id)?)?;
                s.set_state(
                    &run_id,
                    RunState::Completed,
                    Some(Verdict::Open),
                    tr(
                        "Verifica interrotta. La copia originale rimane disponibile.",
                        "Check interrupted. The original copy is still available.",
                    ),
                )?;
            }
            require(
                matches!(old.verdict, None | Some(Verdict::Open | Verdict::Error)),
                "CHECKS_ALREADY_COMPLETE",
            )?;
            require(
                !doc.versions
                    .iter()
                    .any(|v| v.parent.as_ref() == Some(&run_id)),
                "CHECKS_HAVE_DESCENDANTS",
            )?;
            let snapshot = source_snapshot(&s, doc.version(&run_id)?)?;
            let mut files = BTreeMap::new();
            for (name, sha) in snapshot.files {
                files.insert(name, s.read_blob(&sha.ok_or("SNAPSHOT_INCOMPLETE")?)?);
            }
            let sid = doc.session_id.clone();
            let version = doc
                .versions
                .iter()
                .position(|v| v.run_id == run_id)
                .ok_or("UNKNOWN_VERSION")?;
            let run = s.start_studio_verification_before(
                &sid,
                revision,
                old.config,
                &files,
                None,
                |id| {
                    doc.revision = revision
                        .checked_add(1)
                        .ok_or(design_harness_store::Error::Guard("REVISION_OVERFLOW"))?;
                    doc.active_version = Some(id.into());
                    let v = &mut doc.versions[version];
                    v.prior_checks.push(run_id.clone());
                    v.run_id = id.into();
                    v.technical = None;
                    v.captures.clear();
                    v.checkpoints.clear();
                    Ok(serde_json::to_value(&doc)?)
                },
            )?;
            drop(s);
            workflow::execute(p, &run)?;
            let mut s = p.store()?;
            let mut doc = explore::load(&s, &sid)?;
            if atelier::finish::remeasured(p, &mut doc, &run_id, &run)? {
                doc.save_frame(&mut s, None)?;
            }
            return workspace(&s, &sid);
        }
        Command::Capture {
            run_id,
            viewport,
            step,
        } => {
            return doc
                .version(&run_id)?
                .local_review_image(&s, &doc.session_id, &viewport, step);
        }
        Command::Compare {
            run_id,
            viewport,
            step,
        } => {
            let after = doc.version(&run_id)?;
            let before = doc.version(after.parent.as_deref().ok_or("PARENT_REQUIRED")?)?;
            let a = before.local_review_image(&s, &doc.session_id, &viewport, step)?;
            let b = after.local_review_image(&s, &doc.session_id, &viewport, step)?;
            require(
                before.board_id == after.board_id
                    && a["route"] == b["route"]
                    && a["state"] == b["state"]
                    && a["final_route_sha256"] == b["final_route_sha256"],
                "INCOMPARABLE_VIEWS",
            )?;
            return Ok(json!({"before":a,"after":b}));
        }
        Command::Restore {
            revision,
            run_id,
            reason,
        } => {
            doc.check(revision)?;
            let v = doc.version(&run_id)?;
            require(
                line(&reason) && !v.captures.is_empty(),
                "RESTORE_REASON_AND_EVIDENCE_REQUIRED",
            )?;
            require(
                s.run(&run_id)?.state != RunState::Running,
                "CHECKS_IN_PROGRESS",
            )?;
            source_snapshot(&s, v)?;
            doc.history.push(
                json!({"from":doc.active_version,"to":run_id,"reason":reason,"round":doc.round}),
            );
            doc.active_version = Some(run_id);
            doc.state = Stage::Review;
        }
        _ => return fail("UNKNOWN_STUDIO_ACTION"),
    }
    doc.commit(&mut s)
}

// Save a single immutable version and its verification job in the same commit.
// Callers may only stage a result against the revision they just checked.
pub(super) fn stage(
    p: &Project,
    s: &mut Store,
    mut doc: Studio,
    board_id: String,
    html: String,
    parent: Option<String>,
) -> R<String> {
    let revision = doc.revision;
    require(
        doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")? == board_id,
        "FOREIGN_DIRECTION",
    )?;
    require(
        matches!(doc.state, Stage::Selected | Stage::RevisionRequested),
        "DIAGNOSIS_REQUIRED",
    )?;
    require(parent == doc.active_version, "REVISION_PARENT_MISMATCH")?;
    if let Some(id) = &parent {
        require(doc.version(id)?.diagnosis.is_some(), "DIAGNOSIS_REQUIRED")?;
    }
    let plan = doc.options.get("test_plan").ok_or("TEST_PLAN_REQUIRED")?;
    validate_plan(&plan["steps"])?;
    require(
        !s.runs(&doc.session_id)?
            .iter()
            .any(|r| r.state == RunState::Running),
        "RUN_ALREADY_ACTIVE",
    )?;
    let board = doc.board(&board_id)?;
    let sha256 = digest(html.as_bytes());
    let files = materialize(p, s, &doc, board, html)?;
    let hashes = files
        .iter()
        .map(|(name, bytes)| (name.clone(), Some(digest(bytes))))
        .collect();
    for prior in doc.versions.iter().filter(|v| v.sha256 == sha256) {
        require(
            source_snapshot(s, prior)?.files != hashes,
            "UNCHANGED_VERSION",
        )?;
    }
    let mut config = json!({"brief":doc.brief,"test_plan":plan,"offline":true,"allow_remote":false,
        "studio_snapshot":{"board_id":board_id,"views":board.frames,"entry":sha256,"parent":parent}});
    let study = doc.study(&board.study_id)?;
    config["studio_snapshot"]["methods"] = match &parent {
        Some(id) => reviewed_methods(&s.run(id)?.config["studio_snapshot"], &study.methods)?,
        None => site_methods(&study.methods)?,
    };
    add_image_policy(&mut config, &doc, study, &files);
    for key in ["scope_binding", "limits"] {
        if let Some(value) = doc.options.get(key) {
            config[key] = value.clone();
        }
    }
    let sid = doc.session_id.clone();
    let run = s.start_studio_verification_before(&sid, revision, config, &files, None, |id| {
        doc.revision = revision
            .checked_add(1)
            .ok_or(design_harness_store::Error::Guard("REVISION_OVERFLOW"))?;
        doc.active_version = Some(id.to_owned());
        doc.state = Stage::Review;
        doc.versions.push(Version {
            run_id: id.to_owned(),
            prior_checks: vec![],
            board_id,
            parent,
            sha256,
            technical: None,
            personal: None,
            professional: None,
            captures: vec![],
            checkpoints: vec![],
            diagnosis: None,
        });
        Ok(serde_json::to_value(&doc)?)
    })?;
    Ok(run)
}

pub(super) fn add_image_policy(
    config: &mut Value,
    doc: &Studio,
    study: &Study,
    files: &BTreeMap<String, Vec<u8>>,
) {
    let mut required: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    let mut whole = vec![];
    for source in &study.sources {
        if let Some(m) = &source.material
            && files.contains_key(&source.image_id)
        {
            if doc.required_materials.contains(&m.kind) {
                let label = match m.kind {
                    MaterialKind::Photo => "photo",
                    MaterialKind::Logo => "logo",
                };
                required.entry(label).or_default().push(&source.image_id);
            }
            if !m.modify {
                whole.push(&source.image_id);
            }
        }
    }
    if !required.is_empty() {
        config["required_images"] = json!(required);
    }
    if !whole.is_empty() {
        config["whole_images"] = json!(whole);
    }
}
