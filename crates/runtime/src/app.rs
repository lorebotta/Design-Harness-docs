use super::*;
use design_harness_core::{Mode, Profile, RunState, Verdict};
use serde::Deserialize;
use std::{
    path::Path,
    process::{Command, Stdio},
};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    v: u32,
    id: String,
    op: String,
    input: Value,
}
pub(super) fn exchange(raw: &[u8]) -> Value {
    let req = serde_json::from_slice::<Envelope>(raw);
    let key = req.as_ref().map(|r| r.id.clone()).unwrap_or_default();
    let r = (|| {
        let q = req?;
        if q.v != 1 || !design_harness_core::valid_id(&q.id) || !q.input.is_object() {
            return fail("PROTOCOL_ERROR");
        }
        dispatch(&q.op, &q.input)
    })();
    match r {
        Ok(x) => json!({"v":1,"id":key,"ok":true,"output":x}),
        Err(e) => {
            let detail = e.to_string();
            json!({"v":1,"id":key,"ok":false,"error":{"code":detail.split([':', ' ']).next().unwrap_or("ERROR"),"detail":detail}})
        }
    }
}
pub(super) fn dispatch(op: &str, i: &Value) -> R<Value> {
    let allowed: &[&str] = match op {
        "workspace.get" => &["project_id", "session_id"],
        "project.create" => &["name", "path"],
        "session.create" => &["project_id", "title"],
        "settings.update" => &[
            "project_id",
            "model",
            "provider",
            "profile",
            "offline",
            "allow_remote",
            "online_research",
        ],
        "message.send" => &[
            "project_id",
            "session_id",
            "text",
            "public_page",
            "explore_site",
            "required_materials",
        ],
        "pr1.message" => &["project_id", "session_id", "text"],
        "studio" => &["project_id", "session_id", "command"],
        "library" => &["project_id", "command"],
        "client_memory.manage" => &["project_id", "command"],
        "candidate.reject_all" => &["project_id", "session_id", "reason"],
        "candidate.select" | "preview.get" => &["project_id", "session_id", "candidate_id"],
        "history.restore" => &["project_id", "session_id", "revision_id"],
        "evidence.purge" => &["project_id", "session_id", "run_id", "confirm"],
        "version.apply" | "run.cancel" => &["project_id", "session_id", "run_id"],
        "version.undo" | "journal.resume" => &["project_id", "session_id", "run_id", "journal_id"],
        "version.export" => &["project_id", "session_id", "run_id", "path", "confirm"],
        _ => return fail("UNKNOWN_OPERATION"),
    };
    if i.as_object()
        .ok_or("INPUT_OBJECT_REQUIRED")?
        .keys()
        .any(|k| !allowed.contains(&k.as_str()))
    {
        return fail("UNKNOWN_INPUT_FIELD");
    }
    match op {
        "version.export" => {
            if i["confirm"] != true {
                return fail("CONFIRM_REQUIRED");
            }
            let p = project(id(i, "project_id")?)?;
            let s = p.store()?;
            let rid = id(i, "run_id")?;
            let run = s.run(rid)?;
            if run.session_id != id(i, "session_id")? {
                return fail("RUN_SCOPE");
            }
            let dest = Path::new(text(i, "path")?);
            if let Some(scope) = super::scope::from_config(&p.root, &run.config)? {
                scope.check_output_outside_parent(dest)?;
            }
            export::from_store(&s, rid, dest)
        }
        "workspace.get" => workspace(i),
        "project.create" => {
            let p = register(text(i, "name")?, i["path"].as_str().map(Path::new))?;
            Ok(json!({"project_id":p.key}))
        }
        "session.create" => {
            let p = project(id(i, "project_id")?)?;
            let s = p.store()?.add_session(text(i, "title")?)?;
            Ok(json!({"project_id":p.key,"session_id":s}))
        }
        "settings.update" => {
            let p = project(id(i, "project_id")?)?;
            let mut s = p.settings()?;
            for k in [
                "provider",
                "model",
                "profile",
                "offline",
                "allow_remote",
                "online_research",
            ] {
                if let Some(v) = i.get(k) {
                    let valid = match k {
                        "provider" => v
                            .as_str()
                            .is_some_and(|s| matches!(s, "ollama" | "codex" | "claude")),
                        "profile" => v.as_str().is_some_and(|s| s.parse::<Profile>().is_ok()),
                        "offline" | "allow_remote" | "online_research" => v.is_boolean(),
                        _ => v.as_str().is_some_and(|s| s.len() <= 128),
                    };
                    if !valid {
                        return fail("INVALID_SETTINGS");
                    }
                    s[k] = v.clone()
                }
            }
            put(&p.meta()?.join("settings.json"), &s)?;
            Ok(json!({}))
        }
        "studio" => dispatch_studio(i, studio::BUNDLE_EXPORT_SUPPORTED, |command| {
            studio::dispatch(
                &project(id(i, "project_id")?)?,
                id(i, "session_id")?,
                command,
            )
        }),
        "library" => library::dispatch(&project(id(i, "project_id")?)?, &i["command"]),
        "client_memory.manage" => client_memory::manage(id(i, "project_id")?, &i["command"]),
        "message.send" | "pr1.message" => {
            let p = project(id(i, "project_id")?)?;
            let sid = id(i, "session_id")?;
            let mode = if p.root.join("index.html").try_exists()? {
                Mode::Redesign
            } else {
                Mode::Create
            };
            if op == "message.send" {
                let mut options = json!({});
                for key in ["public_page", "required_materials", "explore_site"] {
                    if let Some(value) = i.get(key) {
                        options[key] = value.clone();
                    }
                }
                return studio::open(&p, sid, text(i, "text")?, mode, &options);
            }
            let mut extra = json!({});
            let s = p.store()?;
            let recent = s.runs(sid)?;
            if let Some(basis) = conversation_basis(&p, &s, sid, &recent)? {
                extra["conversation_basis"] = basis;
            }
            drop(s);
            start(&p, sid, text(i, "text")?, mode, true, Some(&extra))
        }
        "run.cancel" => {
            let p = project(id(i, "project_id")?)?;
            let run = id(i, "run_id")?;
            let record = p.store()?.run(run)?;
            if record.session_id != id(i, "session_id")? {
                return fail("RUN_SCOPE");
            }
            workflow::request_cancel(&p, run)
        }
        "evidence.purge" => {
            if i["confirm"] != true {
                return fail("CONFIRM_REQUIRED");
            }
            let p = project(id(i, "project_id")?)?;
            let rid = id(i, "run_id")?;
            let sid = id(i, "session_id")?;
            if p.store()?.run(rid)?.session_id != sid {
                return fail("RUN_SCOPE");
            }
            purge(&p, rid)
        }
        "version.apply" | "version.undo" | "journal.resume" => {
            let p = project(id(i, "project_id")?)?;
            let rid = id(i, "run_id")?;
            let sid = id(i, "session_id")?;
            let s = p.store()?;
            let record = s.run(rid)?;
            if record.session_id != sid {
                return fail("RUN_SCOPE");
            }
            super::scope::from_config(&p.root, &record.config)?;
            let rows = s.journals_for_run(rid)?;
            let blocked = rows
                .iter()
                .any(|j| j.can_resume || j.state.as_str() == "conflict");
            if op == "journal.resume" {
                let j = id(i, "journal_id")?;
                if !rows.iter().any(|v| v.id == j && v.can_resume) {
                    return fail("JOURNAL_NOT_PREPARED");
                }
                drop(s);
                let res = p.store()?.resume_run_journal(rid, j)?;
                return Ok(json!({"run_id":rid,"journal_id":res.journal,"changed":res.changed}));
            }
            if op == "version.apply" {
                if record.verdict != Some(Verdict::Pass)
                    || !matches!(record.mode, Mode::Create | Mode::Redesign)
                {
                    return fail("APPLY_REQUIRES_PASS");
                }
                if blocked || rows.iter().any(|j| j.can_undo) {
                    return fail("JOURNAL_ALREADY_ACTIVE");
                }
                let b = s.best(rid)?.ok_or("NO_VERIFIED_CANDIDATE")?;
                if let Ok(sel) = get(&p.meta()?.join(format!("selection-{sid}.json")))
                    && ((sel["run"] == rid && sel["candidate"] != b)
                        || (sel["run"] != rid && sel["chosen_after_run"] == rid))
                {
                    return fail("SELECTED_PREVIEW_IS_NOT_VERIFIED_BEST");
                }
                drop(s);
                let allowed = assets::allowed(&p, rid)?;
                let res = p.store()?.apply(rid, "baseline", &allowed)?;
                Ok(json!({"run_id":rid,"journal_id":res.journal,"changed":res.changed}))
            } else {
                let j = id(i, "journal_id")?;
                if blocked || !rows.iter().any(|v| v.id == j && v.can_undo) {
                    return fail("JOURNAL_SCOPE");
                }
                drop(s);
                let allowed = assets::allowed(&p, rid)?;
                let res = p.store()?.restore_snapshot(rid, j, &allowed)?;
                Ok(json!({"run_id":rid,"journal_id":res.journal,"changed":res.changed}))
            }
        }
        "preview.get" | "candidate.select" | "candidate.reject_all" | "history.restore" => {
            let p = project(id(i, "project_id")?)?;
            let sid = id(i, "session_id")?;
            let s = p.store()?;
            if op != "preview.get" && s.studio(sid)?.is_some() {
                return fail("STUDIO_COMMAND_REQUIRED");
            }
            let runs = s.runs(sid)?;
            let mut chosen = None;
            if op == "candidate.reject_all" {
                let reason = i["reason"].as_str().unwrap_or("").trim();
                if reason.len() > 2048 {
                    return fail("REASON_TOO_LONG");
                }
                // V1 identifies the latest eligible run; the request contains no offer revision.
                // This new request never inherits provider permissions or credentials.
                let prev = runs.last().ok_or("NO_DIRECTIONS_TO_REJECT")?;
                let st = get(&p.job(&prev.id)?.join("progress.json")).unwrap_or(Value::Null);
                if !can_reject(prev.mode, prev.state, &st) {
                    return fail("NO_DIRECTIONS_TO_REJECT");
                }
                for c in st["candidates"].as_array().into_iter().flatten() {
                    let bytes = s.artifact(&prev.id, id(c, "id")?)?;
                    if Some(digest(&bytes).as_str()) != c["digest"].as_str() {
                        return fail("ARTIFACT_CHANGED");
                    }
                }
                let mut conf = rejection_intent(&prev.config);
                conf["rejected_run"] = json!(prev.id);
                let msg = format!(
                    "{}\nRiprogetta le alternative: nessuna delle precedenti è adatta. {reason}",
                    prev.config["brief"].as_str().unwrap_or("")
                );
                let mode = prev.mode;
                // Keep the Store used for the eligibility and artifact checks. Reopening it
                // would let another writer replace the latest run before this start.
                return start_with_custody(
                    &p,
                    sid,
                    &msg,
                    mode,
                    true,
                    Some(&conf),
                    Some((s, &prev.id)),
                );
            }
            let cid = if op == "history.restore" {
                id(i, "revision_id")?
            } else {
                id(i, "candidate_id")?
            };
            for r in runs.iter().rev() {
                let d = p.job(&r.id)?;
                if let Ok(state) = get(&d.join("progress.json"))
                    && let Some(c) = state["candidates"]
                        .as_array()
                        .and_then(|cs| cs.iter().find(|c| c["id"] == cid))
                {
                    chosen = Some((r.id.clone(), d, state.clone(), c.clone()));
                    break;
                }
            }
            let (run, d, mut st, c) = chosen.ok_or("UNKNOWN_CANDIDATE")?;
            if op == "preview.get" {
                studio::allow_preview(&s, sid, &run)?;
                let bytes = s.artifact(&run, cid)?;
                if digest(&bytes) != c["digest"].as_str().unwrap_or("") {
                    return fail("ARTIFACT_CHANGED");
                }
                return preview_bundle(&p, &s, &run, cid, &bytes);
            }
            if st["running"] == true {
                return fail("WAIT_FOR_CHECKPOINT");
            }
            drop(s);
            st["selected"] = json!(cid);
            st["selection_source"] = json!("user");
            put(&d.join("progress.json"), &st)?;
            put(
                &p.meta()?.join(format!("selection-{sid}.json")),
                &json!({"run":run,"candidate":cid,"chosen_after_run":runs.last().map(|r|r.id.as_str())}),
            )?;
            p.store()?.append_message(sid,"system",if op=="history.restore"{"Versione ripristinata nell’anteprima; i file del progetto non sono stati sovrascritti."}else{"Alternativa scelta per l’anteprima. La scelta non attesta che i controlli siano superati."})?;
            Ok(json!({"run_id":run}))
        }
        _ => fail("UNKNOWN_OPERATION"),
    }
}
// A preview is not a decision. A restore from history applies to the next turn
// even when its artifact predates the last generation. Never guess on missing
// user evidence; never infer consent from the provisional first candidate.
fn conversation_basis(
    p: &Project,
    s: &Store,
    sid: &str,
    runs: &[design_harness_store::Run],
) -> R<Option<Value>> {
    let basis = |run: &str, cid: &str| -> R<Option<Value>> {
        let bytes = s
            .artifact(run, cid)
            .map_err(|_| "CONVERSATION_BASIS_UNAVAILABLE")?;
        Ok(Some(
            json!({"run":run,"candidate":cid,"sha256":digest(&bytes)}),
        ))
    };
    if let Some(v) = active_choice(p, s, sid, runs)? {
        let run = id(&v, "run")?;
        if s.evidence_purge(run)?.is_some() {
            return Ok(None);
        }
        return basis(run, id(&v, "candidate")?);
    }
    for prior in runs.iter().rev() {
        if !matches!(prior.mode, Mode::Create | Mode::Redesign) {
            continue;
        }
        if prior.state == RunState::Completed
            && prior.verdict == Some(Verdict::Pass)
            && let Some(cid) = s.best(&prior.id)?
        {
            return basis(&prior.id, &cid);
        }
        if supersedes_preview(p, s, prior)? {
            // Neither recycle a rejected design nor replace this inconclusive
            // generation with a previous result that isn't currently selected.
            return Ok(None);
        }
    }
    Ok(None)
}

// A user choice applies until a subsequent generation offers a new decision.
fn active_choice(
    p: &Project,
    s: &Store,
    sid: &str,
    runs: &[design_harness_store::Run],
) -> R<Option<Value>> {
    let Ok(v) = get(&p.meta()?.join(format!("selection-{sid}.json"))) else {
        return Ok(None);
    };
    let source = id(&v, "run")?;
    if !runs.iter().any(|r| r.id == source) {
        return fail("PREVIEW_SCOPE");
    }
    for prior in runs.iter().rev() {
        if v["chosen_after_run"] == prior.id || source == prior.id {
            return Ok(Some(v));
        }
        if supersedes_preview(p, s, prior)? {
            break;
        }
    }
    Ok(None)
}
fn supersedes_preview(p: &Project, s: &Store, prior: &design_harness_store::Run) -> R<bool> {
    if !matches!(prior.mode, Mode::Create | Mode::Redesign) {
        return Ok(false);
    }
    let has_offer = get(&p.meta()?.join("jobs").join(&prior.id).join("progress.json"))
        .ok()
        .is_some_and(|st| st["candidates"].as_array().is_some_and(|v| !v.is_empty()));
    Ok(has_offer
        || prior.config["rejected_run"].is_string()
        || s.evidence_purge(&prior.id)?.is_some()
        || (prior.state == RunState::Completed
            && prior.verdict == Some(Verdict::Pass)
            && s.best(&prior.id)?.is_some()))
}

// These are restrictions/requirements of the task, not grants. In particular
// never inherit provider, model, research enablement, uploads, or allow_remote.
fn rejection_intent(prior: &Value) -> Value {
    let mut extra = json!({});
    for k in [
        "scope",
        "scope_binding",
        "test_plan",
        "assets_manifest",
        "reference",
        "limits",
        "require_professional_reference",
    ] {
        if let Some(v) = prior.get(k) {
            extra[k] = v.clone();
        }
    }
    if prior["no_network"] == true {
        extra["no_network"] = json!(true);
    }
    extra
}

fn can_reject(mode: Mode, state: RunState, st: &Value) -> bool {
    matches!(mode, Mode::Create | Mode::Redesign)
        && state == RunState::Completed
        && st["running"] == false
        && st["candidates"].as_array().is_some_and(|cs| {
            !cs.is_empty()
                && cs.iter().all(|c| {
                    c["id"].as_str().is_some_and(design_harness_core::valid_id)
                        && c["digest"]
                            .as_str()
                            .is_some_and(design_harness_core::valid_digest)
                })
        })
}

/// Narrow, read-only projection of an existing completed report. Older or incomplete
/// reports must not be interpreted as evidence that the comparison was inconclusive.
fn comparison_attention(run_id: &str, report: &Value) -> Option<&'static str> {
    let decision = &report["decision"];
    let comparison = &report["comparison"];
    (report["run"] == run_id
        && report["verdict"] == "OPEN"
        && report["applied"] == false
        && decision["verdict"] == "OPEN"
        && decision["missing"] == json!(["decisive-comparison"])
        && decision["blocking"] == json!([])
        && comparison["ambiguous"] == true
        && comparison["reason"] == "position_or_tie_use_verified_requirements_risk_simplicity"
        && comparison["proof"].as_array().is_some_and(|proof| {
            proof.len() >= 2
                && proof.iter().any(|receipt| receipt != &proof[0])
                && proof
                    .iter()
                    .all(|id| id.as_str().is_some_and(design_harness_core::valid_id))
        }))
    .then_some("comparison_without_agreement")
}

fn workspace_providers(strict_no_network: bool) -> Value {
    json!(
        ["ollama", "codex", "claude"]
            .iter()
            .map(|name| {
                if strict_no_network && *name == "ollama" {
                    return json!({"id":name,"label":name,"available":false,"detail":"PROBE_SKIPPED_STRICT_NO_NETWORK"});
                }
                let prov = match *name {
                    "ollama" => design_harness_providers::Provider::Ollama,
                    "codex" => design_harness_providers::Provider::Codex,
                    _ => design_harness_providers::Provider::Claude,
                };
                let q = design_harness_providers::probe(prov);
                json!({"id":name,"label":name,"available":q.available,"detail":q.status})
            })
            .collect::<Vec<_>>()
    )
}

fn workspace(i: &Value) -> R<Value> {
    let projects = registry(|r| Ok((r.clone(), false)))?;
    let mut w = json!({"projects":projects,"project_id":null,"sessions":[],"session_id":null,"messages":[],"run":null,"candidates":[],"references":[],"events":[],"evidence":[],"history":[],"settings":{"profile":"studio","offline":true,"allow_remote":false,"provider":"ollama","model":""},"providers":[],"preview_id":null});
    let Some(k) = i["project_id"]
        .as_str()
        .or_else(|| projects.first().and_then(|p| p["id"].as_str()))
    else {
        return Ok(w);
    };
    let p = project(k)?;
    w["project_id"] = json!(k);
    w["settings"] = p.settings()?;
    let mut s = p.store()?;
    let sessions = s.sessions()?;
    w["sessions"] = json!(sessions);
    let Some(sid) = i["session_id"]
        .as_str()
        .or_else(|| sessions.last().map(|s| s.id.as_str()))
    else {
        drop(s);
        w["providers"] = workspace_providers(false);
        return Ok(w);
    };
    if !sessions.iter().any(|s| s.id == sid) {
        return fail("UNKNOWN_SESSION");
    }
    w["session_id"] = json!(sid);
    // Resolve the session policy before doing provider discovery. Project-wide
    // offline research preferences are not a strict no-network request.
    let (studio, strict_no_network) = studio::reopen_workspace(&p, &mut s, sid)?;
    w["studio"] = studio;
    w["messages"] = json!(
        s.messages(sid)?
            .into_iter()
            .map(|m| json!({"id":m.seq.to_string(),"role":m.role,"text":m.text}))
            .collect::<Vec<_>>()
    );
    let runs = s.runs(sid)?;
    let runs = if w["studio"].is_object() {
        let active = w["studio"]["active_version"].as_str();
        runs.into_iter()
            .filter(|r| Some(r.id.as_str()) == active)
            .collect::<Vec<_>>()
    } else {
        runs
    };
    let selected = if w["studio"].is_object() {
        None
    } else {
        match active_choice(&p, &s, sid, &runs)? {
            Some(v) if s.evidence_purge(id(&v, "run")?)?.is_none() => Some(v),
            _ => None,
        }
    };
    let mut history = vec![];
    for r in &runs {
        let path = p.job(&r.id)?.join("progress.json");
        if let Ok(st) = get(&path) {
            for c in st["candidates"].as_array().into_iter().flatten() {
                history.push(json!({"id":c["id"],"title":c["title"],"detail":r.created,"current":selected.as_ref().is_some_and(|v|v["candidate"]==c["id"])}));
            }
        }
    }
    w["history"] = json!(history);
    if let Some(r) = runs.last() {
        w["run"] = json!({"id":r.id,"state":r.state,"phase":r.phase,"verdict":r.verdict});
        let js = s.journals_for_run(&r.id)?;
        let blocked = js
            .iter()
            .any(|j| matches!(j.state.as_str(), "prepared" | "conflict"));
        let active = js
            .iter()
            .rev()
            .find(|v| v.can_undo && !blocked)
            .map(|v| v.id.clone());
        let best = s.best(&r.id)?;
        let selected_ok = selected
            .as_ref()
            .is_none_or(|v| v["run"] != r.id || v["candidate"].as_str() == best.as_deref());
        w["run"]["journals"] = json!(js);
        w["run"]["can_reject"] = json!(false);
        w["run"]["can_export"] = json!(p.job(&r.id)?.join("memory-ready.json").is_file());
        w["run"]["can_apply"] = json!(
            matches!(r.mode, Mode::Create | Mode::Redesign)
                && r.verdict == Some(Verdict::Pass)
                && !blocked
                && active.is_none()
                && best.is_some()
                && selected_ok
        );
        w["run"]["applied_journal_id"] = json!(active);
        if r.state == RunState::Completed
            && r.verdict == Some(Verdict::Open)
            && !blocked
            && active.is_none()
            && let Ok(report) = get(&p.job(&r.id)?.join("report.json"))
            && let Some(attention) = comparison_attention(&r.id, &report)
        {
            w["run"]["attention"] = json!(attention);
        }
        w["run"]["can_purge"] = json!(
            matches!(
                r.state,
                RunState::Completed | RunState::Cancelled | RunState::Failed
            ) && s.evidence_purge(&r.id)?.is_none()
                && !blocked
                && active.is_none()
        );
        w["events"]=json!(s.events(&r.id)?.into_iter().map(|e|json!({"id":e.seq.to_string(),"phase":e.data["to"].as_str().unwrap_or(&e.kind),"label":e.data["reason"].as_str().unwrap_or_else(||e.data["to"].as_str().unwrap_or(&e.kind)),"detail":e.timestamp})).collect::<Vec<_>>());
        if let Ok(st) = get(&p.job(&r.id)?.join("progress.json")) {
            w["run"]["can_reject"] = json!(can_reject(r.mode, r.state, &st));
            for k in ["references", "evidence", "candidates"] {
                if st[k].is_array() {
                    w[k] = st[k].clone()
                }
            }
            w["preview_id"] = st["selected"].clone();
            if st["design_findings"]["schema"] == "design-critique/1" {
                w["design_findings"] = st["design_findings"].clone();
            }
        }
        if let Some(sel) = selected.filter(|v| {
            v["run"] == r.id || w["preview_id"].is_null() || v["chosen_after_run"] == r.id
        }) {
            w["preview_id"] = sel["candidate"].clone();
            if w["preview_id"] != Value::Null && sel["run"] != r.id {
                w["run"]["can_apply"] = json!(false);
            }
        }
    }
    // Do not hold the project store lock during provider discovery.
    drop(s);
    w["providers"] = workspace_providers(strict_no_network);
    Ok(w)
}
pub(super) fn start(
    p: &Project,
    sid: &str,
    brief: &str,
    mode: Mode,
    background: bool,
    extra: Option<&Value>,
) -> R<Value> {
    start_with_custody(p, sid, brief, mode, background, extra, None)
}

fn start_with_custody(
    p: &Project,
    sid: &str,
    brief: &str,
    mode: Mode,
    background: bool,
    extra: Option<&Value>,
    rejection: Option<(Store, &str)>,
) -> R<Value> {
    if brief.trim().is_empty() || brief.len() > 16000 {
        return fail("INVALID_BRIEF");
    }
    let (mut s, rejected) = match rejection {
        Some((store, run)) => (store, Some(run)),
        None => (p.store()?, None),
    };
    if matches!(mode, Mode::Create | Mode::Redesign) && s.studio(sid)?.is_some() {
        return fail("STUDIO_COMMAND_REQUIRED");
    }
    if s.runs(sid)?.iter().any(|r| r.state == RunState::Running) {
        return fail("RUN_ALREADY_ACTIVE");
    }
    let mut config = p.settings()?;
    if let Some(obj) = extra.and_then(Value::as_object) {
        for (k, v) in obj {
            config[k] = v.clone()
        }
    }
    let profile = config["profile"].as_str().unwrap_or("studio").parse()?;
    let review_salt = uuid::Uuid::new_v4().simple().to_string();
    let complete_config = |last: Vec<design_harness_store::Message>| {
        let context: Vec<_> = last
            .iter()
            .rev()
            .take(6)
            .map(|m| json!({"role":m.role,"text":m.text.chars().take(800).collect::<String>()}))
            .collect();
        config["review_salt"] = json!(review_salt);
        config["brief"] = json!(brief);
        config["dialogue"] = json!(context.into_iter().rev().collect::<Vec<_>>());
        config
    };
    let run = if let Some(prev) = rejected {
        s.create_rejection_run(sid, prev, brief, mode, profile, complete_config)?
    } else {
        s.append_message(sid, "user", brief)?;
        let config = complete_config(s.messages(sid)?);
        s.create_run(sid, mode, profile, &digest(brief.as_bytes()), &config)?
    };
    drop(s);
    if background {
        let cmd = std::env::current_exe()?;
        let spawn = Command::new(cmd)
            .arg("_job")
            .arg(&p.key)
            .arg(&run)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        if let Err(err) = spawn {
            p.store()?.set_state(
                &run,
                RunState::Failed,
                Some(Verdict::Error),
                "Avvio del processo non riuscito",
            )?;
            return Err(err.into());
        }
        return Ok(json!({"run_id":run,"session_id":sid,"project_id":p.key}));
    }
    workflow::execute(p, &run)?;
    let info = p.store()?.run(&run)?;
    Ok(
        json!({"run_id":run,"session_id":sid,"project_id":p.key,"state":info.state,"verdict":info.verdict,"report":get(&p.job(&run)?.join("report.json"))?}),
    )
}

fn preview_bundle(p: &Project, s: &Store, run: &str, cid: &str, html: &[u8]) -> R<Value> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    let mut bundle =
        json!({"html":std::str::from_utf8(html)?,"assets":{},"captures":{},"warnings":[]});
    let mut budget = 2 * 1024 * 1024;
    let per = 512 * 1024;
    let d = p.job(run)?;
    let mut omitted = 0u32;
    for (label, w) in [("phone", 390), ("tablet", 768), ("desktop", 1440)] {
        let fname = format!("{cid}-{w}-f.png");
        let fallback = format!("{cid}-{w}-a.png");
        let mut found = false;
        for n in [fname, fallback] {
            let path = d.join(n);
            if !path.is_file() {
                continue;
            }
            let Ok(b) = bounded(&path, per) else { continue };
            if b.len() > budget || !b.starts_with(b"\x89PNG\r\n\x1a\n") {
                continue;
            }
            let h = digest(&b);
            let vault = match s.artifact(run, &format!("{cid}-shot-{}", &h[..12])) {
                Ok(x) => x,
                Err(_) => continue,
            };
            if digest(&vault) != h {
                continue;
            }
            budget -= b.len();
            bundle["captures"][label] = json!({"media":"image/png","b64":STANDARD.encode(b)});
            found = true;
            break;
        }
        if !found {
            omitted += 1;
        }
    }
    let record = s.run(run)?;
    let wanted = if matches!(record.mode, Mode::Verify | Mode::Critique)
        && cid == format!("v-{}", &run[..10])
    {
        "source".to_string()
    } else {
        format!("snapshot-{cid}")
    };
    if let Ok(snap) = s.snapshot(run, &wanted) {
        for (name, sha) in snap.files {
            if name == "index.html" {
                continue;
            }
            let media = match Path::new(&name)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str()
            {
                "css" => "text/css",
                "png" => "image/png",
                "jpeg" | "jpg" => "image/jpeg",
                "webp" => "image/webp",
                "gif" => "image/gif",
                "woff2" => "font/woff2",
                "ttf" => "font/ttf",
                "otf" => "font/otf",
                "woff" => "font/woff",
                _ => continue,
            };
            let Some(h) = sha else { continue };
            let b = s.read_blob(&h)?;
            if b.len() > per || b.len() > budget {
                omitted += 1;
                continue;
            }
            budget -= b.len();
            bundle["assets"][name] = json!({"media":media,"b64":STANDARD.encode(b)});
        }
    }
    if omitted > 0 {
        bundle["warnings"] =
            json!(["Alcune catture o risorse non sono ancora disponibili per questa anteprima."])
    }
    Ok(bundle)
}

pub(super) fn purge(p: &Project, rid: &str) -> R<Value> {
    let job = p.job(rid)?;
    let guard = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(job.join("job.lock"))?;
    guard.try_lock().map_err(|_| "JOB_STILL_CLOSING")?;
    let receipt = p.store()?.purge_run_evidence(rid)?;
    let v = json!(receipt);
    if v["status"] != "finished" {
        return fail("PURGE_INCOMPLETE");
    }
    let root = p.meta()?.join("jobs");
    let dir = root.join(rid);
    if root.is_dir() && root.canonicalize()? != root {
        return fail("UNSAFE_JOBS_ROOT");
    }
    match fs::symlink_metadata(&dir) {
        Ok(m) if m.is_dir() && dir.canonicalize()? == dir => fs::remove_dir_all(dir)?,
        Ok(_) => return fail("PURGE_PATH_CHANGED"),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        Err(e) => return Err(e.into()),
    };
    Ok(v)
}

// Do not look up a project or run Studio recovery for an export this OS cannot perform.
fn dispatch_studio(
    input: &Value,
    bundle_export_supported: bool,
    next: impl FnOnce(&Value) -> R<Value>,
) -> R<Value> {
    let command = &input["command"];
    studio::preflight_bundle_export(command, bundle_export_supported, || {
        id(input, "project_id")?;
        id(input, "session_id")?;
        Ok(())
    })?;
    next(command)
}

#[cfg(test)]
mod studio_bundle_preflight_tests {
    use super::*;

    fn export() -> Value {
        json!({"project_id":"a12-project", "session_id":"a12-session", "command":{
            "action":"export_bundle", "revision":7, "run_id":"a12-run",
            "path":"unused-synthetic-destination", "confirm":true
        }})
    }

    fn must_not_open(_: &Value) -> R<Value> {
        panic!("the unsupported command reached project lookup")
    }

    #[test]
    fn supported_export_and_other_commands_use_the_existing_dispatch() {
        let input = export();
        let get = json!({"command":{"action":"get"}});
        let restore = json!({"command":{"action":"restore","revision":7,"run_id":"a12-run","reason":"Own fixture"}});
        let malformed =
            json!({"command":{"action":"implement","revision":7,"board_id":"a12-board"}});
        for (request, export_supported) in [
            (&input, true),
            (&get, true),
            (&get, false),
            (&restore, false),
            (&malformed, true),
        ] {
            let reply = dispatch_studio(request, export_supported, |command| {
                assert_eq!(command, &request["command"]);
                Ok(json!({"dispatched":true}))
            })
            .unwrap();
            assert_eq!(reply, json!({"dispatched":true}));
        }
    }

    #[test]
    fn unsupported_export_stops_before_project_lookup() {
        assert_eq!(
            dispatch_studio(&export(), false, must_not_open)
                .unwrap_err()
                .to_string(),
            "STUDIO_EXPORT_PLATFORM_NOT_QUALIFIED"
        );
    }

    #[test]
    fn malformed_studio_command_on_unsupported_platform_does_not_open_project() {
        let malformed =
            json!({"command":{"action":"implement","revision":7,"board_id":"a12-board"}});
        let err = dispatch_studio(&malformed, false, must_not_open)
            .unwrap_err()
            .to_string();
        assert!(err.contains("missing field `html`"), "{err}");
    }

    #[test]
    fn unsupported_export_checks_ids_schema_and_confirmation_without_project_lookup() {
        let mut input = export();
        input["project_id"] = json!(false);
        assert_eq!(
            dispatch_studio(&input, false, must_not_open)
                .unwrap_err()
                .to_string(),
            "INVALID_project_id"
        );

        let mut input = export();
        input["command"]["confirm"] = json!(false);
        assert_eq!(
            dispatch_studio(&input, false, must_not_open)
                .unwrap_err()
                .to_string(),
            "STUDIO_EXPORT_CONFIRM_REQUIRED"
        );

        for (field, invalid, expected) in [
            ("confirm", json!("true"), "invalid type"),
            ("path", json!(7), "invalid type"),
            ("extra", json!(true), "unknown field"),
        ] {
            let mut input = export();
            input["command"][field] = invalid;
            let err = dispatch_studio(&input, false, must_not_open)
                .unwrap_err()
                .to_string();
            assert!(err.contains(expected), "{err}");
        }
        let mut input = export();
        input["command"].as_object_mut().unwrap().remove("confirm");
        let err = dispatch_studio(&input, false, must_not_open)
            .unwrap_err()
            .to_string();
        assert!(err.contains("missing field `confirm`"), "{err}");
    }
}

#[cfg(test)]
mod attention_tests {
    use super::*;

    #[test]
    fn new_generation_keeps_task_boundaries_but_no_previous_grants() {
        let old = json!({"profile":"fast","provider":"claude","model":"old","offline":false,
          "online_research":true,"allow_remote":true,"allow_reference_upload":true,
          "no_network":true,"limits":{"cost_micros":0},"scope":"/catalogo","scope_binding":{"route":"/catalogo"},
          "require_professional_reference":true,"test_plan":{"steps":[]},"conversation_basis":"old","future_grant":true});
        assert_eq!(
            rejection_intent(&old),
            json!({"no_network":true,"limits":{"cost_micros":0},
          "scope":"/catalogo","scope_binding":{"route":"/catalogo"},
          "require_professional_reference":true,"test_plan":{"steps":[]}})
        );
        assert_eq!(rejection_intent(&json!({"no_network":false})), json!({}));
    }

    #[test]
    fn only_a_completed_generation_with_candidates_can_be_rejected() {
        let st = json!({"running":false,"candidates":[{"id":"c-test","digest":digest(b"test")}]});
        for mode in [Mode::Create, Mode::Redesign] {
            assert!(can_reject(mode, RunState::Completed, &st));
        }
        for state in [
            RunState::Pending,
            RunState::Running,
            RunState::Paused,
            RunState::Cancelled,
            RunState::Failed,
        ] {
            assert!(!can_reject(Mode::Create, state, &st));
        }
        assert!(!can_reject(Mode::Verify, RunState::Completed, &st));
        for v in [
            Value::Null,
            json!({"running":false,"candidates":[]}),
            json!({"running":false,"candidates":[{"id":"x"}]}),
        ] {
            assert!(!can_reject(Mode::Create, RunState::Completed, &v));
        }
    }
    fn report() -> Value {
        json!({
            "run":"same-run", "verdict":"OPEN", "applied":false,
            "decision":{"verdict":"OPEN","missing":["decisive-comparison"],"blocking":[]},
            "comparison":{"ambiguous":true,"reason":"position_or_tie_use_verified_requirements_risk_simplicity","proof":["first-shot","second-shot"]}
        })
    }

    #[test]
    fn only_a_documented_inconclusive_comparison_gets_the_public_signal() {
        let saved = report();
        assert_eq!(
            comparison_attention("same-run", &saved),
            Some("comparison_without_agreement")
        );
        assert_eq!(comparison_attention("other-run", &saved), None);
        for (path, value) in [
            ("/verdict", json!("ERROR")),
            ("/applied", json!(true)),
            ("/decision/verdict", json!("FAIL")),
            (
                "/decision/missing",
                json!(["independent-review", "decisive-comparison"]),
            ),
            ("/decision/missing", json!(["technical-verification"])),
            ("/decision/blocking", json!(["flow-390"])),
            ("/comparison/ambiguous", json!(false)),
            ("/comparison/reason", json!("only_non_rejected_candidate")),
            ("/comparison/proof", json!([])),
            ("/comparison/proof", json!(["only-one-receipt"])),
            ("/comparison/proof", json!(["duplicate", "duplicate"])),
        ] {
            let mut other = saved.clone();
            *other.pointer_mut(path).unwrap() = value;
            assert_eq!(comparison_attention("same-run", &other), None, "{path}");
        }
        let legacy = json!({"run":"same-run","verdict":"OPEN","applied":false,"reason":"Manca una verifica necessaria."});
        assert_eq!(comparison_attention("same-run", &legacy), None);
    }
}
