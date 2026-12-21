//! Opt-in, local and one-shot. The product judges previously supplied drafts,
//! not a model's claims about them. Only an observed hard rejection decides.
use super::*;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const VIEWS: [&str; 4] = ["desktop", "mobile", "interior", "interaction"];
const CHECKS: [(u32, u32); 2] = [(390, 844), (1440, 900)];
const PREFLIGHT_LIMIT: Duration = Duration::from_secs(120);
const FINAL_RESERVE: Duration = Duration::from_secs(120);

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Attempt {
    round: u32,
    armed_revision: u32,
    in_flight_revision: u32,
    deadline: i64,
    // Older/incomplete attempts stay consumed without attributing an invented outcome.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    reason: Option<AttemptEnd>,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum AttemptEnd {
    DelegationNoUniquePass,
    DelegationEvidenceIncomplete,
    DelegationEnvironmentChanged,
    DelegationContextChanged,
    DelegationFinalReserveUnavailable,
    DelegationRevoked,
}

pub(super) fn no_reservation(seconds: &u64) -> bool {
    *seconds == 0
}

fn total_reservation(used: u64, requested: u64, max: u64) -> R<u64> {
    used.checked_add(requested)
        .filter(|v| *v <= max)
        .ok_or_else(|| "DELEGATION_TIME_LIMIT".into())
}

fn now() -> R<i64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)?
        .as_secs()
        .try_into()?)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Actor {
    User,
    System,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct DraftPin {
    board_id: String,
    html_sha256: String,
    #[serde(default)]
    styles_sha256: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Draft {
    board_id: String,
    html: String,
    #[serde(default)]
    styles: Option<String>,
}
impl Draft {
    fn pin(&self) -> DraftPin {
        DraftPin {
            board_id: self.board_id.clone(),
            html_sha256: digest(self.html.as_bytes()),
            styles_sha256: self.styles.as_ref().map(|s| digest(s.as_bytes())),
        }
    }
    fn site(&self) -> build::SiteDraft {
        build::SiteDraft {
            html: self.html.clone(),
            styles: self.styles.clone(),
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Grant {
    round: u32,
    armed_revision: u32,
    binding: String,
    drafts: Vec<DraftPin>,
}

fn normalize(mut drafts: Vec<DraftPin>) -> R<Vec<DraftPin>> {
    require(
        drafts.len() == 2 && drafts[0].board_id != drafts[1].board_id,
        "DELEGATION_REQUIRES_TWO_DRAFTS",
    )?;
    for draft in &drafts {
        require(
            design_harness_core::valid_id(&draft.board_id)
                && design_harness_core::valid_digest(&draft.html_sha256)
                && draft
                    .styles_sha256
                    .as_deref()
                    .is_none_or(design_harness_core::valid_digest),
            "DELEGATION_DRAFT_IDENTITY_REQUIRED",
        )?;
    }
    drafts.sort_by(|a, b| a.board_id.cmp(&b.board_id));
    Ok(drafts)
}

fn supported_contract(options: &Value) -> R<&Value> {
    // Strict system isolation is not attested by the local preview allowlist.
    require(
        options["no_network"] != true,
        "NETWORK_ISOLATION_UNVERIFIED",
    )?;
    // A gate proving local flow and automatic accessibility is not allowed
    // to silently discard a separately configured reference, higher-level
    // conclusion, deadline, professional comparison, or other requirement.
    require(
        options.as_object().is_some_and(|opts| {
            opts.iter().all(|(key, value)| match key.as_str() {
                "test_plan" => value.is_object(),
                "offline" => value == true,
                "allow_remote" | "online_research" | "no_network" => value == false,
                "profile" => value == "studio",
                "required_materials" => value.is_array(),
                _ => false,
            })
        }),
        "DELEGATION_UNSUPPORTED_SCOPE_OR_LIMITS",
    )?;
    let plan = options.get("test_plan").ok_or("TEST_PLAN_REQUIRED")?;
    require(
        plan.as_object().is_some_and(|plan| {
            plan.iter().all(|(key, value)| match key.as_str() {
                "steps" => value.is_array(),
                "route" | "state" => value.is_string(),
                _ => false,
            })
        }),
        "DELEGATION_UNSUPPORTED_PLAN",
    )?;
    build::validate_plan(&plan["steps"])?;
    let steps = plan["steps"].as_array().ok_or("INVALID_TEST_PLAN")?;
    require(
        steps
            .last()
            .is_some_and(|step| reached_assertion(&step["action"])),
        "DELEGATION_REACHED_STATE_REQUIRED",
    )?;
    workflow::preview_input("delegation-proposal", CHECKS[0].0, CHECKS[0].1, plan)?;
    Ok(plan)
}

pub(super) struct Verified {
    receipt: Value,
    deadline: i64,
}
impl Verified {
    pub(super) fn parts(self) -> (Value, design_harness_store::StudioVerificationWindow) {
        (
            self.receipt,
            design_harness_store::StudioVerificationWindow {
                deadline: self.deadline,
                minimum_remaining_seconds: FINAL_RESERVE.as_secs() as u32,
            },
        )
    }
}

fn context(s: &Store, doc: &Studio, drafts: &[DraftPin]) -> R<String> {
    let plan = supported_contract(&doc.options)?;
    require(
        matches!(doc.state, Stage::Gallery)
            && doc.chosen.is_none()
            && doc.versions.is_empty()
            && doc.active_version.is_none()
            && doc.boards.len() == 2,
        "DELEGATION_REQUIRES_TWO_UNCHOSEN_FINALISTS",
    )?;
    require(
        !s.runs(&doc.session_id)?
            .iter()
            .any(|r| r.state == design_harness_core::RunState::Running),
        "RUN_ALREADY_ACTIVE",
    )?;
    let mut finalists = Vec::new();
    let mut paired = Vec::new();
    for pin in drafts {
        let board = doc.board(&pin.board_id)?;
        let study = doc.study(&board.study_id)?;
        gallery::validate_study(s, study)?;
        let mut frames = Vec::new();
        for view in VIEWS {
            let picture = board.frames.get(view).ok_or("FINALIST_INCOMPLETE")?;
            let layout = board.layouts.get(view).ok_or("FINALIST_INCOMPLETE")?;
            s.studio_layout(layout)?;
            let size = (picture.width, picture.height);
            let pixels = Store::studio_capture_pixel_digest(&s.read_blob(&picture.sha256)?, size)?;
            frames.push((size, pixels, layout));
        }
        paired.push(frames.clone());
        finalists.push(json!({"pin":pin,"study":study,"board":board,"frames":frames}));
    }
    let a = doc.board(&drafts[0].board_id)?;
    let b = doc.board(&drafts[1].board_id)?;
    require(
        a.composition != b.composition
            && contrast::distinct(doc, a, b)
            && paired[0]
                .iter()
                .zip(&paired[1])
                .enumerate()
                .all(|(i, (x, y))| x.0 == y.0 && (i >= 2 || x.1 != y.1)),
        "DELEGATION_FINALISTS_NOT_COMPARABLE",
    )?;
    Ok(digest(&serde_json::to_vec(
        &json!({"contract":"studio-delegation-static-v2",
        "project":doc.project_id,"session":doc.session_id,"round":doc.round,
        "brief":doc.brief,"mode":doc.mode,"materials":doc.required_materials,
        "plan":plan,"finalists":finalists,"viewports":CHECKS}),
    )?))
}

pub(super) fn arm(
    s: &mut Store,
    mut doc: Studio,
    revision: u32,
    confirm: bool,
    drafts: Vec<DraftPin>,
) -> R<Value> {
    doc.check(revision)?;
    require(confirm, "DELEGATION_CONFIRM_REQUIRED")?;
    require(
        doc.delegation_attempt.is_none(),
        "DELEGATION_ROUND_ALREADY_ATTEMPTED",
    )?;
    let drafts = normalize(drafts)?;
    let binding = context(s, &doc, &drafts)?;
    doc.delegation = Some(Grant {
        round: doc.round,
        armed_revision: revision.checked_add(1).ok_or("REVISION_OVERFLOW")?,
        binding,
        drafts,
    });
    doc.commit(s)
}

pub(super) fn revoke(s: &mut Store, mut doc: Studio, revision: u32) -> R<Value> {
    doc.check(revision)?;
    require(doc.delegation.take().is_some(), "DELEGATION_NOT_ARMED")?;
    if let Some(a) = doc.delegation_attempt.as_mut() {
        a.reason = Some(AttemptEnd::DelegationRevoked);
    }
    doc.commit(s)
}

fn authorized(s: &Store, doc: &Studio, revision: u32, drafts: &[DraftPin]) -> R<String> {
    doc.check(revision)?;
    let grant = doc.delegation.as_ref().ok_or("DELEGATION_NOT_ARMED")?;
    let armed_revision = if let Some(attempt) = &doc.delegation_attempt {
        require(
            attempt.round == doc.round
                && attempt.in_flight_revision == revision
                && now()? < attempt.deadline,
            "DELEGATION_CONSENT_STALE",
        )?;
        attempt.armed_revision
    } else {
        revision
    };
    require(
        grant.round == doc.round
            && grant.armed_revision == armed_revision
            && grant.drafts == drafts,
        "DELEGATION_CONSENT_STALE",
    )?;
    let current = context(s, doc, drafts)?;
    require(current == grant.binding, "DELEGATION_EVIDENCE_CHANGED")?;
    Ok(current)
}

#[derive(Serialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "snake_case")]
enum Decision {
    Pass,
    Fail,
    Open,
}

struct Prepared {
    files: BTreeMap<String, Vec<u8>>,
    image_policy: Value,
    digest: String,
}

fn prepare(p: &Project, s: &Store, doc: &Studio, draft: &Draft) -> R<Prepared> {
    // Keep active in-page code out of the evidence lane. An untrusted draft
    // must not be able to interfere with the verifier in its own document.
    let html = scraper::Html::parse_document(&draft.html);
    let elements = scraper::Selector::parse("*").expect("static selector");
    for node in html.select(&elements) {
        let node = node.value();
        let external_action = matches!(node.name(), "a" | "area")
            && node.attr("href").is_some_and(|href| {
                let href = href.trim().to_ascii_lowercase();
                href.starts_with("tel:") || href.starts_with("mailto:")
            });
        require(!external_action, "DELEGATION_EXTERNAL_ACTION_NOT_ALLOWED")?;
        require(
            !matches!(
                node.name(),
                "script" | "iframe" | "frame" | "object" | "embed" | "svg" | "math" | "template"
            ) && !(node.name() == "meta" && node.attr("http-equiv").is_some())
                && node
                    .attrs()
                    .all(|(key, _)| !key.starts_with("on") && key != "srcdoc"),
            "DELEGATION_STATIC_DRAFT_REQUIRED",
        )?;
    }
    let board = doc.board(&draft.board_id)?;
    let files = build::materialize(p, s, doc, board, draft.site())?;
    let hashes = files
        .iter()
        .map(|(name, bytes)| (name, digest(bytes)))
        .collect::<BTreeMap<_, _>>();
    let mut image_policy = json!({});
    build::add_image_policy(&mut image_policy, doc, doc.study(&board.study_id)?, &files);
    Ok(Prepared {
        digest: digest(&serde_json::to_vec(&hashes)?),
        files,
        image_policy,
    })
}

fn reached_assertion(action: &Value) -> bool {
    matches!(
        action.as_str(),
        Some("expectVisible" | "expectExactText" | "expectFocus")
    )
}

fn proven_steps(flow: &Value, plan: &Value) -> bool {
    let (Some(checks), Some(steps)) = (flow["checks"].as_array(), plan.as_array()) else {
        return false;
    };
    flow["flowPassed"] == true
        && !steps.is_empty()
        && checks.len() == steps.len()
        && checks
            .iter()
            .zip(steps)
            .enumerate()
            .all(|(i, (actual, expected))| {
                actual["ok"] == true
                    && actual["index"].as_u64() == Some(i as u64)
                    && actual["action"] == expected["action"]
            })
}

pub(crate) fn reached_audit_report(dir: &Path, flow: &Value, plan: &Value) -> R<Value> {
    require(proven_steps(flow, plan), "DELEGATION_FLOW_PROOF_MISMATCH")?;
    let steps = plan.as_array().ok_or("INVALID_TEST_PLAN")?;
    require(
        steps
            .last()
            .is_some_and(|step| reached_assertion(&step["action"])),
        "DELEGATION_REACHED_STATE_REQUIRED",
    )?;
    let data = &flow["reachedAudit"];
    let route = text(&flow["subject"], "finalRouteSha256")?;
    require(
        design_harness_core::valid_digest(route)
            && data["finalRouteSha256"] == route
            && data["stepIndex"].as_u64() == Some((steps.len() - 1) as u64),
        "DELEGATION_REACHED_AUDIT_UNBOUND",
    )?;
    let file = text(&flow["evidence"], "audit_reached")?;
    // The full envelope has already passed verify_receipt. Also check this
    // specific binding before opening it, including runtime callers in tests.
    let sha = file
        .strip_suffix(".json")
        .ok_or("DELEGATION_AUDIT_PROOF_MISMATCH")?;
    require(
        design_harness_core::valid_digest(sha),
        "DELEGATION_AUDIT_PROOF_MISMATCH",
    )?;
    let bytes = bounded(&dir.join(file), 1024 * 1024)?;
    require(digest(&bytes) == sha, "DELEGATION_AUDIT_PROOF_MISMATCH")?;
    let stored: Value = serde_json::from_slice(&bytes)?;
    require(&stored == data, "DELEGATION_AUDIT_PROOF_MISMATCH")?;
    Ok(stored["report"].clone())
}

/// None is not a pass: an incomplete, malformed or empty report cannot decide.
pub(crate) fn audit_is_clear(report: &Value) -> Option<bool> {
    let violations = report["violations"].as_array()?;
    let incomplete = report["incomplete"].as_array()?;
    if !incomplete.is_empty()
        || report["passes"].as_u64().unwrap_or(0) == 0
        || violations.len() > 128
        || !violations.iter().all(|v| {
            matches!(
                v["impact"].as_str(),
                Some("minor" | "moderate" | "serious" | "critical")
            ) && v["rule"]
                .as_str()
                .is_some_and(design_harness_core::valid_id)
                && v["count"].as_u64().is_some_and(|n| n > 0)
        })
    {
        return None;
    }
    Some(
        !violations
            .iter()
            .any(|v| matches!(v["impact"].as_str(), Some("serious" | "critical"))),
    )
}

#[derive(Serialize)]
struct AuditFinding {
    phase: &'static str,
    rule: String,
    impact: String,
    count: u64,
}

#[derive(Serialize)]
struct Check {
    viewport: (u32, u32),
    browser: String,
    opening_route: String,
    end_route: String,
    decision: Decision,
    evidence: Vec<String>,
    hard_failure: Option<&'static str>,
    audit_findings: Vec<AuditFinding>,
    checked_steps: usize,
}

fn assess(
    cap: &Value,
    flow: &Value,
    audit: &Value,
    reached: &Value,
    policy: &Value,
) -> (Decision, Option<&'static str>) {
    let sound = [cap, flow, audit].iter().all(|v| {
        v["ready"] == true
            && v["errors"]["pageErrors"].as_u64() == Some(0)
            && v["errors"]["httpErrors"].as_u64() == Some(0)
            && v["network"]["blocked"].as_u64() == Some(0)
            && v["metrics"]["brokenImages"].as_u64() == Some(0)
            && v["metrics"]["horizontalOverflow"].as_u64() == Some(0)
    });
    // STEP_FAILED can mean a transport/selector deadline. Do not equate it
    // to an observed design defect. This slice accepts an actual axe finding
    // on a page for which the exact required flow worked in both arms.
    if !sound || flow["flowPassed"] != true || !workflow::image_proof_passed(policy, cap) {
        return (Decision::Open, None);
    }
    match (audit_is_clear(&audit["audit"]), audit_is_clear(reached)) {
        (Some(true), Some(true)) => (Decision::Pass, None),
        (Some(_), Some(_)) => (Decision::Fail, Some("serious_or_critical_axe")),
        _ => (Decision::Open, None),
    }
}

fn observe(
    root: &Path,
    dir: &Path,
    tag: &str,
    viewport: (u32, u32),
    plan: &Value,
    policy: &Value,
    deadline: Instant,
) -> R<Check> {
    let (w, h) = viewport;
    let input = workflow::preview_input(tag, w, h, plan)?;
    let mut open = input.clone();
    let mut flow = input.clone();
    flow["steps"] = plan["steps"].clone();
    flow["audit_reached"] = json!(true);
    for field in ["required_images", "whole_images"] {
        if let Some(v) = policy.get(field) {
            open[field] = v.clone();
        }
    }
    let r = browser::run(
        root,
        dir,
        tag,
        &[
            json!({"op":"capture","input":open}),
            json!({"op":"exercise","input":flow}),
            json!({"op":"audit","input":input}),
        ],
        &dir.join("cancel"),
        deadline.saturating_duration_since(Instant::now()),
    )?;
    let [cap, flow, audit] = r.as_slice() else {
        return fail("DELEGATION_EVIDENCE_INCOMPLETE");
    };
    let browser = text(&cap["subject"], "browser")?;
    let mut evidence = Vec::new();
    for (record, required) in [
        (cap, ["viewport", "graph"]),
        (flow, ["trace", "viewport"]),
        (audit, ["audit", "graph"]),
    ] {
        require(
            !browser.is_empty() && record["subject"]["browser"] == browser,
            "DELEGATION_ENVIRONMENT_CHANGED",
        )?;
        workflow::verify_receipt(dir, record, &input, viewport, |_, _, _, _| Ok(()))?;
        for key in required {
            let artifact = text(&record["evidence"], key)?;
            if key == "viewport" {
                Store::studio_capture_pixel_digest(
                    &bounded(&dir.join(artifact), 16 * 1024 * 1024)?,
                    viewport,
                )?;
            } else if key == "audit" {
                let parsed: Value =
                    serde_json::from_slice(&bounded(&dir.join(artifact), 1024 * 1024)?)?;
                require(parsed == record["audit"], "DELEGATION_AUDIT_PROOF_MISMATCH")?;
            }
            evidence.push(artifact.to_owned());
        }
        evidence.push(digest(&serde_json::to_vec(record)?));
    }
    let steps = plan["steps"].as_array().ok_or("TEST_PLAN_REQUIRED")?;
    let reached = if flow["flowPassed"] == true {
        let proof = reached_audit_report(dir, flow, &plan["steps"])?;
        evidence.push(text(&flow["evidence"], "audit_reached")?.into());
        proof
    } else {
        Value::Null
    };
    let opening_route = text(&cap["subject"], "finalRouteSha256")?;
    let end_route = text(&flow["subject"], "finalRouteSha256")?;
    require(
        design_harness_core::valid_digest(opening_route)
            && design_harness_core::valid_digest(end_route)
            && audit["subject"]["finalRouteSha256"] == opening_route
            && flow["subject"]["reduced_motion"] == false,
        "DELEGATION_ROUTE_OR_STATE_NOT_BOUND",
    )?;
    let (decision, hard_failure) = assess(cap, flow, audit, &reached, policy);
    let mut audit_findings = Vec::new();
    if matches!(decision, Decision::Fail) {
        for (phase, report) in [("opening", &audit["audit"]), ("reached", &reached)] {
            let all = report["violations"]
                .as_array()
                .ok_or("DELEGATION_EVIDENCE_INCOMPLETE")?;
            for v in all {
                let impact = text(v, "impact")?;
                if matches!(impact, "serious" | "critical") {
                    audit_findings.push(AuditFinding {
                        phase,
                        rule: text(v, "rule")?.into(),
                        impact: impact.into(),
                        count: v["count"]
                            .as_u64()
                            .ok_or("DELEGATION_EVIDENCE_INCOMPLETE")?,
                    });
                }
            }
        }
        require(!audit_findings.is_empty(), "DELEGATION_EVIDENCE_INCOMPLETE")?;
    }
    let checked_steps = if flow["flowPassed"] == true {
        steps.len()
    } else {
        0
    };
    Ok(Check {
        viewport,
        browser: browser.into(),
        opening_route: opening_route.into(),
        end_route: end_route.into(),
        decision,
        evidence,
        hard_failure,
        audit_findings,
        checked_steps,
    })
}

fn vote(rows: &[Check]) -> Decision {
    if rows.len() != CHECKS.len() || rows.iter().any(|x| x.decision == Decision::Open) {
        Decision::Open
    } else if rows.iter().any(|x| x.decision == Decision::Fail) {
        Decision::Fail
    } else {
        Decision::Pass
    }
}

fn ask(reason: impl Serialize) -> Value {
    json!({"state":"decision_required","reason":reason,
        "message":"Nessuna direzione scelta o avviata. Scegli una finalista oppure, con prove sufficienti, avvia una nuova serie prima di delegare."})
}

/// Persist only a bounded outcome for this exact attempt, never the source, events, or
/// an older worker's decision over a manual choice/revocation/new series.
fn finish_ask(p: &Project, sid: &str, revision: u32, reason: AttemptEnd) -> R<Value> {
    finish_ask_in(&mut p.store()?, sid, revision, reason)
}

fn finish_ask_in(store: &mut Store, sid: &str, revision: u32, reason: AttemptEnd) -> R<Value> {
    let mut saved = stored(store, sid)?.ok_or("STUDIO_NOT_OPEN")?;
    if saved.revision != revision
        || saved.chosen.is_some()
        || !saved.delegation_attempt.as_ref().is_some_and(|a| {
            a.in_flight_revision == revision && a.round == saved.round && a.reason.is_none()
        })
    {
        return Ok(ask(AttemptEnd::DelegationContextChanged));
    }
    saved
        .delegation_attempt
        .as_mut()
        .expect("checked current attempt")
        .reason = Some(reason);
    saved.delegation = None;
    saved.save_frame(store, None)?;
    Ok(ask(reason))
}

pub(super) fn develop(
    p: &Project,
    mut s: Store,
    mut doc: Studio,
    revision: u32,
    mut drafts: Vec<Draft>,
) -> R<Value> {
    require(
        doc.delegation_attempt.is_none(),
        "DELEGATION_ROUND_ALREADY_ATTEMPTED",
    )?;
    drafts.sort_by(|a, b| a.board_id.cmp(&b.board_id));
    let pins = normalize(drafts.iter().map(Draft::pin).collect())?;
    let binding = authorized(&s, &doc, revision, &pins)?;
    require(
        std::env::var_os("DESIGN_HARNESS_BROWSER_WORKER").is_none(),
        "DELEGATION_BUNDLED_WORKER_REQUIRED",
    )?;
    // Verify that a stopped but still-closing exploration cannot race the
    // private assessment. Store CAS is reacquired after browser work.
    let first = !doc.explorations.iter().any(explore::Run::has_session_lease);
    let _lease =
        recovery::try_session(p, &doc.session_id, first)?.ok_or("EXPLORATION_STILL_CLOSING")?;
    let plan = doc.options["test_plan"].clone();
    let prepared = drafts
        .iter()
        .map(|d| prepare(p, &s, &doc, d))
        .collect::<R<Vec<_>>>()?;
    if prepared[0].digest == prepared[1].digest {
        return Ok(ask("DELEGATION_IDENTICAL_DRAFTS"));
    }
    let sid = doc.session_id.clone();
    // Reserve the entire comparison plus final verification once for this
    // round before spawning anything. Crash/revoke never refunds this claim.
    let began = Instant::now();
    let quota = (PREFLIGHT_LIMIT + FINAL_RESERVE).as_secs();
    let exploration_used = doc
        .explorations
        .iter()
        .map(explore::Run::elapsed_or_reserved_seconds)
        .fold(0u64, u64::saturating_add);
    let maximum = u64::from(design_harness_core::Profile::Studio.budget().minutes) * 60;
    total_reservation(
        doc.delegation_reserved_seconds
            .saturating_add(exploration_used),
        quota,
        maximum,
    )?;
    doc.delegation_reserved_seconds = doc.delegation_reserved_seconds.saturating_add(quota);
    let absolute = now()?
        .checked_add((PREFLIGHT_LIMIT + FINAL_RESERVE).as_secs().try_into()?)
        .ok_or("TIME_LIMIT")?;
    let armed_revision = revision;
    let revision = revision.checked_add(1).ok_or("REVISION_OVERFLOW")?;
    doc.delegation_attempt = Some(Attempt {
        round: doc.round,
        armed_revision,
        in_flight_revision: revision,
        deadline: absolute,
        reason: None,
    });
    doc.save_frame(&mut s, None)?;
    drop(s);
    let tmp = tempfile::tempdir()?;
    let deadline = began + PREFLIGHT_LIMIT;
    let mut evidence = Vec::new();
    for (i, payload) in prepared.iter().enumerate() {
        let site = tmp.path().join(format!("site-{i}"));
        private(&site)?;
        for (name, bytes) in &payload.files {
            require(
                !name.is_empty()
                    && name != "."
                    && name != ".."
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')),
                "DELEGATION_STATIC_DRAFT_REQUIRED",
            )?;
            let file = site.join(name);
            if let Some(parent) = file.parent() {
                private(parent)?;
            }
            atomic(&file, bytes)?;
        }
        let tag = format!("delegate-{}", &payload.digest[..16]);
        let mut rows = Vec::new();
        for vp in CHECKS {
            // No next worker after a consent change or material/snapshot change.
            let s = p.store()?;
            let current = stored(&s, &sid)?.ok_or("STUDIO_NOT_OPEN")?;
            if authorized(&s, &current, revision, &pins).is_err() {
                drop(s);
                return finish_ask(p, &sid, revision, AttemptEnd::DelegationContextChanged);
            }
            drop(s);
            let dir = tmp.path().join(format!("evidence-{i}-{}", vp.0));
            match observe(
                &site,
                &dir,
                &tag,
                vp,
                &plan,
                &payload.image_policy,
                deadline,
            ) {
                Ok(check) => rows.push(check),
                Err(_) => {
                    return finish_ask(p, &sid, revision, AttemptEnd::DelegationEvidenceIncomplete);
                }
            }
        }
        evidence.push(rows);
    }
    if evidence
        .iter()
        .flatten()
        .map(|r| &r.browser)
        .collect::<std::collections::BTreeSet<_>>()
        .len()
        != 1
    {
        return finish_ask(p, &sid, revision, AttemptEnd::DelegationEnvironmentChanged);
    }
    if !evidence[0].iter().zip(&evidence[1]).all(|(a, b)| {
        a.viewport == b.viewport && a.opening_route == b.opening_route && a.end_route == b.end_route
    }) {
        return finish_ask(p, &sid, revision, AttemptEnd::DelegationEvidenceIncomplete);
    }
    let winning = match (vote(&evidence[0]), vote(&evidence[1])) {
        (Decision::Pass, Decision::Fail) => 0,
        (Decision::Fail, Decision::Pass) => 1,
        (Decision::Open, _) | (_, Decision::Open) => {
            return finish_ask(p, &sid, revision, AttemptEnd::DelegationEvidenceIncomplete);
        }
        _ => return finish_ask(p, &sid, revision, AttemptEnd::DelegationNoUniquePass),
    };
    let mut s = p.store()?;
    let mut current = stored(&s, &sid)?.ok_or("STUDIO_NOT_OPEN")?;
    if authorized(&s, &current, revision, &pins).ok().as_deref() != Some(binding.as_str()) {
        drop(s);
        return finish_ask(p, &sid, revision, AttemptEnd::DelegationContextChanged);
    }
    if Instant::now() >= deadline
        || absolute.saturating_sub(now()?) < FINAL_RESERVE.as_secs() as i64
    {
        drop(s);
        return finish_ask(
            p,
            &sid,
            revision,
            AttemptEnd::DelegationFinalReserveUnavailable,
        );
    }
    for (old, draft) in prepared.iter().zip(&drafts) {
        let fresh = prepare(p, &s, &current, draft)?;
        require(
            old.digest == fresh.digest && old.image_policy == fresh.image_policy,
            "DELEGATION_DRAFT_CHANGED",
        )?;
    }
    let board = drafts[winning].board_id.clone();
    // One writer transaction binds actor, consumed consent and the actual
    // verified draft snapshot. Only the normal offline verification follows.
    current.delegation = None;
    current.selected_by = Some(Actor::System);
    current.chosen = Some(board.clone());
    current.state = Stage::Selected;
    let receipt = json!({"scope":"technical_preflight_not_preference","binding":binding,
        "common_deadline":absolute,"required_audits":["opening","reached"],"winner":board,"proof":drafts.iter().zip(&prepared).zip(&evidence).map(|((d,p),rows)|
            json!({"board_id":d.board_id,"draft_sha256":p.digest,"checks":rows})).collect::<Vec<_>>()});
    let run = build::stage_bundle_with_delegation(
        p,
        &mut s,
        current,
        board,
        drafts[winning].site(),
        Verified {
            receipt,
            deadline: absolute,
        },
    );
    drop(s);
    let run = match run {
        Ok(id) => id,
        Err(e)
            if matches!(
                e.downcast_ref::<design_harness_store::Error>(),
                Some(design_harness_store::Error::Guard(
                    "DELEGATION_FINAL_RESERVE_UNAVAILABLE"
                ))
            ) =>
        {
            return finish_ask(
                p,
                &sid,
                revision,
                AttemptEnd::DelegationFinalReserveUnavailable,
            );
        }
        Err(e) => return Err(e),
    };
    workflow::execute(p, &run)?;
    workspace(&p.store()?, &sid)
}

#[cfg(test)]
mod tests;
