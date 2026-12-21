use super::*;

fn evidence() -> (Value, Value, Value) {
    let good = json!({"ready":true,"errors":{"pageErrors":0,"httpErrors":0},
        "network":{"blocked":0},"metrics":{"brokenImages":0,"horizontalOverflow":0}});
    let mut flow = good.clone();
    flow["flowPassed"] = json!(true);
    let mut audit = good.clone();
    audit["audit"] = json!({"incomplete":[],"violations":[],"passes":3});
    (good, flow, audit)
}

#[test]
fn actual_axe_blocker_not_transport_failure_yields_fail() {
    let (cap, mut flow, mut axe) = evidence();
    let reached = axe["audit"].clone();
    assert!(matches!(
        assess(&cap, &flow, &axe, &reached, &json!({})).0,
        Decision::Pass
    ));
    axe["audit"]["violations"] = json!([{"rule":"link-name","impact":"serious","count":1}]);
    assert!(matches!(
        assess(&cap, &flow, &axe, &reached, &json!({})).0,
        Decision::Fail
    ));
    flow["flowPassed"] = json!(false);
    assert!(matches!(
        assess(&cap, &flow, &axe, &reached, &json!({})).0,
        Decision::Open
    ));
    flow["flowPassed"] = json!(true);
    axe["audit"]["incomplete"] = json!([{"rule":"color-contrast"}]);
    assert!(matches!(
        assess(&cap, &flow, &axe, &reached, &json!({})).0,
        Decision::Open
    ));
    axe["audit"]["incomplete"] = json!([]);
    axe["audit"]["violations"][0]["count"] = json!(0);
    assert!(matches!(
        assess(&cap, &flow, &axe, &reached, &json!({})).0,
        Decision::Open
    ));
}

#[test]
fn any_missing_comparable_result_prevents_choice() {
    let check = |decision| Check {
        viewport: CHECKS[0],
        browser: "test".into(),
        opening_route: "synthetic-open".into(),
        end_route: "synthetic-end".into(),
        decision,
        evidence: vec![],
        hard_failure: None,
        audit_findings: vec![],
        checked_steps: 0,
    };
    assert!(matches!(vote(&[check(Decision::Pass)]), Decision::Open));
    assert!(matches!(
        vote(&[check(Decision::Fail), check(Decision::Open)]),
        Decision::Open
    ));
    assert!(matches!(
        vote(&[check(Decision::Pass), check(Decision::Pass)]),
        Decision::Pass
    ));
    assert!(matches!(
        vote(&[check(Decision::Pass), check(Decision::Fail)]),
        Decision::Fail
    ));
}

#[test]
fn html_identity_does_not_replace_stylesheet_identity() {
    let mut draft = Draft {
        board_id: "board-a".into(),
        html: "<html>Test</html>".into(),
        styles: Some("body{color:black}".into()),
    };
    let old = draft.pin();
    draft.styles = Some("body{color:gray}".into());
    assert_eq!(draft.pin().html_sha256, old.html_sha256);
    assert_ne!(draft.pin(), old);
    assert!(normalize(vec![draft.pin(), old]).is_err());
}

#[test]
fn comparison_and_final_replay_share_one_finite_reservation() {
    assert_eq!(total_reservation(2460, 240, 2700).unwrap(), 2700);
    assert_eq!(
        total_reservation(2461, 240, 2700).unwrap_err().to_string(),
        "DELEGATION_TIME_LIMIT"
    );
    assert!(total_reservation(u64::MAX, 240, 2700).is_err());
}

#[test]
fn no_unmeasured_requirements_or_malformed_context_can_disappear() {
    let mut opts = json!({"test_plan":{"steps":[
        {"action":"click","role":"link","name":"Scheda"},
        {"action":"expectURL","value":"/#scheda"}
    ]},"offline":true});
    assert_eq!(
        supported_contract(&opts).unwrap_err().to_string(),
        "DELEGATION_REACHED_STATE_REQUIRED"
    );
    opts["test_plan"]["steps"]
        .as_array_mut()
        .unwrap()
        .push(json!({"action":"expectVisible","role":"heading","name":"Scheda tecnica"}));
    assert!(supported_contract(&opts).is_ok());
    opts["no_network"] = json!(true);
    assert_eq!(
        supported_contract(&opts).unwrap_err().to_string(),
        "NETWORK_ISOLATION_UNVERIFIED"
    );
    opts["no_network"] = json!(false);
    opts["require_professional_reference"] = json!(true);
    assert_eq!(
        supported_contract(&opts).unwrap_err().to_string(),
        "DELEGATION_UNSUPPORTED_SCOPE_OR_LIMITS"
    );
    opts.as_object_mut()
        .unwrap()
        .remove("require_professional_reference");
    opts["test_plan"]["route"] = json!(7);
    assert_eq!(
        supported_contract(&opts).unwrap_err().to_string(),
        "DELEGATION_UNSUPPORTED_PLAN"
    );
}

fn consumed_fixture() -> R<(tempfile::TempDir, Store, String)> {
    let root = tempfile::tempdir()?;
    let project = root.path().join("project");
    std::fs::create_dir(&project)?;
    let mut store = Store::open(&root.path().join("vaults"), &project)?;
    let sid = store.add_session("synthetic round")?;
    // Serialized legacy attempt; it has no terminal reason. A crashed worker may have left this.
    let doc = json!({"project_id":store.project_id(),"session_id":sid,"revision":1,"state":"gallery",
        "mode":"create","brief":"Synthetic", "round":1,"studies":[],"boards":[],"chosen":null,
        "active_version":null,"options":{},"delegation_reserved_seconds":360,
        "delegation":{"round":1,"armed_revision":0,"binding":"private-binding","drafts":[]},
        "delegation_attempt":{"round":1,"armed_revision":0,"in_flight_revision":1,"deadline":800}});
    store.save_studio(&sid, 0, &doc)?;
    Ok((root, store, sid))
}

#[test]
fn consumed_legacy_attempt_has_no_invented_reason_and_negative_survives_reopen() -> R<()> {
    let (root, mut s, sid) = consumed_fixture()?;
    let pending = workspace(&s, &sid)?;
    assert_eq!(pending["delegation_attempted"], true);
    assert_eq!(pending["delegation_armed"], false);
    assert_eq!(pending.get("delegation_reason"), Some(&Value::Null));
    for field in [
        "delegation",
        "delegation_attempt",
        "delegation_reserved_seconds",
    ] {
        assert!(pending.get(field).is_none());
    }
    let outcome = finish_ask_in(&mut s, &sid, 1, AttemptEnd::DelegationNoUniquePass)?;
    assert_eq!(outcome["reason"], "DELEGATION_NO_UNIQUE_PASS");
    drop(s);
    let mut reopened = Store::open(&root.path().join("vaults"), &root.path().join("project"))?;
    let original = workspace(&reopened, &sid)?;
    assert_eq!(original["delegation_reason"], outcome["reason"]);
    assert_eq!(original["revision"], 2);
    assert_eq!(original["delegation_attempted"], true);
    assert_eq!(original["chosen"], Value::Null);
    let late = finish_ask_in(
        &mut reopened,
        &sid,
        1,
        AttemptEnd::DelegationEvidenceIncomplete,
    )?;
    assert_eq!(late["reason"], "DELEGATION_CONTEXT_CHANGED");
    assert_eq!(workspace(&reopened, &sid)?, original);
    assert!(reopened.runs(&sid)?.is_empty());
    assert_eq!(
        reopened.studio(&sid)?.unwrap()["delegation_reserved_seconds"],
        360
    );
    Ok(())
}

#[test]
fn completed_revocation_wins_against_late_worker_and_reopens_once() -> R<()> {
    let (root, mut s, sid) = consumed_fixture()?;
    let doc = stored(&s, &sid)?.unwrap();
    let revoked = revoke(&mut s, doc, 1)?;
    assert_eq!(revoked["delegation_reason"], "DELEGATION_REVOKED");
    let late = finish_ask_in(&mut s, &sid, 1, AttemptEnd::DelegationNoUniquePass)?;
    assert_eq!(late["reason"], "DELEGATION_CONTEXT_CHANGED");
    drop(s);
    let reopened = Store::open(&root.path().join("vaults"), &root.path().join("project"))?;
    let result = workspace(&reopened, &sid)?;
    assert_eq!(result, revoked);
    assert_eq!(result["revision"], 2);
    assert_eq!(result["delegation_attempted"], true);
    assert_eq!(result["delegation_armed"], false);
    assert!(reopened.runs(&sid)?.is_empty());
    Ok(())
}

#[test]
fn reached_audit_is_required_and_only_a_complete_reached_finding_can_block() {
    let (cap, flow, opening) = evidence();
    let mut reached = opening["audit"].clone();
    assert!(matches!(
        assess(&cap, &flow, &opening, &Value::Null, &json!({})).0,
        Decision::Open
    ));
    reached["violations"] = json!([{"rule":"button-name", "impact":"critical", "count":1}]);
    assert!(matches!(
        assess(&cap, &flow, &opening, &reached, &json!({})).0,
        Decision::Fail
    ));
    reached["incomplete"] = json!([{"rule":"color-contrast","count":1}]);
    assert!(matches!(
        assess(&cap, &flow, &opening, &reached, &json!({})).0,
        Decision::Open
    ));
}

#[test]
fn reached_audit_must_bind_completed_dom_assertion_and_verified_route_and_blob() -> R<()> {
    let root = tempfile::tempdir()?;
    let route = digest(b"/#scheda");
    let report = json!({"violations":[],"incomplete":[],"passes":9});
    let observed = json!({"finalRouteSha256":route,"stepIndex":1,"report":report});
    let bytes = serde_json::to_vec(&observed)?;
    let file = format!("{}.json", digest(&bytes));
    std::fs::write(root.path().join(&file), &bytes)?;
    let flow = json!({"flowPassed":true,"subject":{"finalRouteSha256":route},"checks":[
        {"index":0,"action":"click","ok":true},
        {"index":1,"action":"expectVisible","ok":true}],
        "reachedAudit":observed,"evidence":{"audit_reached":file}});
    let plan = json!([{"action":"click"},{"action":"expectVisible"}]);
    assert_eq!(reached_audit_report(root.path(), &flow, &plan)?, report);
    for (field, value) in [
        ("finalRouteSha256", json!(digest(b"/"))),
        ("stepIndex", json!(0)),
        ("report", Value::Null),
    ] {
        let mut bad = flow.clone();
        bad["reachedAudit"][field] = value;
        assert!(reached_audit_report(root.path(), &bad, &plan).is_err());
    }
    for (field, value) in [
        ("flowPassed", json!(false)),
        ("reachedAudit", Value::Null),
        ("checks", json!([])),
    ] {
        let mut bad = flow.clone();
        bad[field] = value;
        assert!(reached_audit_report(root.path(), &bad, &plan).is_err());
    }
    std::fs::write(root.path().join(file), b"{}")?;
    assert!(reached_audit_report(root.path(), &flow, &plan).is_err());
    Ok(())
}
