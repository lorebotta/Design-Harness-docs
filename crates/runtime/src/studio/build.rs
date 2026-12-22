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
    pub(super) continuity: Option<continuity::Receipt>,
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

// Only the dormant native authority borrows this exact package source.
// Keep the Linux command and its existing snapshot helper unchanged.
#[cfg(test)]
pub(super) fn read_export_source(
    s: &Store,
    doc: &Studio,
    run_id: &str,
    chosen: &str,
) -> R<(Snapshot, String)> {
    let mut matched = doc.versions.iter().filter(|v| v.run_id == run_id);
    let v = matched.next().ok_or("UNKNOWN_VERSION")?;
    require(matched.next().is_none(), "VERSION_SCOPE")?;
    let run = s.run(run_id)?;
    require(
        run.session_id == doc.session_id
            && run.config["studio_snapshot"]["board_id"] == v.board_id
            && run.config["studio_snapshot"]["entry"] == v.sha256
            && v.board_id == chosen,
        "VERSION_SCOPE",
    )?;
    require(
        run.mode == Mode::Verify
            && run.state == RunState::Completed
            && run.verdict == Some(Verdict::Pass),
        "STUDIO_EXPORT_REQUIRES_TECHNICAL_PASS",
    )?;
    require(
        run.config.get("scope_binding").is_none() && doc.options.get("scope_binding").is_none(),
        "STUDIO_EXPORT_SCOPE_NOT_PORTABLE",
    )?;
    require(s.evidence_purge(run_id)?.is_none(), "RUN_EVIDENCE_PURGED")?;
    let hash = text(&run.config["studio_snapshot"], "digest")?;
    require(
        s.best_snapshot_is(run_id, hash)?,
        "STUDIO_EXPORT_PASS_SNAPSHOT_MISMATCH",
    )?;
    let snapshot = source_snapshot(s, v)?;
    // The Studio verifier wrote this exact canonical Snapshot struct. Bind the
    // value returned to the native package, not only the earlier artifact read.
    require(
        digest(&serde_json::to_vec(&snapshot)?) == hash,
        "STUDIO_EXPORT_PASS_SNAPSHOT_MISMATCH",
    )?;
    Ok((snapshot, hash.to_owned()))
}

pub(super) fn previous(s: &Store, doc: &Studio) -> R<Value> {
    let Some(id) = &doc.active_version else {
        return Ok(Value::Null);
    };
    let v = doc.version(id)?;
    let d = v.diagnosis.as_ref().ok_or("DIAGNOSIS_REQUIRED")?;
    let mut reply = v.image(s, &d.viewport, d.step)?;
    require(reply["sha256"] == d.sha256, "CAPTURE_MISMATCH")?;
    let snapshot = source_snapshot(s, v)?;
    reply["html"] = json!(String::from_utf8(s.read_blob(&v.sha256)?)?);
    if let Some(hash) = snapshot
        .files
        .get(assets::STUDIO_STYLESHEET)
        .and_then(Option::as_ref)
    {
        reply["styles"] = json!(String::from_utf8(s.read_blob(hash)?)?);
    }
    reply["diagnosis"] = json!(d);
    Ok(reply)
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

/// The UI may offer a new plan only for the current manual selection. An
/// existing plan option is occupied even if it is null or malformed; step_count
/// alone is not proof of absence. This advertises eligibility, not permission.
pub(super) fn local_plan_start(doc: &Value) -> bool {
    let board = doc["chosen"]
        .as_str()
        .filter(|v| design_harness_core::valid_id(v));
    doc["state"] == "selected"
        && doc["selected_by"] == "user"
        && doc["active_version"].is_null()
        && doc["round"]
            .as_u64()
            .is_some_and(|v| v > 0 && v <= u64::from(u32::MAX))
        && doc["revision"]
            .as_u64()
            .is_some_and(|v| v > 0 && v < u64::from(u32::MAX))
        && doc["versions"].as_array().is_some_and(Vec::is_empty)
        && doc["options"]
            .as_object()
            .is_some_and(|v| !v.contains_key("test_plan"))
        && doc["explorations"].as_array().is_some_and(|v| {
            v.iter().all(|r| {
                matches!(
                    r["status"].as_str(),
                    Some("completed" | "cancelled" | "open")
                ) && r.get("reserved_seconds").is_none()
                    && !matches!(
                        r["reason"].as_str(),
                        Some("EXPLORATION_WORKER_UNCONFIRMED" | "EXPLORATION_LEASE_UNAVAILABLE")
                    )
            })
        })
        && board.is_some_and(|board| {
            doc["boards"]
                .as_array()
                .is_some_and(|v| v.iter().filter(|b| b["id"] == board).count() == 1)
        })
}

fn validate_local_plan(steps: &Value) -> R<()> {
    validate_plan(steps)?;
    let rows = steps.as_array().ok_or("INVALID_TEST_PLAN")?;
    let line = |value: &Value| {
        value
            .as_str()
            .is_some_and(|s| !s.is_empty() && s.trim() == s && !s.chars().any(char::is_control))
    };
    require(
        rows.len() == 2
            && rows[0]["action"] == "click"
            && matches!(rows[0]["role"].as_str(), Some("button" | "link"))
            && matches!(
                rows[1]["action"].as_str(),
                Some("expectVisible" | "expectExactText" | "expectFocus")
            )
            && matches!(
                rows[1]["role"].as_str(),
                Some(
                    "button"
                        | "link"
                        | "heading"
                        | "status"
                        | "dialog"
                        | "region"
                        | "textbox"
                        | "tab"
                )
            )
            && rows.iter().all(|v| line(&v["name"]))
            && (rows[1]["action"] != "expectExactText" || line(&rows[1]["value"])),
        "LOCAL_PLAN_UNSUPPORTED_STEPS",
    )
}

fn check_local_plan(
    doc: &Studio,
    revision: u32,
    round: u32,
    board_id: &str,
    steps: &Value,
    confirm: bool,
) -> R<()> {
    require(confirm, "LOCAL_PLAN_CONFIRM_REQUIRED")?;
    doc.check(revision)?;
    require(
        doc.round == round && doc.chosen.as_deref() == Some(board_id),
        "LOCAL_PLAN_SCOPE_CHANGED",
    )?;
    require(
        local_plan_start(&serde_json::to_value(doc)?),
        "LOCAL_PLAN_NOT_AVAILABLE",
    )?;
    validate_local_plan(steps)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub(super) enum Development {
    Initial(String),
    Inspect {
        inspect: String,
        viewport: String,
        #[serde(default)]
        revise_on_diagnosis: bool,
    },
    Revise {
        revise: String,
    },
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

// Keep notes, history, failed candidates, personal judgments and the source
// tree out of the implementation job. Only the chosen frames are attached.
pub(super) fn assignment(
    s: &Store,
    doc: &Studio,
    task: &Development,
    audience: library::Audience<'_>,
) -> R<(String, Vec<Value>, Vec<String>)> {
    let key = match task {
        Development::Initial(key) => key,
        Development::Inspect {
            inspect, viewport, ..
        } => {
            return review_input(s, doc, inspect, Some(viewport), audience);
        }
        Development::Revise { revise } => return review_input(s, doc, revise, None, audience),
    };
    require(
        doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")? == key,
        "FOREIGN_DIRECTION",
    )?;
    require(
        matches!(doc.state, Stage::Selected) && doc.active_version.is_none(),
        "DIAGNOSIS_REQUIRED",
    )?;
    let plan = doc.options.get("test_plan").ok_or("TEST_PLAN_REQUIRED")?;
    validate_plan(&plan["steps"])?;
    let board = doc.board(key)?;
    let study = doc.study(&board.study_id)?;
    library::check(s, &study.sources, audience)?;
    gallery::validate_study(s, study)?;
    let fonts = fonts::site_names(s, &study.font_names, !study.share_font_names)?;
    let mut images = vec![];
    let mut hashes = vec![];
    let views = ["desktop", "mobile", "interior", "interaction"];
    for name in views {
        let frame = board.frames.get(name).ok_or("FINALIST_INCOMPLETE")?;
        s.studio_layout(board.layouts.get(name).ok_or("MISSING_LAYOUT")?)?;
        images.push(gallery::picture(s, frame)?["png"].take());
        hashes.push(frame.sha256.clone());
    }
    let mut files = vec![];
    for a in study
        .sources
        .iter()
        .filter(|a| a.role == Role::Asset && !study.text_only)
    {
        let (width, height) = Store::check_studio_png(&s.read_blob(&a.sha256)?)?;
        files.push(json!({"file":a.image_id,"width":width,"height":height,"material":a.material}));
    }
    let data = json!({"brief":doc.brief,"concept":board.concept,"preserve":board.preserve,
        "behavior":board.behavior,"views":views,"files":files,"fonts":fonts,
        "methods":site_methods(&study.methods)?,
        "required_materials":doc.required_materials,"steps":plan["steps"]});
    Ok((
        format!("{}\n{data}", include_str!("../../../../prompts/develop.md")),
        images,
        hashes,
    ))
}

// Compare the saved opening and the browser at exactly the same dimensions.
// Only the subsequent revision receives the implementation, never the critic.
fn review_input(
    s: &Store,
    doc: &Studio,
    id: &str,
    inspect: Option<&str>,
    audience: library::Audience<'_>,
) -> R<(String, Vec<Value>, Vec<String>)> {
    require(
        doc.active_version.as_deref() == Some(id),
        "VERSION_NOT_ACTIVE",
    )?;
    let version = doc.version(id)?;
    require(
        doc.chosen.as_ref() == Some(&version.board_id),
        "FOREIGN_DIRECTION",
    )?;
    let board = doc.board(&version.board_id)?;
    let study = doc.study(&board.study_id)?;
    library::check(s, &study.sources, audience)?;
    gallery::validate_study(s, study)?;
    let run = s.run(id)?;
    require(run.state == RunState::Completed, "CHECKS_NOT_COMPLETE")?;
    let mut data = json!({"brief":doc.brief,"preserve":board.preserve,"behavior":board.behavior,
        "methods":reviewed_methods(&run.config["studio_snapshot"], &study.methods)?});
    let (viewport, instruction) = if let Some(viewport) = inspect {
        require(
            matches!(doc.state, Stage::Review) && version.diagnosis.is_none(),
            "NOT_REVIEWABLE",
        )?;
        (viewport, include_str!("../../../../prompts/review-site.md"))
    } else {
        let d = version.diagnosis.as_ref().ok_or("DIAGNOSIS_REQUIRED")?;
        require(
            matches!(doc.state, Stage::RevisionRequested)
                && d.author.as_deref() == Some("agent")
                && d.step.is_none(),
            "AGENT_DIAGNOSIS_REQUIRED",
        )?;
        let old = previous(s, doc)?;
        require(
            run.config["test_plan"] == doc.options["test_plan"],
            "TEST_PLAN_MISMATCH",
        )?;
        data["steps"] = run.config["test_plan"]["steps"].clone();
        data["diagnosis"] = json!({"problem":d.problem,"effect":d.effect,"preserve":d.preserve});
        data["html"] = old["html"].clone();
        (
            d.viewport.as_str(),
            include_str!("../../../../prompts/revise.md"),
        )
    };
    let (name, frame) = board
        .frames
        .iter()
        .find(|(name, f)| {
            matches!(name.as_str(), "desktop" | "mobile")
                && format!("{}x{}", f.width, f.height) == viewport
        })
        .ok_or("NO_MATCHING_OPENING")?;
    require(
        run.config["studio_snapshot"]["views"][name]["sha256"] == frame.sha256,
        "VERSION_SCOPE",
    )?;
    let capture = version.capture(viewport, None)?;
    let png = s.read_blob(&capture.sha256)?;
    require(
        Store::check_studio_png(&png)? == (frame.width, frame.height),
        "CAPTURE_MISMATCH",
    )?;
    data["viewport"] = json!(viewport);
    Ok((
        format!("{instruction}\n{data}"),
        vec![
            gallery::picture(s, frame)?["png"].take(),
            json!(STANDARD.encode(png)),
        ],
        vec![frame.sha256.clone(), capture.sha256.clone()],
    ))
}

#[derive(Deserialize)]
#[serde(tag = "verdict", rename_all = "snake_case", deny_unknown_fields)]
enum Assessment {
    Keep {},
    Insufficient {
        missing: String,
    },
    Revise {
        problem: String,
        effect: String,
        preserve: String,
    },
}

// Retain the difference between "no visible correction needed here" and
// "this capture cannot answer the question". Neither is an aesthetic score.
pub(super) enum ReviewDecision {
    Keep,
    Insufficient(String),
    Revise,
}

impl ReviewDecision {
    pub(super) fn record(&self, receipt: &mut Value) {
        receipt["assessment_version"] = json!(2);
        receipt["verdict"] = json!(match self {
            Self::Keep => "keep",
            Self::Insufficient(missing) => {
                receipt["missing"] = json!(missing);
                "insufficient"
            }
            Self::Revise => "revise",
        });
    }

    pub(super) fn requests_revision(&self) -> bool {
        matches!(self, Self::Revise)
    }
}

pub(super) fn assess(
    doc: &mut Studio,
    id: &str,
    viewport: &str,
    hashes: &[String],
    answer: Value,
) -> R<ReviewDecision> {
    require(
        matches!(doc.state, Stage::Review) && doc.active_version.as_deref() == Some(id),
        "VERSION_NOT_ACTIVE",
    )?;
    let version = doc
        .versions
        .iter_mut()
        .find(|v| v.run_id == id)
        .ok_or("UNKNOWN_VERSION")?;
    require(version.diagnosis.is_none(), "NOT_REVIEWABLE")?;
    let sha256 = version.capture(viewport, None)?.sha256.clone();
    require(hashes.get(1) == Some(&sha256), "CAPTURE_MISMATCH")?;
    match serde_json::from_value(answer).map_err(|_| "INVALID_ASSESSMENT")? {
        Assessment::Keep {} => Ok(ReviewDecision::Keep),
        Assessment::Insufficient { missing } => {
            require(line(&missing), "MISSING_EVIDENCE_REQUIRED")?;
            Ok(ReviewDecision::Insufficient(missing))
        }
        Assessment::Revise {
            problem,
            effect,
            preserve,
        } => {
            require(
                line(&problem) && line(&effect) && line(&preserve),
                "INCOMPLETE_DIAGNOSIS",
            )?;
            version.diagnosis = Some(Diagnosis {
                author: Some("agent".into()),
                viewport: viewport.into(),
                step: None,
                sha256,
                problem,
                effect,
                preserve,
            });
            doc.state = Stage::RevisionRequested;
            Ok(ReviewDecision::Revise)
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Implementation {
    pub html: String,
}

pub(super) struct SiteDraft {
    pub(super) html: String,
    pub(super) styles: Option<String>,
}

pub(super) fn materialize(
    p: &Project,
    s: &Store,
    doc: &Studio,
    board: &Board,
    draft: SiteDraft,
) -> R<BTreeMap<String, Vec<u8>>> {
    let SiteDraft { html, styles } = draft;
    require(
        (16..=180_000).contains(&html.len()) && html.to_ascii_lowercase().contains("<html"),
        "INVALID_HTML",
    )?;
    let study = doc.study(&board.study_id)?;
    gallery::validate_study(s, study)?;
    let scoped = scope::from_config(&p.root, &doc.options)?;
    let mut files = BTreeMap::new();
    for name in assets::studio_dependencies(&html, styles.as_deref(), scoped.as_ref())? {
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
    if let Some(css) = styles {
        files.insert(assets::STUDIO_STYLESHEET.into(), css.into_bytes());
    }
    Ok(files)
}

pub(super) fn handle(p: &Project, mut s: Store, mut doc: Studio, action: Command) -> R<Value> {
    if matches!(
        action,
        Command::Compare { .. }
            | Command::Observe { .. }
            | Command::Capture { .. }
            | Command::Restore { .. }
            | Command::Recheck { .. }
            | Command::Diagnose { .. }
            | Command::ExportBundle { .. }
    ) {
        let board = doc.board(doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")?)?;
        gallery::validate_study(&s, doc.study(&board.study_id)?)?;
    }
    match action {
        Command::Observe {
            revision,
            run_id,
            viewport,
            step,
            reduced_motion,
        } => {
            doc.check(revision)?;
            let version = doc
                .versions
                .iter_mut()
                .find(|v| v.run_id == run_id)
                .ok_or("UNKNOWN_VERSION")?;
            let initial = version.capture(&viewport, None)?;
            let run = s.run(&run_id)?;
            require(run.state == RunState::Completed, "CHECKS_NOT_COMPLETE")?;
            let plan = &run.config["test_plan"];
            require(plan == &doc.options["test_plan"], "TEST_PLAN_MISMATCH")?;
            validate_plan(&plan["steps"])?;
            let bind = continuity::checkpoint_bound(plan, &version.board_id, &viewport, step)?;
            require(
                !reduced_motion || (bind && plan["continuity"]["return_step"] == step),
                "REDUCED_MOTION_OUTSIDE_CONTINUITY",
            )?;
            let steps = plan["steps"].as_array().ok_or("INVALID_TEST_PLAN")?;
            require((1..=steps.len()).contains(&step), "INVALID_CHECKPOINT_STEP")?;
            require(
                !version.checkpoints.iter().any(|c| {
                    c.step == step
                        && c.capture.viewport == viewport
                        && c.reduced_motion == reduced_motion
                }),
                "CHECKPOINT_EXISTS",
            )?;
            let (sha256, final_route_sha256, browser) =
                workflow::observe(p, &s, &run, initial, &steps[..step], reduced_motion, bind)?;
            let continuity = if bind {
                Some(continuity::receipt(
                    &run,
                    initial,
                    &steps[..step],
                    reduced_motion,
                    &sha256,
                    &final_route_sha256,
                    browser,
                )?)
            } else {
                None
            };
            version.checkpoints.push(Checkpoint {
                step,
                final_route_sha256,
                reduced_motion,
                continuity,
                capture: StudioCapture {
                    sha256,
                    ..initial.clone()
                },
            });
        }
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
                    "Verifica interrotta. La copia originale rimane disponibile.",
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
            let deadline = old.config["studio_snapshot"]
                .get("delegated_evidence")
                .map(|record| {
                    record["common_deadline"]
                        .as_i64()
                        .ok_or("DELEGATION_TIME_LIMIT")
                })
                .transpose()?;
            let run = s.start_studio_verification_before(
                &sid,
                revision,
                old.config,
                &files,
                deadline.map(|deadline| design_harness_store::StudioVerificationWindow {
                    deadline,
                    minimum_remaining_seconds: 0,
                }),
                |id| {
                    doc.revision = revision
                        .checked_add(1)
                        .ok_or(design_harness_store::Error::Guard("REVISION_OVERFLOW"))?;
                    doc.active_version = Some(id.into());
                    let v = &mut doc.versions[version];
                    v.prior_checks.push(run_id);
                    v.run_id = id.into();
                    v.technical = None;
                    v.captures.clear();
                    v.checkpoints.clear();
                    Ok(serde_json::to_value(&doc)?)
                },
            )?;
            drop(s);
            workflow::execute(p, &run)?;
            return workspace(&p.store()?, &sid);
        }
        Command::Plan { revision, steps } => {
            doc.check(revision)?;
            require(doc.versions.is_empty(), "TEST_PLAN_LOCKED")?;
            validate_plan(&steps)?;
            doc.options["test_plan"] = json!({"steps":steps});
        }
        Command::PlanLocal {
            revision,
            round,
            board_id,
            steps,
            confirm,
        } => {
            check_local_plan(&doc, revision, round, &board_id, &steps, confirm)?;
            require(
                !s.runs(&doc.session_id)?
                    .iter()
                    .any(|r| r.state == RunState::Running),
                "RUN_ALREADY_ACTIVE",
            )?;
            let board = doc.board(&board_id)?;
            gallery::validate_study(&s, doc.study(&board.study_id)?)?;
            // Commit only this new plan through the owning Store's document CAS.
            doc.options["test_plan"] = json!({"steps": steps});
        }
        Command::Implement {
            revision,
            board_id,
            html,
            styles,
            parent,
        } => {
            doc.check(revision)?;
            let sid = doc.session_id.clone();
            let run = stage_bundle(p, &mut s, doc, board_id, SiteDraft { html, styles }, parent)?;
            drop(s);
            workflow::execute(p, &run)?;
            return workspace(&p.store()?, &sid);
        }
        Command::Diagnose {
            revision,
            run_id,
            viewport,
            step,
            sha256,
            problem,
            effect,
            preserve,
        } => {
            doc.check(revision)?;
            require(
                matches!(doc.state, Stage::Review) && doc.active_version.as_ref() == Some(&run_id),
                "VERSION_NOT_ACTIVE",
            )?;
            require(
                s.run(&run_id)?.state != RunState::Running,
                "CHECKS_IN_PROGRESS",
            )?;
            let v = doc
                .versions
                .iter_mut()
                .find(|v| v.run_id == run_id)
                .ok_or("UNKNOWN_VERSION")?;
            require(
                v.capture(&viewport, step)?.sha256 == sha256,
                "CAPTURE_MISMATCH",
            )?;
            s.read_blob(&sha256)?;
            require(
                line(&problem) && line(&effect) && line(&preserve),
                "INCOMPLETE_DIAGNOSIS",
            )?;
            v.diagnosis = Some(Diagnosis {
                author: None,
                viewport,
                step,
                sha256,
                problem,
                effect,
                preserve,
            });
            doc.state = Stage::RevisionRequested;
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
        Command::ExportBundle {
            revision,
            run_id,
            path,
            confirm,
        } => {
            doc.check(revision)?;
            require(confirm, EXPORT_CONFIRM_REQUIRED)?;
            require(
                doc.active_version.as_deref() == Some(&run_id),
                "VERSION_NOT_ACTIVE",
            )?;
            let v = doc.version(&run_id)?;
            let run = s.run(&run_id)?;
            require(
                run.state == RunState::Completed && run.verdict == Some(Verdict::Pass),
                "STUDIO_EXPORT_REQUIRES_TECHNICAL_PASS",
            )?;
            require(
                run.config.get("scope_binding").is_none(),
                "STUDIO_EXPORT_SCOPE_NOT_PORTABLE",
            )?;
            return bundle::export(&s, &path, &source_snapshot(&s, v)?);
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
    doc: Studio,
    board_id: String,
    html: String,
    parent: Option<String>,
) -> R<String> {
    stage_bundle(
        p,
        s,
        doc,
        board_id,
        SiteDraft { html, styles: None },
        parent,
    )
}

fn stage_bundle(
    p: &Project,
    s: &mut Store,
    doc: Studio,
    board_id: String,
    draft: SiteDraft,
    parent: Option<String>,
) -> R<String> {
    stage_bundle_inner(p, s, doc, board_id, draft, parent, None)
}

pub(super) fn stage_bundle_with_delegation(
    p: &Project,
    s: &mut Store,
    doc: Studio,
    board_id: String,
    draft: SiteDraft,
    proof: delegation::Verified,
) -> R<String> {
    stage_bundle_inner(p, s, doc, board_id, draft, None, Some(proof))
}

fn stage_bundle_inner(
    p: &Project,
    s: &mut Store,
    mut doc: Studio,
    board_id: String,
    mut draft: SiteDraft,
    parent: Option<String>,
    delegated_evidence: Option<delegation::Verified>,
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
        let prior = previous(s, &doc)?;
        if draft.styles.is_none() {
            draft.styles = prior["styles"].as_str().map(str::to_owned);
        }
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
    let sha256 = digest(draft.html.as_bytes());
    let files = materialize(p, s, &doc, board, draft)?;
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
    let deadline = delegated_evidence.map(|proof| {
        let (evidence, deadline) = proof.parts();
        config["studio_snapshot"]["delegated_evidence"] = evidence;
        deadline
    });
    for key in ["scope_binding", "limits"] {
        if let Some(value) = doc.options.get(key) {
            config[key] = value.clone();
        }
    }
    let sid = doc.session_id.clone();
    let run =
        s.start_studio_verification_before(&sid, revision, config, &files, deadline, |id| {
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

#[cfg(test)]
mod visual_quality_tests;

#[cfg(test)]
mod multifile_tests;

#[cfg(test)]
mod local_plan_tests;
