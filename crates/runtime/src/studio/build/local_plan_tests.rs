use super::*;

fn selected() -> Value {
    json!({
        "project_id":"fixture-p","session_id":"fixture-s","revision":4,"state":"selected",
        "mode":"create","brief":"Scegliere un formato","round":2,"chosen":"one","active_version":null,
        "selected_by":"user","explorations":[],"options":{},"versions":[],
        "studies":[],"boards":[{"id":"one","study_id":"example","title":"Una direzione",
          "concept":"Formato","preserve":"Chiarezza","behavior":"Consente la scelta",
          "observations":[],"frames":{},"favorite":false,"notes":[]}]
    })
}
fn steps() -> Value {
    json!([
        {"action":"click","role":"button","name":"Conferma"},
        {"action":"expectExactText","role":"status","name":"Esito","value":"Confermato"}
    ])
}

#[test]
fn local_plan_requires_explicit_same_selected_round_and_new_options() -> R<()> {
    let original = selected();
    let mut existing = original.clone();
    for value in [
        Value::Null,
        json!({"invalid":"legacy"}),
        json!({"steps":[]}),
        json!({"steps":steps()}),
    ] {
        existing["options"]["test_plan"] = value;
        assert!(!local_plan_start(&existing));
        let doc = serde_json::from_value(existing.clone())?;
        assert!(check_local_plan(&doc, 4, 2, "one", &steps(), true).is_err());
        assert_eq!(doc.options, existing["options"]);
    }
    let doc: Studio = serde_json::from_value(original.clone())?;
    assert!(local_plan_start(&original));
    assert!(check_local_plan(&doc, 4, 2, "one", &steps(), true).is_ok());
    assert!(doc.options.get("test_plan").is_none());
    for (revision, round, board, confirm) in [
        (3, 2, "one", true),
        (4, 1, "one", true),
        (4, 2, "elsewhere", true),
        (4, 2, "one", false),
    ] {
        assert!(check_local_plan(&doc, revision, round, board, &steps(), confirm).is_err());
    }
    for key in ["selected_by", "chosen", "state"] {
        let mut bad = original.clone();
        bad[key] = json!("unsupported");
        assert!(!local_plan_start(&bad));
    }
    for r in [
        json!({"status":"running"}),
        json!({"status":"unknown"}),
        json!({"status":"cancelled","reserved_seconds":1}),
        json!({"status":"open","reason":"EXPLORATION_WORKER_UNCONFIRMED"}),
    ] {
        let mut pending = original.clone();
        pending["explorations"] = json!([r]);
        assert!(!local_plan_start(&pending));
    }
    Ok(())
}

#[test]
fn guided_plan_is_a_safe_subset_of_supported_worker_steps_and_keeps_cli_plan_semantics() {
    assert!(validate_local_plan(&steps()).is_ok());
    for bad in [
        json!([{ "action":"click","role":"button","name":"" },steps()[1].clone()]),
        json!([{ "action":"click","role":"button","name":"Conferma","selector":"#outside" },steps()[1].clone()]),
        json!([steps()[0].clone(), {"action":"expectURL","value":"/esito"}]),
        json!([steps()[1].clone(), steps()[0].clone()]),
        json!([steps()[0].clone(), {"action":"expectExactText","role":"status","name":"Esito"}]),
        json!([steps()[0].clone(), {"action":"expectVisible","role":"status","name":"x".repeat(201)}]),
    ] {
        assert!(validate_local_plan(&bad).is_err());
    }
    assert!(
        validate_plan(&json!([steps()[0].clone(), {"action":"expectURL","value":"/esito"}]))
            .is_ok()
    );
}

#[test]
fn new_local_plan_commits_one_private_revision_and_never_queues_a_run() -> R<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().join("project");
    let vaults = tmp.path().join("vaults");
    std::fs::create_dir(&root)?;
    let mut store = Store::open(&vaults, &root)?;
    let project = Project {
        root: root.canonicalize()?,
        key: store.project_id().into(),
    };
    let session = store.add_session("Piano locale fittizio")?;
    let mut initial = selected();
    initial["project_id"] = json!(project.key);
    initial["session_id"] = json!(session);
    initial["revision"] = json!(1);
    initial["studies"] =
        json!([{"id":"example","question":"Rendere chiaro il formato","query":{},"sources":[]}]);
    store.save_studio(&session, 0, &initial)?;
    let command = |revision, steps| Command::PlanLocal {
        revision,
        round: 2,
        board_id: "one".into(),
        steps,
        confirm: true,
    };
    let start = stored(&store, &session)?.unwrap();
    let saved = handle(&project, store, start, command(1, steps()))?;
    assert_eq!(saved["revision"], 2);
    assert_eq!(saved["step_count"], 2);
    assert_eq!(saved["local_plan_start"], false);
    assert!(saved.get("options").is_none());

    let store = Store::open(&vaults, &root)?;
    assert!(store.runs(&session)?.is_empty());
    let current = stored(&store, &session)?.unwrap();
    let mut edited = steps();
    edited[1]["value"] = json!("Un altro risultato");
    let rejected = handle(&project, store, current, command(2, edited));
    assert_eq!(
        rejected.unwrap_err().to_string(),
        "LOCAL_PLAN_NOT_AVAILABLE"
    );
    let store = Store::open(&vaults, &root)?;
    assert_eq!(
        store.studio(&session)?.unwrap()["options"]["test_plan"]["steps"],
        steps()
    );
    assert!(store.runs(&session)?.is_empty());
    assert_eq!(std::fs::read_dir(root)?.count(), 0);
    Ok(())
}
