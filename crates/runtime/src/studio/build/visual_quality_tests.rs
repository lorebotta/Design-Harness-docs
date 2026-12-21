use super::*;

fn payload(prompt: &str) -> Value {
    serde_json::from_str(prompt.lines().last().unwrap()).unwrap()
}

#[test]
fn criterion_order_exceptions_pending_checks_and_legacy_versions_are_explicit() {
    let ids = vec![
        "taste-composition".into(),
        "apple-emilkowalski-motion".into(),
    ];
    let site = site_methods(&ids).unwrap();
    let catalog = methods::resolve(&ids).unwrap();
    for (item, method) in site.as_array().unwrap().iter().zip(catalog) {
        assert_eq!(
            item,
            &json!({"id":method.id, "criterion":method.criterion,
            "exceptions":method.exceptions,"check":method.check})
        );
    }
    assert_eq!(site_methods(&[]).unwrap(), json!([]));
    assert!(site_methods(&["unknown".into()]).is_err());
    assert!(site_methods(&["uiux-task".into(), "uiux-task".into()]).is_err());
    assert_eq!(reviewed_methods(&json!({}), &ids).unwrap(), json!([]));
    assert_eq!(
        reviewed_methods(&json!({"methods": site}), &ids).unwrap(),
        site
    );
    assert!(reviewed_methods(&json!({"methods":[{"id":"invented"}]}), &ids).is_err());
}

#[test]
fn selected_criteria_reach_developer_snapshot_inspector_and_reviser_without_other_studies() {
    // Real local Store, assignments and version staging. Pre-existing, local
    // image fixtures stand in for board/capture; no model or taste measurement.
    let vault = tempfile::tempdir().unwrap();
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(vault.path(), root.path()).unwrap();
    let p = Project {
        root: root.path().to_owned(),
        key: store.project_id().into(),
    };
    let sid = store.add_session("Prova").unwrap();
    let board_img = store
        .studio_png(include_bytes!(
            "../../../../../knowledge/fixtures/task-progress/good-390.png"
        ))
        .unwrap();
    let capture = store
        .studio_png(include_bytes!(
            "../../../../../knowledge/fixtures/task-progress/bad-390.png"
        ))
        .unwrap();
    assert_eq!(
        (board_img.width, board_img.height),
        (capture.width, capture.height)
    );
    assert_ne!(board_img.sha256, capture.sha256);
    let layout = json!({"layers":[]});
    let layout_hash = digest(serde_json::to_string(&layout).unwrap().as_bytes());
    let keys = ["desktop", "mobile", "interior", "interaction"];
    let frames: BTreeMap<_, _> = keys.map(|k| (k, board_img.clone())).into();
    let layouts: BTreeMap<_, _> = keys.map(|k| (k, layout_hash.clone())).into();
    let steps = json!([{"action":"click","role":"button","name":"A"},{"action":"expectVisible","role":"button","name":"B"}]);
    let doc = json!({"project_id":p.key,"session_id":sid,"revision":1,"state":"selected","mode":"create","brief":"Mostra la prossima fermata","round":1,
        "boards":[{"id":"board","study_id":"chosen-study","title":"Titolo","concept":"Fermata","preserve":"Destinazione",
            "behavior":"Dettaglio","frames":frames,"layouts":layouts,"observations":[],"favorite":false,"notes":[]}],
        "studies":[{"id":"other","question":"NON_CONDIVIDERE","query":{},"sources":[],"methods":["uiux-task"]},
            {"id":"chosen-study","question":"Quando?","query":{},"sources":[],"methods":["taste-composition"],"font_names":[]}],
        "options":{"test_plan":{"steps":steps}},"chosen":"board","active_version":null});
    store
        .save_studio_frame(&sid, 0, &doc, Some(&layout))
        .unwrap();
    let doc: Studio = serde_json::from_value(doc).unwrap();
    let (prompt, images, _) = assignment(
        &store,
        &doc,
        &Development::Initial("board".into()),
        library::Audience::Local,
    )
    .unwrap();
    let criteria = site_methods(&["taste-composition".into()]).unwrap();
    assert_eq!(payload(&prompt)["methods"], criteria);
    assert_eq!(images.len(), 4);
    assert!(!prompt.contains("NON_CONDIVIDERE") && !prompt.contains("uiux-task"));
    let html = "<html><body>Fermata A</body></html>";
    let run = stage(&p, &mut store, doc, "board".into(), html.into(), None).unwrap();
    let stored = store.run(&run).unwrap();
    assert_eq!(stored.config["studio_snapshot"]["methods"], criteria);
    assert_eq!(stored.state, RunState::Running);
    store
        .set_state(
            &run,
            RunState::Completed,
            Some(Verdict::Open),
            "Synthetic capture, not browser verification",
        )
        .unwrap();
    let mut doc: Studio = serde_json::from_value(store.studio(&sid).unwrap().unwrap()).unwrap();
    let viewport = format!("{}x{}", capture.width, capture.height);
    doc.versions[0].captures.push(StudioCapture {
        sha256: capture.sha256.clone(),
        viewport: viewport.clone(),
        route: "/".into(),
        state: "initial".into(),
    });
    let (prompt, images, hashes) = assignment(
        &store,
        &doc,
        &Development::Inspect {
            inspect: run.clone(),
            viewport: viewport.clone(),
            revise_on_diagnosis: true,
        },
        library::Audience::Local,
    )
    .unwrap();
    assert_eq!(payload(&prompt)["methods"], criteria);
    assert!(payload(&prompt).get("html").is_none());
    assert_eq!(images.len(), 2);
    assert_eq!(
        hashes,
        vec![board_img.sha256.clone(), capture.sha256.clone()]
    );
    let before = serde_json::to_value(&doc).unwrap();
    for (response, expected) in [
        (
            json!({"verdict":"keep"}),
            json!({"assessment_version":2,"verdict":"keep"}),
        ),
        (
            json!({"verdict":"insufficient","missing":"Manca la vista dopo il gesto."}),
            json!({"assessment_version":2,"verdict":"insufficient","missing":"Manca la vista dopo il gesto."}),
        ),
    ] {
        let result = assess(&mut doc, &run, &viewport, &hashes, response).unwrap();
        let mut receipt = json!({});
        result.record(&mut receipt);
        assert_eq!(receipt, expected);
        assert!(!result.requests_revision());
        assert_eq!(serde_json::to_value(&doc).unwrap(), before);
    }
    for bad in [
        json!({"verdict":"insufficient","missing":" "}),
        json!({"verdict":"insufficient"}),
        json!({"verdict":"keep","missing":"x"}),
    ] {
        assert!(assess(&mut doc, &run, &viewport, &hashes, bad).is_err());
        assert_eq!(serde_json::to_value(&doc).unwrap(), before);
    }
    assert!(
        assess(
            &mut doc,
            &run,
            &viewport,
            &[String::new(), "wrong".into()],
            json!({"verdict":"keep"})
        )
        .is_err()
    );
    let result=assess(&mut doc,&run,&viewport,&hashes,json!({"verdict":"revise","problem":"Il titolo è tagliato","effect":"Il nome è ambiguo","preserve":"La destinazione accanto al nome."})).unwrap();
    assert!(result.requests_revision());
    let mut receipt = json!({});
    result.record(&mut receipt);
    assert_eq!(receipt["verdict"], "revise");
    let (prompt, _, _) = assignment(
        &store,
        &doc,
        &Development::Revise { revise: run },
        library::Audience::Local,
    )
    .unwrap();
    assert_eq!(payload(&prompt)["methods"], criteria);
    assert_eq!(payload(&prompt)["html"], html);
}
