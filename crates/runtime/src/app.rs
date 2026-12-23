use super::*;
use design_harness_core::{Mode, Profile, RunState, Verdict};
use design_harness_providers as ai;
use serde::Deserialize;
use std::path::Path;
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
        "language.set" => &["language"],
        "provider.status" => &["provider"],
        "provider.open" => &["provider", "action"],
        "project.create" => &["name", "path"],
        "project.delete" => &["project_id", "confirm"],
        "session.create" => &["project_id", "title"],
        "settings.update" => &[
            "project_id",
            "model",
            "effort",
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
        "studio" => &["project_id", "session_id", "command"],
        "library" => &["project_id", "command"],
        "client_memory.manage" => &["project_id", "command"],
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
        "language.set" => {
            let chosen = text(i, "language")?;
            if !matches!(chosen, "it" | "en") {
                return fail("INVALID_LANGUAGE");
            }
            atomic(&home()?.join("language"), chosen.as_bytes())?;
            speak_english(chosen == "en");
            Ok(json!({}))
        }
        // Asked again every time: models and levels change without a new version of this program.
        "provider.status" => Ok(ai::status(person_ai(i)?).map_err(|e| e.to_string())?),
        "provider.open" => {
            let why = serde_json::from_value(i["action"].clone()).map_err(|_| "INVALID_ACTION")?;
            ai::visit(person_ai(i)?, why).map_err(|e| e.to_string())?;
            Ok(json!({}))
        }
        "project.create" => {
            let p = register(text(i, "name")?, i["path"].as_str().map(Path::new))?;
            Ok(json!({"project_id":p.key}))
        }
        "project.delete" => {
            if i["confirm"] != true {
                return fail("CONFIRM_REQUIRED");
            }
            remove::project(id(i, "project_id")?)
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
                "effort",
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
        "studio" => studio::dispatch(
            &project(id(i, "project_id")?)?,
            id(i, "session_id")?,
            &i["command"],
        ),
        "library" => library::dispatch(&project(id(i, "project_id")?)?, &i["command"]),
        "client_memory.manage" => client_memory::manage(id(i, "project_id")?, &i["command"]),
        "message.send" => {
            let p = project(id(i, "project_id")?)?;
            let mode = if p.root.join("index.html").try_exists()? {
                Mode::Redesign
            } else {
                Mode::Create
            };
            let mut options = json!({});
            for key in ["public_page", "required_materials", "explore_site"] {
                if let Some(value) = i.get(key) {
                    options[key] = value.clone();
                }
            }
            studio::open(&p, id(i, "session_id")?, text(i, "text")?, mode, &options)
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
                s.best(rid)?.ok_or("NO_VERIFIED_CANDIDATE")?;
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
        _ => fail("UNKNOWN_OPERATION"),
    }
}
/// One of the three a person can choose; never the simulation.
fn person_ai(i: &Value) -> R<ai::Provider> {
    match text(i, "provider")? {
        "ollama" => Ok(ai::Provider::Ollama),
        "codex" => Ok(ai::Provider::Codex),
        "claude" => Ok(ai::Provider::Claude),
        _ => fail("INVALID_PROVIDER"),
    }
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
                    "ollama" => ai::Provider::Ollama,
                    "codex" => ai::Provider::Codex,
                    _ => ai::Provider::Claude,
                };
                let q = ai::probe(prov);
                json!({"id":name,"label":name,"available":q.available,"detail":q.status})
            })
            .collect::<Vec<_>>()
    )
}

fn workspace(i: &Value) -> R<Value> {
    let projects = registry(|r| Ok((r.clone(), false)))?;
    let mut w = json!({"language":if english(){"en"}else{"it"},"projects":projects,"project_id":null,"sessions":[],"session_id":null,"messages":[],"run":null,"events":[],"settings":{"profile":"studio","offline":true,"allow_remote":false,"provider":"ollama","model":""},"providers":[]});
    let Some(k) = i["project_id"]
        .as_str()
        .or_else(|| projects.first().and_then(|p| p["id"].as_str()))
    else {
        // The first window ever opened must already offer the person's own AI.
        w["providers"] = workspace_providers(false);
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
        w["run"]["journals"] = json!(js);
        w["run"]["can_export"] = json!(p.job(&r.id)?.join("memory-ready.json").is_file());
        w["run"]["can_apply"] = json!(
            matches!(r.mode, Mode::Create | Mode::Redesign)
                && r.verdict == Some(Verdict::Pass)
                && !blocked
                && active.is_none()
                && best.is_some()
        );
        w["run"]["applied_journal_id"] = json!(active);
        w["run"]["can_purge"] = json!(
            matches!(
                r.state,
                RunState::Completed | RunState::Cancelled | RunState::Failed
            ) && s.evidence_purge(&r.id)?.is_none()
                && !blocked
                && active.is_none()
        );
        w["events"]=json!(s.events(&r.id)?.into_iter().map(|e|json!({"id":e.seq.to_string(),"phase":e.data["to"].as_str().unwrap_or(&e.kind),"label":e.data["reason"].as_str().unwrap_or_else(||e.data["to"].as_str().unwrap_or(&e.kind)),"detail":e.timestamp})).collect::<Vec<_>>());
    }
    // Do not hold the project store lock during provider discovery.
    drop(s);
    w["providers"] = workspace_providers(strict_no_network);
    Ok(w)
}
/// Verify or inspect a local project from the terminal.
pub(super) fn start(p: &Project, sid: &str, brief: &str, mode: Mode, extra: &Value) -> R<Value> {
    if brief.trim().is_empty() || brief.len() > 16000 {
        return fail("INVALID_BRIEF");
    }
    let mut s = p.store()?;
    if s.runs(sid)?.iter().any(|r| r.state == RunState::Running) {
        return fail("RUN_ALREADY_ACTIVE");
    }
    let mut config = p.settings()?;
    for (k, v) in extra.as_object().into_iter().flatten() {
        config[k] = v.clone()
    }
    config["brief"] = json!(brief);
    let profile = config["profile"].as_str().unwrap_or("studio").parse()?;
    s.append_message(sid, "user", brief)?;
    let run = s.create_run(sid, mode, profile, &digest(brief.as_bytes()), &config)?;
    drop(s);
    workflow::execute(p, &run)?;
    let info = p.store()?.run(&run)?;
    Ok(
        json!({"run_id":run,"session_id":sid,"project_id":p.key,"state":info.state,"verdict":info.verdict,"report":get(&p.job(&run)?.join("report.json"))?}),
    )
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
