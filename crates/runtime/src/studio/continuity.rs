//! Local, opt-in evidence for continuity between selected direction and site.
//! No verdict on aesthetics and no access to a model or a research worker.
use super::*;
use design_harness_core::RunState;
use design_harness_store::{Run, StudioCapture};

const VIEWPORT: &str = "1440x900";
const FEATURE: &str = "studio-continuity/1";

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Frame {
    Interior,
    Interaction,
}

impl Frame {
    fn name(self) -> &'static str {
        match self {
            Self::Interior => "interior",
            Self::Interaction => "interaction",
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Plan {
    frame: Frame,
    board_id: String,
    interaction_step: usize,
    return_step: usize,
}

#[derive(Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Receipt {
    binding_sha256: String,
    browser: String,
}

fn prefix_sha(plan: &[Value]) -> R<String> {
    Ok(digest(&serde_json::to_vec(plan)?))
}

fn is_trigger(v: &Value) -> bool {
    matches!(
        v["action"].as_str(),
        Some("click" | "select" | "check" | "back")
    ) || (v["action"] == "press"
        && matches!(v["value"].as_str(), Some("Enter" | "Space" | "Escape")))
}

fn validate_steps(steps: &[Value], after: usize, back: usize) -> R<()> {
    require(
        2 <= after && after < back && back - after >= 2 && back <= steps.len(),
        "INVALID_CONTINUITY_STEPS",
    )?;
    crate::flow_contract::validate_steps(&json!(steps))?;
    let interaction = &steps[after - 1];
    let returned = &steps[back - 1];
    let landing = &steps[..after - 1];
    let first_trigger = landing
        .iter()
        .position(is_trigger)
        .ok_or("CONTINUITY_TRIGGER_REQUIRED")?;
    require(
        matches!(
            interaction["action"].as_str(),
            Some("expectExactText" | "expectValue")
        ),
        "CONTINUITY_DATA_ASSERTION_REQUIRED",
    )?;
    require(
        steps[after..back - 1].iter().any(is_trigger),
        "CONTINUITY_RETURN_TRIGGER_REQUIRED",
    )?;
    require(
        returned["action"] == "expectFocus" && landing[..first_trigger].contains(returned),
        "CONTINUITY_RETURN_FOCUS_REQUIRED",
    )?;
    Ok(())
}

fn plan_from(value: &Value) -> R<Option<Plan>> {
    let Some(raw) = value.get("continuity") else {
        return Ok(None);
    };
    Ok(Some(
        serde_json::from_value(raw.clone()).map_err(|_| "INVALID_CONTINUITY_PLAN")?,
    ))
}

fn steps(value: &Value) -> R<&[Value]> {
    value["steps"]
        .as_array()
        .map(Vec::as_slice)
        .ok_or_else(|| "INVALID_CONTINUITY_STEPS".into())
}

pub(super) fn plan(
    doc: &mut Studio,
    frame: Frame,
    interaction_step: usize,
    return_step: usize,
) -> R<()> {
    require(
        matches!(doc.state, Stage::Selected) && doc.versions.is_empty(),
        "CONTINUITY_PLAN_REQUIRES_SELECTION",
    )?;
    let board_id = doc.chosen.clone().ok_or("CHOICE_REQUIRED")?;
    let board = doc.board(&board_id)?;
    for key in ["desktop", frame.name()] {
        let v = board
            .frames
            .get(key)
            .ok_or("CONTINUITY_FRAME_UNAVAILABLE")?;
        require(
            (v.width, v.height) == (1440, 900),
            "CONTINUITY_FRAME_DIMENSIONS",
        )?;
    }
    let value = &doc.options["test_plan"];
    validate_steps(steps(value)?, interaction_step, return_step)?;
    doc.options["test_plan"]["continuity"] = serde_json::to_value(Plan {
        frame,
        board_id,
        interaction_step,
        return_step,
    })?;
    Ok(())
}

pub(super) fn checkpoint_bound(value: &Value, board: &str, viewport: &str, step: usize) -> R<bool> {
    let Some(plan) = plan_from(value)? else {
        return Ok(false);
    };
    Ok(plan.board_id == board
        && viewport == VIEWPORT
        && [plan.interaction_step, plan.return_step].contains(&step))
}

pub(super) fn receipt(
    run: &Run,
    initial: &StudioCapture,
    steps: &[Value],
    reduced_motion: bool,
    png: &str,
    final_route: &str,
    browser: String,
) -> R<Receipt> {
    require(
        browser.len() <= 60 && browser.chars().all(|c| c.is_ascii_digit() || c == '.'),
        "INVALID_CONTINUITY_BROWSER",
    )?;
    let snapshot = text(&run.config["studio_snapshot"], "digest")?;
    require(
        design_harness_core::valid_digest(snapshot),
        "INVALID_STUDIO_SNAPSHOT",
    )?;
    let binding_sha256 = digest(&serde_json::to_vec(
        &json!({"schema":FEATURE,"run":run.id,"snapshot":snapshot,
        "plan_sha256":digest(&serde_json::to_vec(&run.config["test_plan"])?), "prefix_sha256":prefix_sha(steps)?,
        "viewport":initial.viewport,"dpr":1,"reduced_motion":reduced_motion,"browser":browser,
        "opening_sha256":initial.sha256,"starting_route_sha256":digest(initial.route.as_bytes()),
        "state":initial.state,"final_route_sha256":final_route,"capture_sha256":png}),
    )?);
    Ok(Receipt {
        binding_sha256,
        browser,
    })
}

fn checkpoint<'a>(
    version: &'a build::Version,
    run: &Run,
    initial: &StudioCapture,
    prefix: &[Value],
    reduced: bool,
) -> R<Option<&'a build::Checkpoint>> {
    let Some(c) = version.checkpoints.iter().find(|c| {
        c.step == prefix.len() && c.capture.viewport == VIEWPORT && c.reduced_motion == reduced
    }) else {
        return Ok(None);
    };
    let Some(saved) = &c.continuity else {
        return Ok(None);
    };
    let expected = receipt(
        run,
        initial,
        prefix,
        reduced,
        &c.capture.sha256,
        &c.final_route_sha256,
        saved.browser.clone(),
    )?;
    require(
        &expected == saved && c.capture.route == initial.route && c.capture.state == initial.state,
        "CONTINUITY_RECEIPT_MISMATCH",
    )?;
    Ok(Some(c))
}

fn inspect_png(s: &Store, sha: &str) -> R<()> {
    let png = s.read_blob(sha)?;
    require(
        Store::check_studio_png(&png)? == (1440, 900),
        "CONTINUITY_IMAGE_DIMENSIONS",
    )
}

pub(super) fn read(s: &Store, doc: &Studio, run_id: &str) -> R<Value> {
    let v = doc.version(run_id)?;
    let run = s.run(run_id)?;
    let Some(plan) =
        plan_from(&run.config["test_plan"])?.filter(|plan| plan.board_id == v.board_id)
    else {
        return Ok(
            json!({"schema":FEATURE,"status":"insufficient","missing":["plan_not_declared"]}),
        );
    };
    require(
        run.state == RunState::Completed && run.session_id == doc.session_id,
        "CHECKS_NOT_COMPLETE",
    )?;
    let snap = &run.config["studio_snapshot"];
    require(
        doc.chosen.as_deref() == Some(&v.board_id)
            && plan.board_id == v.board_id
            && snap["board_id"] == v.board_id
            && snap["entry"] == v.sha256,
        "CONTINUITY_DIRECTION_MISMATCH",
    )?;
    require(
        digest(&s.artifact(run_id, "source")?) == snap["digest"],
        "STUDIO_SNAPSHOT_MISMATCH",
    )?;
    let board = doc.board(&v.board_id)?;
    gallery::validate_study(s, doc.study(&board.study_id)?)?;
    let plan_steps = steps(&run.config["test_plan"])?;
    validate_steps(plan_steps, plan.interaction_step, plan.return_step)?;
    let mut pairs = Vec::new();
    let mut missing = Vec::new();
    let mut return_passed = false;
    let mut different_reference_pixels = None;
    let mut different_observed_pixels = None;
    if let Ok(initial) = v.capture(VIEWPORT, None) {
        let open = board
            .frames
            .get("desktop")
            .ok_or("CONTINUITY_FRAME_UNAVAILABLE")?;
        let interact = board
            .frames
            .get(plan.frame.name())
            .ok_or("CONTINUITY_FRAME_UNAVAILABLE")?;
        require(
            snap["views"]["desktop"]["sha256"] == open.sha256
                && snap["views"][plan.frame.name()]["sha256"] == interact.sha256,
            "CONTINUITY_DIRECTION_MISMATCH",
        )?;
        let pixels = |sha: &str| -> R<String> {
            Ok(Store::studio_capture_pixel_digest(
                &s.read_blob(sha)?,
                (1440, 900),
            )?)
        };
        let opening_reference_pixels = pixels(&open.sha256)?;
        let opening_observed_pixels = pixels(&initial.sha256)?;
        pairs.push(json!({"state":"opening","frame":"desktop","reference_sha256":open.sha256,"observed_sha256":initial.sha256}));
        match checkpoint(
            v,
            &run,
            initial,
            &plan_steps[..plan.interaction_step],
            false,
        )? {
            Some(c) => {
                let reference_distinct = opening_reference_pixels != pixels(&interact.sha256)?;
                let observed_distinct = opening_observed_pixels != pixels(&c.capture.sha256)?;
                different_reference_pixels = Some(reference_distinct);
                different_observed_pixels = Some(observed_distinct);
                if !reference_distinct {
                    missing.push("reference_states_have_identical_pixels");
                }
                if !observed_distinct {
                    missing.push("observed_states_have_identical_pixels");
                }
                pairs.push(json!({"state":"after_action","frame":plan.frame,"reference_sha256":interact.sha256,"observed_sha256":c.capture.sha256,"step":c.step,"receipt":c.continuity}));
            }
            None => missing.push("interaction_checkpoint"),
        }
        let prefix = &plan_steps[..plan.return_step];
        let normal = checkpoint(v, &run, initial, prefix, false)?;
        let reduced = checkpoint(v, &run, initial, prefix, true)?;
        match (normal, reduced) {
            (Some(a), Some(b)) => {
                let expected = digest(initial.route.as_bytes());
                inspect_png(s, &a.capture.sha256)?;
                inspect_png(s, &b.capture.sha256)?;
                return_passed = a.final_route_sha256 == expected
                    && b.final_route_sha256 == expected
                    && a.continuity.as_ref().map(|r| &r.browser)
                        == b.continuity.as_ref().map(|r| &r.browser);
                if !return_passed {
                    missing.push("comparable_return");
                }
            }
            _ => missing.push("return_checkpoint_normal_and_reduced"),
        }
    } else {
        missing.push("opening_capture");
    }
    let status = if missing.is_empty() {
        "ready_for_review"
    } else {
        "insufficient"
    };
    let scopes: &[&str] = if pairs.len() == 2
        && return_passed
        && different_reference_pixels == Some(true)
        && different_observed_pixels == Some(true)
    {
        &["point", "composition"]
    } else if !pairs.is_empty() {
        &["point"]
    } else {
        &[]
    };
    Ok(
        json!({"schema":FEATURE,"status":status,"run_id":run_id,"snapshot_sha256":snap["digest"],
        "plan_sha256":digest(&serde_json::to_vec(&run.config["test_plan"])?) ,"viewport":VIEWPORT,"dpr":1,
        "pairs":pairs,"return_verified_normal_and_reduced":return_passed,"eligible_diagnosis_scopes":scopes,
        "distinct_state_pixels":{"reference":different_reference_pixels,"observed":different_observed_pixels},
        "missing":missing}),
    )
}

// Local digest-only selector. The caller pins a reached pair it has already seen
// in the continuity report. A pin is not a permission or proof of a capture.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ReachedRequest {
    viewport: String,
    step: usize,
    snapshot_sha256: String,
    plan_sha256: String,
    binding_sha256: String,
}

// Omitted means legacy read; an explicitly null/malformed selector must never
// widen a narrow request to the full report (which also includes the opening).
pub(super) fn explicit_request<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<ReachedRequest>, D::Error> {
    ReachedRequest::deserialize(d).map(Some)
}

pub(super) fn requested_pair(s: &Store, doc: &Studio, run_id: &str, q: &ReachedRequest) -> Value {
    const SCHEMA: &str = "studio-continuity/local-pair/1";
    let unavailable = || json!({"schema":SCHEMA,"status":"insufficient"});
    if doc.project_id != s.project_id()
        || doc.active_version.as_deref() != Some(run_id)
        || q.viewport != VIEWPORT
        || q.step == 0
        || ![&q.snapshot_sha256, &q.plan_sha256, &q.binding_sha256]
            .iter()
            .all(|sha| design_harness_core::valid_digest(sha))
        || serde_json::to_vec(&doc.options["test_plan"])
            .ok()
            .map(|plan| digest(&plan))
            .as_ref()
            != Some(&q.plan_sha256)
    {
        return unavailable();
    }
    // Read through the current Store, not a caller-supplied receipt. This
    // rechecks session, active direction, immutable source/board digests,
    // current local asset rights, step/route binding, and distinct state pixels.
    let Ok(report) = read(s, doc, run_id) else {
        return unavailable();
    };
    if report["status"] != "ready_for_review"
        || report["snapshot_sha256"].as_str() != Some(q.snapshot_sha256.as_str())
        || report["plan_sha256"].as_str() != Some(q.plan_sha256.as_str())
    {
        return unavailable();
    }
    let Some(pairs) = report["pairs"].as_array() else {
        return unavailable();
    };
    let mut matched = pairs.iter().filter(|p| {
        p["state"] == "after_action"
            && p["step"].as_u64() == u64::try_from(q.step).ok()
            && p["receipt"]["binding_sha256"].as_str() == Some(q.binding_sha256.as_str())
    });
    let (Some(pair), None) = (matched.next(), matched.next()) else {
        return unavailable();
    };
    // These are a strict subset of the existing local read. No pixels, HTML,
    // prompts, storage writes, external audience, or automatic review/repair.
    json!({"schema":SCHEMA,"status":"selected","run_id":run_id,"viewport":VIEWPORT,
        "step":q.step,"snapshot_sha256":q.snapshot_sha256,"plan_sha256":q.plan_sha256,
        "binding_sha256":q.binding_sha256,"reference_sha256":pair["reference_sha256"],
        "observed_sha256":pair["observed_sha256"]})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t4() -> Vec<Value> {
        serde_json::from_value(json!([
            {"action":"press","value":"Tab"},
            {"action":"expectFocus","role":"link","name":"Apri la serie Inverno"},
            {"action":"press","value":"Enter"},
            {"action":"expectURL","value":"/#inverno"},
            {"action":"expectExactText","role":"heading","name":"Inverno","value":"Inverno"},
            {"action":"press","value":"Enter"},
            {"action":"expectURL","value":"/"},
            {"action":"expectFocus","role":"link","name":"Apri la serie Inverno"}
        ]))
        .unwrap()
    }

    #[test]
    fn t4_binding_requires_data_and_restored_focus() {
        let t4 = t4();
        assert!(validate_steps(&t4, 5, 8).is_ok());
        assert!(validate_steps(&t4, usize::MAX, 8).is_err());
        assert!(
            validate_steps(&t4, 4, 8).is_err(),
            "route is not proof of data"
        );
        assert!(
            validate_steps(&t4, 5, 7).is_err(),
            "route is not proof of focus"
        );
        let mut bad = t4.clone();
        bad[7]["name"] = json!("Torna alle serie");
        assert!(validate_steps(&bad, 5, 8).is_err());
        let value = json!({"steps":t4, "continuity":{"frame":"interior","board_id":"board","interaction_step":5,"return_step":8}});
        assert!(checkpoint_bound(&value, "board", VIEWPORT, 5).unwrap());
        assert!(checkpoint_bound(&value, "board", VIEWPORT, 8).unwrap());
        assert!(!checkpoint_bound(&value, "board", "390x844", 5).unwrap());
        assert!(!checkpoint_bound(&value, "other", VIEWPORT, 5).unwrap());
    }

    #[test]
    fn t4_receipt_ties_both_motion_modes_and_does_not_export_data() {
        let vault = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let mut s = Store::open(vault.path(), root.path()).unwrap();
        let sid = s.add_session("Portfolio").unwrap();
        let board = s
            .studio_png(include_bytes!(
                "../../../../knowledge/fixtures/task-progress/good-1440.png"
            ))
            .unwrap();
        let rendered = s
            .studio_png(include_bytes!(
                "../../../../knowledge/fixtures/task-progress/bad-1440.png"
            ))
            .unwrap();
        let frames: BTreeMap<_, _> = ["desktop", "mobile", "interior", "interaction"]
            .map(|key| {
                (
                    key,
                    if key == "interior" {
                        rendered.clone()
                    } else {
                        board.clone()
                    },
                )
            })
            .into();
        let document = json!({"project_id":s.project_id(),"session_id":sid,"revision":1,"state":"selected","mode":"create",
            "brief":"FICTITIOUS_PRIVATE_BRIEF","round":1,"boards":[{"id":"board","study_id":"study","title":"Portfolio","concept":"C","preserve":"P","behavior":"B","frames":frames,"observations":[],"favorite":false,"notes":[]}],
            "studies":[{"id":"study","question":"Q","query":{},"sources":[]}],"chosen":"board","active_version":null,"options":{"test_plan":{"steps":t4()}}});
        s.save_studio_frame(&sid, 0, &document, None).unwrap();
        let mut doc: Studio = serde_json::from_value(document).unwrap();
        plan(&mut doc, Frame::Interior, 5, 8).unwrap();
        let project = Project {
            root: root.path().to_owned(),
            key: s.project_id().into(),
        };
        let folio = include_str!("../../../../tests/acceptance/facts/folio.html")
            .replace("<link rel=\"stylesheet\" href=\"style.css\">", "");
        let run_id = build::stage(&project, &mut s, doc, "board".into(), folio, None).unwrap();
        s.set_state(
            &run_id,
            RunState::Completed,
            Some(design_harness_core::Verdict::Open),
            "Synthetic evidence, not a browser run",
        )
        .unwrap();
        let run = s.run(&run_id).unwrap();
        let opening = StudioCapture {
            sha256: rendered.sha256,
            route: "/".into(),
            state: "ready".into(),
            viewport: VIEWPORT.into(),
        };
        let mut raw = s.studio(&sid).unwrap().unwrap();
        raw["versions"][0]["captures"] = json!([opening]);
        let read_doc = |value: &Value| {
            let doc: Studio = serde_json::from_value(value.clone()).unwrap();
            read(&s, &doc, &run_id)
        };
        assert_eq!(read_doc(&raw).unwrap()["status"], "insufficient");
        assert_eq!(
            read_doc(&raw).unwrap()["eligible_diagnosis_scopes"],
            json!(["point"])
        );
        let task = t4();
        let mark = |n: usize, reduced: bool, route: &str, png: &str| {
            let sha = digest(route.as_bytes());
            let proof = receipt(
                &run,
                &opening,
                &task[..n],
                reduced,
                png,
                &sha,
                "159.0.0.0".into(),
            )
            .unwrap();
            json!({"step":n,"reduced_motion":reduced,"final_route_sha256":sha,"continuity":proof,
                "sha256":png,"route":opening.route,"state":opening.state,"viewport":VIEWPORT})
        };
        let mut good = json!([
            mark(5, false, "/#inverno", &opening.sha256),
            mark(8, false, "/", &opening.sha256),
            mark(8, true, "/", &opening.sha256)
        ]);
        raw["versions"][0]["checkpoints"] = good.clone();
        let identical = read_doc(&raw).unwrap();
        assert_eq!(identical["status"], "insufficient");
        assert_eq!(
            identical["distinct_state_pixels"],
            json!({"reference":true,"observed":false})
        );
        assert_eq!(
            identical["missing"],
            json!(["observed_states_have_identical_pixels"])
        );
        assert_eq!(identical["return_verified_normal_and_reduced"], true);
        assert_eq!(identical["eligible_diagnosis_scopes"], json!(["point"]));
        assert_eq!(identical["pairs"].as_array().unwrap().len(), 2);
        good[0] = mark(5, false, "/#inverno", &board.sha256);
        raw["versions"][0]["checkpoints"] = good.clone();
        let outcome = read_doc(&raw).unwrap();
        assert_eq!(outcome["status"], "ready_for_review");
        assert_eq!(
            outcome["eligible_diagnosis_scopes"],
            json!(["point", "composition"])
        );
        assert_eq!(outcome["pairs"].as_array().unwrap().len(), 2);
        // The narrow request pins a prior receipt but always reads the Store
        // again. No malformed or stale request returns the wider opening pair.
        let q = json!({"step":5,"viewport":VIEWPORT,"snapshot_sha256":outcome["snapshot_sha256"],
            "plan_sha256":outcome["plan_sha256"],"binding_sha256":good[0]["continuity"]["binding_sha256"]});
        let narrow = |doc: &Value, request: &Value| {
            let doc: Studio = serde_json::from_value(doc.clone()).unwrap();
            let request: ReachedRequest = serde_json::from_value(request.clone()).unwrap();
            requested_pair(&s, &doc, &run_id, &request)
        };
        let open = json!({"schema":"studio-continuity/local-pair/1","status":"insufficient"});
        let chosen = narrow(&raw, &q);
        assert_eq!(
            chosen,
            json!({"schema":"studio-continuity/local-pair/1","status":"selected",
            "step":5,"viewport":VIEWPORT,"run_id":run_id,"snapshot_sha256":q["snapshot_sha256"],
            "plan_sha256":q["plan_sha256"],"binding_sha256":q["binding_sha256"],
            "reference_sha256":outcome["pairs"][1]["reference_sha256"],"observed_sha256":board.sha256})
        );
        for (field, wrong) in [
            ("step", json!(8)),
            ("viewport", json!("390x844")),
            (
                "binding_sha256",
                good[1]["continuity"]["binding_sha256"].clone(),
            ),
            ("snapshot_sha256", json!(digest(b"other snapshot"))),
            ("plan_sha256", json!(digest(b"other plan"))),
        ] {
            let mut bad = q.clone();
            bad[field] = wrong;
            assert_eq!(narrow(&raw, &bad), open, "{field}");
        }
        let mut stale = raw.clone();
        stale["versions"][0]["checkpoints"] = json!([]);
        assert_eq!(narrow(&stale, &q), open);
        stale = raw.clone();
        stale["versions"][0]["checkpoints"][0]["continuity"] = good[1]["continuity"].clone();
        assert_eq!(narrow(&stale, &q), open);
        for key in ["project_id", "session_id", "active_version"] {
            let mut foreign = raw.clone();
            foreign[key] = json!("foreign");
            assert_eq!(narrow(&foreign, &q), open, "{key}");
        }
        let mut ineligible = raw.clone();
        ineligible["studies"][0]["sources"] = json!([{"id":"withdrawn","role":"inspiration",
            "image_id":"withdrawn.png","sha256":board.sha256,"criterion":"Local proof","limits":"Study",
            "matched":[]}]);
        assert_eq!(
            read_doc(&ineligible).unwrap_err().to_string(),
            "REFERENCE_NO_LONGER_ELIGIBLE"
        );
        assert_eq!(narrow(&ineligible, &q), open);
        let mut args = json!({"action":"continuity_evidence","run_id":run_id});
        assert!(matches!(
            serde_json::from_value::<Command>(args.clone()).unwrap(),
            Command::ContinuityEvidence {
                after_action: None,
                ..
            }
        ));
        args["after_action"] = q.clone();
        assert!(matches!(
            serde_json::from_value::<Command>(args.clone()).unwrap(),
            Command::ContinuityEvidence {
                after_action: Some(_),
                ..
            }
        ));
        args["after_action"]["provider"] = json!("neither_scope_nor_destination");
        assert!(serde_json::from_value::<Command>(args.clone()).is_err());
        for malformed in [Value::Null, json!({}), json!({"step":5})] {
            args["after_action"] = malformed;
            assert!(serde_json::from_value::<Command>(args.clone()).is_err());
        }
        for private in [
            "FICTITIOUS_PRIVATE_BRIEF",
            "Apri la serie",
            "\"route\":",
            "\"png\":",
        ] {
            assert!(!outcome.to_string().contains(private));
        }
        raw["versions"][0]["checkpoints"][2]["continuity"] = good[1]["continuity"].clone();
        assert_eq!(
            read_doc(&raw).unwrap_err().to_string(),
            "CONTINUITY_RECEIPT_MISMATCH"
        );
        raw["versions"][0]["checkpoints"] = good.clone();
        raw["versions"][0]["checkpoints"][0]["state"] = json!("elsewhere");
        assert_eq!(
            read_doc(&raw).unwrap_err().to_string(),
            "CONTINUITY_RECEIPT_MISMATCH"
        );
        raw["versions"][0]["checkpoints"] = good;
        raw["versions"][0]["checkpoints"][2] = mark(8, true, "/#inverno", &opening.sha256);
        assert_eq!(read_doc(&raw).unwrap()["status"], "insufficient");
        assert_eq!(
            read_doc(&raw).unwrap()["return_verified_normal_and_reduced"],
            false
        );
    }
}
