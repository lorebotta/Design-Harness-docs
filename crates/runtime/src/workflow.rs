//! Verification of one immutable version: six widths, its own steps, axe and receipts.
use super::*;
use design_harness_core::{self as core, Mode, Phase, RunState, Verdict};
use design_harness_store::Run;
use std::collections::BTreeSet;
const XS: [(u32, u32); 6] = [
    (320, 720),
    (390, 844),
    (768, 1024),
    (1024, 768),
    (1440, 900),
    (1920, 1080),
];
fn advance(p: &Project, r: &str, phase: Phase) -> R<()> {
    let mut s = p.store()?;
    let record = s.run(r)?;
    if record.state != RunState::Running {
        return fail("RUN_NOT_ACTIVE");
    }
    if record.phase == phase {
        return Ok(());
    }
    s.transition(r, phase)?;
    Ok(())
}
fn control_lock(dir: &Path) -> R<fs::File> {
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("control.lock"))?;
    lock.lock()?;
    Ok(lock)
}
pub(super) fn job_lock(dir: &Path) -> R<fs::File> {
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("job.lock"))?;
    lock.try_lock().map_err(|_| "JOB_ALREADY_RUNNING")?;
    Ok(lock)
}
fn report_budget(store: &Store, run: &str, report: &mut Value) -> R<()> {
    report["reserved_usage"] = json!(store.reserved_usage(run)?);
    report["known_cost"] = Value::Null;
    report["subscription_quota_remaining"] = Value::Null;
    Ok(())
}
fn write_cancelled(p: &Project, run: &str, dir: &Path) -> R<Value> {
    let s = p.store()?;
    let r = s.run(run)?;
    let mut ui = get(&dir.join("progress.json")).unwrap_or(json!({}));
    ui["running"] = json!(false);
    put(&dir.join("progress.json"), &ui)?;
    let mut body = json!({"run":run,"run_id":run,"state":"cancelled","reason":"CANCELLED","exit_code":130,"phase":r.phase,
      "calls":r.spent,"budget":r.cap,"journal_modified":false,"journals":s.journals_for_run(run)?,
      "applied":false,"reference_coverage":"unavailable"});
    report_budget(&s, run, &mut body)?;
    put(&dir.join("report.json"), &body)?;
    Ok(body)
}
/// Durable cancellation via CLI or desktop, without changing project sources or journals.
pub(super) fn request_cancel(p: &Project, run: &str) -> R<Value> {
    let dir = p.job(run)?;
    let _guard = control_lock(&dir)?;
    let mut store = p.store()?;
    let r = store.run(run)?;
    if r.state != RunState::Cancelled {
        if !r.state.permits(RunState::Cancelled) {
            return Ok(
                json!({"run_id":run,"state":r.state,"verdict":"OPEN","accepted":false,"reason":"RUN_NOT_CANCELLABLE"}),
            );
        }
        // This is a cancellation request, not a proof all children have already stopped.
        atomic(&dir.join("cancel"), b"cancelled")?;
        store.set_state(
            run,
            RunState::Cancelled,
            None,
            tr("Interrotto dall’utente", "Stopped by the user"),
        )?;
    }
    drop(store);
    write_cancelled(p, run, &dir)
}
fn finish(p: &Project, r: &Run, verdict: Verdict, why: &str, detail: &Value) -> R<()> {
    let d = p.job(&r.id)?;
    let _guard = control_lock(&d)?;
    if p.store()?.run(&r.id)?.state == RunState::Cancelled {
        write_cancelled(p, &r.id, &d)?;
        return Ok(());
    }

    let mut st = get(&d.join("progress.json")).unwrap_or(json!({}));
    st["running"] = json!(false);
    if let Some(f) = detail.get("design_findings") {
        st["design_findings"] = f.clone();
    }
    if let Some(list) = st["evidence"].as_array_mut() {
        list.push(json!({"id":"conclusion","label":tr("Esito della lavorazione", "Result of the work"),"status":verdict,"detail":why}));
    }
    put(&d.join("progress.json"), &st)?;
    let mut report = detail.clone();
    if report["design_findings"].is_null() && st["design_findings"].is_object() {
        report["design_findings"] = st["design_findings"].clone();
    }
    report["run"] = json!(r.id);
    report["verdict"] = json!(verdict);
    report["reason"] = json!(why);
    report["applied"] = json!(false);
    if report["reference_coverage"].is_null() {
        report["reference_coverage"] = json!("unavailable");
    }
    let mut s = p.store()?;
    report_budget(&s, &r.id, &mut report)?;
    put(&d.join("report.json"), &report)?;
    if s.run(&r.id)?.state == RunState::Running {
        s.set_state(
            &r.id,
            if verdict == Verdict::Error {
                RunState::Failed
            } else {
                RunState::Completed
            },
            Some(verdict),
            why,
        )?;
    }
    s.append_message(&r.session_id, "assistant", why)?;
    Ok(())
}
pub(super) fn execute(p: &Project, id: &str) -> R<()> {
    let d = p.job(id)?;
    let _job = job_lock(&d)?;
    let r = {
        let _guard = control_lock(&d)?;
        let store = p.store()?;
        let initial = store.run(id)?;
        if initial.state == RunState::Cancelled {
            drop(store);
            write_cancelled(p, id, &d)?;
            return Ok(());
        }
        if initial.state != RunState::Running {
            return fail("RUN_NOT_ACTIVE");
        }
        initial
    };
    match pipeline(p, &r) {
        Ok(()) => Ok(()),
        Err(e) => {
            if p.store()?.run(id)?.state == RunState::Cancelled {
                let _guard = control_lock(&d)?;
                write_cancelled(p, id, &d)?;
                return Ok(());
            }
            let err = e.to_string();
            let technical = [
                "CORRUPT",
                "INVALID_PHASE_TRANSITION",
                "WORKER_PROTOCOL",
                "STORE_SQL",
                "UNBOUND_EVIDENCE",
            ]
            .iter()
            .any(|k| err.contains(k));
            let verdict = if technical {
                Verdict::Error
            } else {
                Verdict::Open
            };
            finish(
                p,
                &r,
                verdict,
                &format!("{}: {}", verdict, err.chars().take(640).collect::<String>()),
                &json!({"missing":[err.split(':').next().unwrap_or("VERIFICATION")] }),
            )
        }
    }
}
struct Candidate {
    id: String,
    manifest: String,
    snapshot: String,
    checks: Vec<(String, core::CheckState, core::Evidence)>,
}
#[allow(clippy::too_many_arguments)]
fn evidence_at(
    p: &Project,
    r: &Run,
    c: &Candidate,
    label: &str,
    bytes: &[u8],
    media: &str,
    viewport: &str,
    route: &str,
    state: &str,
) -> R<core::Evidence> {
    let mut s = p.store()?;
    let aid = format!("{}-{}-{}", c.id, label, &digest(bytes)[..12]);
    s.put_artifact(&r.id, &aid, media, bytes)?;
    Ok(s.bind_evidence(&r.id, &c.id, &aid, route, state, viewport)?)
}
pub(super) fn preview_input(c: &str, w: u32, h: u32, contract: &Value) -> R<Value> {
    let route = contract.get("route").and_then(Value::as_str).unwrap_or("/");
    let state = contract
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or("ready");
    if !route.starts_with('/')
        || route.starts_with("//")
        || route.contains(['\\', '?'])
        || route.len() > 750
        || !core::valid_id(state)
    {
        return fail("INVALID_LOCAL_ROUTE_OR_STATE");
    }
    Ok(
        json!({"candidate":c,"route":route,"origin_id":"preview1","viewport":{"width":w,"height":h,"dpr":1},"state":state,"locale":"it-IT"}),
    )
}
pub(super) fn verify_receipt(
    dir: &Path,
    v: &Value,
    inp: &Value,
    viewport: (u32, u32),
    mut accept: impl FnMut(&str, &str, &[u8], &str) -> R<()>,
) -> R<()> {
    let (w, h) = viewport;
    let sub = &v["subject"];
    if sub["candidate"] != inp["candidate"]
        || sub["route"] != inp["route"]
        || sub["state"] != inp["state"]
        || sub["viewport"]["width"] != w
        || sub["viewport"]["height"] != h
        || sub["viewport"]["dpr"] != 1
        || sub["browser"].as_str().is_none()
    {
        return fail(tr(
            "UNBOUND_EVIDENCE: contenuto, versione o viewport inattesi",
            "UNBOUND_EVIDENCE: unexpected content, version or viewport",
        ));
    }
    let rows = v["artifacts"].as_array().ok_or("ARTIFACT_LIST_MISSING")?;
    let mut known = BTreeSet::new();
    for f in rows {
        let n = f["id"].as_str().ok_or("ARTIFACT_ID_MISSING")?;
        let (sha, ext) = n.split_once('.').ok_or("ARTIFACT_NAME_INVALID")?;
        if !core::valid_digest(sha)
            || !matches!(ext, "png" | "zip" | "txt" | "json")
            || f["sha256"] != sha
        {
            return fail("CORRUPT_BROWSER_ARTIFACT_ID");
        }
        let bytes = bounded(&dir.join(n), 25 * 1024 * 1024)?;
        if f["size"].as_u64() != Some(bytes.len() as u64) || digest(&bytes) != sha {
            return fail("CORRUPT_BROWSER_ARTIFACT");
        }
        if ext == "png" && !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            return fail("CORRUPT_PNG");
        }
        known.insert(n);
        accept(n, ext, &bytes, text(f, "media")?)?;
    }
    for v in v["evidence"]
        .as_object()
        .ok_or("ARTIFACT_MAP_MISSING")?
        .values()
    {
        if !v.as_str().is_some_and(|x| known.contains(x)) {
            return fail("UNBOUND_EVIDENCE: file senza ricevuta");
        }
    }
    Ok(())
}
// A dependency alone does not establish that the initial viewport shows it.
// The capture receipt binds both PNGs and the named observation to this width.
pub(super) fn image_proof_passed(config: &Value, cap: &Value) -> bool {
    let Some(required) = config.get("required_images") else {
        return true;
    };
    let (Some(groups), Some(checks)) = (required.as_object(), cap["imageChecks"].as_array()) else {
        return false;
    };
    !groups.is_empty()
        && groups.iter().all(|(kind, files)| {
            let without = &cap["evidence"][format!("without_{kind}")];
            without.as_str().is_some_and(|s| s.ends_with(".png"))
                && without != &cap["evidence"]["viewport"]
                && checks.iter().any(|entry| {
                    let file = &entry["file"];
                    let whole = kind == "logo"
                        || config["whole_images"]
                            .as_array()
                            .is_some_and(|v| v.contains(file));
                    entry["kind"] == *kind
                        && file.is_string()
                        && files.as_array().is_some_and(|v| v.contains(file))
                        && entry["changedPixels"].as_u64().is_some_and(|n| n > 0)
                        && (!whole || entry["whole"] == true)
                })
        })
}
fn capture(p: &Project, r: &Run, c: &mut Candidate, contract: &Value) -> R<()> {
    let d = p.job(&r.id)?;
    let root = d.join(&c.id).join("site");
    let scoped = super::scope::from_config(&p.root, &r.config)?;
    let (mount, scoped_contract) = match &scoped {
        Some(scope) => (
            scope.staging(&root)?,
            Some(scope.browser_contract(contract)?),
        ),
        None => (root.clone(), None),
    };
    let contract = scoped_contract.as_ref().unwrap_or(contract);
    assets::materialize(p, &r.id, &c.manifest, &mount)?;
    if let Some(scope) = &scoped {
        scope.check_staging_mount(&root)?;
    }
    let dir = d.join(&c.id).join("final-evidence");
    private(&dir)?;
    // A menu or dialog left open by the steps is a page of its own: audit it too.
    // The worker needs a last step that observes the page itself.
    let audit_reached = contract["steps"]
        .as_array()
        .and_then(|v| v.last())
        .and_then(|v| v["action"].as_str())
        .is_some_and(|a| matches!(a, "expectVisible" | "expectExactText" | "expectFocus"));
    for (w, h) in XS {
        if d.join("cancel").exists() {
            return fail("CANCELLED");
        }
        let inp = preview_input(&c.id, w, h, contract)?;
        let mut initial = inp.clone();
        if let Some(required) = r.config.get("required_images") {
            initial["required_images"] = required.clone();
            if let Some(whole) = r.config.get("whole_images") {
                initial["whole_images"] = whole.clone();
            }
        }
        let mut ex = inp.clone();
        ex["steps"] = contract["steps"].clone();
        if audit_reached {
            ex["audit_reached"] = json!(true);
        }
        let resp = browser::run(
            &root,
            &dir,
            &r.id,
            &[
                json!({"op":"capture","input":initial}),
                json!({"op":"exercise","input":ex}),
                json!({"op":"audit","input":inp}),
            ],
            &d.join("cancel"),
            p.store()?.final_capture_time_remaining(&r.id)?,
        )?;
        if resp.len() != 3 {
            return fail("WORKER_PROTOCOL_MISSING_RESPONSE");
        }
        for v in &resp {
            verify_receipt(&dir, v, &inp, (w, h), |_, ext, bytes, media| {
                evidence_at(
                    p,
                    r,
                    c,
                    ext,
                    bytes,
                    media,
                    &format!("{w}x{h}"),
                    text(&inp, "route")?,
                    text(&inp, "state")?,
                )?;
                Ok(())
            })?
        }
        let cap = &resp[0];
        let flow = &resp[1];
        let audit = &resp[2];
        if scoped.is_some()
            && [cap, flow, audit]
                .iter()
                .any(|entry| entry["network"]["blocked"].as_u64().unwrap_or(0) > 0)
        {
            return super::scope::open(tr(
                "il browser ha bloccato una richiesta non compresa nello snapshot; nessuna uscita autorizzata",
                "the browser blocked a request outside the snapshot; no way out was authorised",
            ));
        }
        if cap["ready"] != true {
            return fail("CAPTURE_NOT_READY");
        }
        let png = text(&cap["evidence"], "viewport")?;
        let shot = bounded(&dir.join(png), 16 * 1024 * 1024)?;
        atomic(&d.join(format!("{}-{w}-f.png", c.id)), &shot)?;
        let vp = format!("{w}x{h}");
        evidence_at(
            p,
            r,
            c,
            "shot",
            &shot,
            "image/png",
            &vp,
            text(&inp, "route")?,
            text(&inp, "state")?,
        )?;
        let fp = evidence_at(
            p,
            r,
            c,
            "flow",
            &serde_json::to_vec(flow)?,
            "application/json",
            &vp,
            text(&inp, "route")?,
            text(&inp, "state")?,
        )?;
        let ap = evidence_at(
            p,
            r,
            c,
            "audit",
            &serde_json::to_vec(audit)?,
            "application/json",
            &vp,
            text(&inp, "route")?,
            text(&inp, "state")?,
        )?;
        let cp = evidence_at(
            p,
            r,
            c,
            "render",
            &serde_json::to_vec(cap)?,
            "application/json",
            &vp,
            text(&inp, "route")?,
            text(&inp, "state")?,
        )?;
        let check = |yes: bool| {
            if yes {
                core::CheckState::Passed
            } else {
                core::CheckState::Blocked
            }
        };
        let flow_state = match flow["flowPassed"].as_bool() {
            Some(ok) if flow["evidence"]["trace"].is_string() => check(ok),
            _ => core::CheckState::Missing,
        };
        c.checks.push((format!("flow-{w}"), flow_state, fp.clone()));
        let clear = |audit: &Value| match audit["violations"].as_array() {
            Some(v) => check(
                !v.iter()
                    .any(|x| matches!(x["impact"].as_str(), Some("serious" | "critical"))),
            ),
            None => core::CheckState::Missing,
        };
        c.checks
            .push((format!("axe-auto-{w}"), clear(&audit["audit"]), ap));
        if audit_reached {
            // The audit's own file is one of the receipts verified above.
            let state = match clear(&flow["reachedAudit"]["report"]) {
                _ if flow["evidence"]["audit_reached"].is_null() => core::CheckState::Missing,
                state => state,
            };
            c.checks.push((format!("axe-reached-{w}"), state, fp));
        }
        let technical = image_proof_passed(&r.config, cap)
            && [cap, flow].iter().all(|v| {
                v["ready"] == true
                    && v["metrics"]["horizontalOverflow"].as_u64() == Some(0)
                    && v["metrics"]["brokenImages"].as_u64() == Some(0)
                    && v["errors"]["pageErrors"].as_u64() == Some(0)
                    && v["errors"]["httpErrors"].as_u64() == Some(0)
                    && v["network"]["blocked"].as_u64() == Some(0)
            });
        c.checks.push((format!("render-{w}"), check(technical), cp));
    }
    Ok(())
}
fn pipeline(p: &Project, r: &Run) -> R<()> {
    let mut ui =
        json!({"running":true,"references":[],"candidates":[],"evidence":[],"selected":null});
    put(&p.job(&r.id)?.join("progress.json"), &ui)?;
    if !matches!(r.mode, Mode::Verify | Mode::Critique) {
        return fail("STUDIO_REQUIRED");
    }
    verify_existing(p, r, &mut ui)
}
fn verify_existing(p: &Project, r: &Run, ui: &mut Value) -> R<()> {
    let contract = r.config.get("test_plan").cloned().ok_or(tr("TEST_PLAN_REQUIRED: fornisci --flow con il percorso osservabile da verificare; nessun controllo fittizio", "TEST_PLAN_REQUIRED: give --flow with the observable path to check; no made-up check"))?;
    flow_contract::validate_steps(&contract["steps"])?;
    let mut s = p.store()?;
    if r.mode == Mode::Critique {
        s.transition(&r.id, Phase::Brief)?;
    }
    s.transition(&r.id, Phase::Capture)?;
    drop(s);
    let snap = if let Some(binding) = r.config.get("studio_snapshot") {
        let s = p.store()?;
        let snapshot = s.snapshot(&r.id, "source")?;
        if digest(&s.artifact(&r.id, "source")?) != text(binding, "digest")? {
            return fail("STUDIO_SNAPSHOT_MISMATCH");
        }
        snapshot
    } else if let Some(src) = r.config.get("verify_source") {
        assets::clone_snapshot(
            p,
            id(src, "run")?,
            &format!("snapshot-{}", id(src, "candidate")?),
            &r.id,
            "source",
        )?
    } else {
        assets::baseline(p, &r.id, "source", r.config.get("assets_manifest"))?
    };
    let mut s = p.store()?;
    let Some(h) = snap.files["index.html"].clone() else {
        return fail("STATIC_ENTRY_MISSING");
    };
    let html = String::from_utf8(s.read_blob(&h)?)?;
    let id = format!("v-{}", &r.id[..10]);
    s.put_artifact(&r.id, &id, "text/html", html.as_bytes())?;
    s.candidate(&r.id, &id, None, "source", None)?;
    let mut c = Candidate {
        id: id.clone(),
        manifest: "source".into(),
        snapshot: digest(&s.artifact(&r.id, "source")?),
        checks: vec![],
    };
    drop(s);
    ui["candidates"] = json!([{"id":id,"title":tr("Versione esistente", "Existing version"),"summary":tr("Snapshot locale congelata sottoposta a verifica.", "Frozen local snapshot under test."),"digest":h}]);
    ui["selected"] = json!(id);
    put(&p.job(&r.id)?.join("progress.json"), ui)?;
    capture(p, r, &mut c, &contract)?;
    advance(p, &r.id, Phase::Critique)?;
    let checks: Vec<_> = c
        .checks
        .iter()
        .map(|(id, st, e)| core::Check {
            id: id.clone(),
            result: *st,
            proof: Some(e.clone()),
        })
        .collect();
    let n = checks.len();
    let blocked = checks
        .iter()
        .filter(|c| c.result == core::CheckState::Blocked)
        .map(|c| c.id.clone())
        .collect::<Vec<_>>();
    if r.mode == Mode::Critique {
        advance(p, &r.id, Phase::Report)?;
        return finish(
            p,
            r,
            Verdict::Info,
            tr(
                "Ispezione completata; il sito originale non è stato modificato.",
                "Inspection finished; the original site was not changed.",
            ),
            &json!({"checks":n,"blocking":blocked}),
        );
    }
    advance(p, &r.id, Phase::Decide)?;
    advance(p, &r.id, Phase::Report)?;
    let a = core::Assessment {
        candidate: core::CandidateIdentity {
            run_id: r.id.clone(),
            candidate_id: id.clone(),
            snapshot: c.snapshot.clone(),
        },
        required: checks.iter().map(|c| c.id.clone()).collect(),
        checks,
        regressions: vec![],
        gates: Default::default(),
    };
    let decision = p.store()?.finalize_assessment(&a)?;
    ui["evidence"] = json!([{"id":id,"label":tr("Verifica riproducibile", "Reproducible check"),"detail":format!("{n} {}", tr("controlli", "checks")),"status":decision.verdict}]);
    put(&p.job(&r.id)?.join("progress.json"), ui)?;
    finish(
        p,
        r,
        decision.verdict,
        tr(
            "Verifica tecnica del percorso specificato conclusa; non è un giudizio estetico.",
            "Technical check of the given path finished; it is not a judgement of taste.",
        ),
        &json!({"decision":decision}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn image_proof_binds_each_kind_to_the_allowed_file_and_the_viewport_difference() {
        let config = json!({"required_images":{"photo":["one.png","two.png"],"logo":["brand.png"]},
            "whole_images":["one.png","brand.png"]});
        let cap = json!({"imageChecks":[
            {"kind":"photo","file":"two.png","changedPixels":55,"whole":false},
            {"kind":"logo","file":"brand.png","changedPixels":32,"whole":true}],
            "evidence":{"viewport":"base.png","without_logo":"sans-brand.png","without_photo":"sans-photo.png"}});
        assert!(image_proof_passed(&json!({}), &json!({})));
        assert!(image_proof_passed(&config, &cap));
        assert!(!image_proof_passed(&config, &json!({})));
        for (pointer, value) in [
            ("/imageChecks/0/file", json!("unlisted.png")),
            ("/imageChecks/0/file", json!("one.png")),
            ("/imageChecks/1/whole", json!(false)),
            ("/imageChecks/1/changedPixels", json!(0)),
            ("/evidence/without_logo", json!("base.png")),
            ("/evidence/without_photo", Value::Null),
        ] {
            let mut other = cap.clone();
            *other.pointer_mut(pointer).unwrap() = value;
            assert!(!image_proof_passed(&config, &other), "{pointer}");
        }
    }
}
