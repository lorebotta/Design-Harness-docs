use super::*;
use std::collections::BTreeSet;
use std::process::Command as Process;

const HTML: &str = r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Print sizes</title><link rel="stylesheet" href="styles.css"></head><body><main><h1>Print sizes</h1><button type="button" aria-controls="size" onclick="document.getElementById('size').classList.add('visible')">Show size</button><h2 id="size">A3</h2></main></body></html>"#;
const BASE: &str = "body { background:#ecffe4; color:#111; } #size:not(.visible) { display:none; }";
const NEXT: &str = "body { background:#ffe4ec; color:#111; } #size:not(.visible) { display:none; }";

// Resource decisions fail before a user file is read or a verification is created.
#[test]
fn studio_stylesheet_is_explicit_local_and_bounded() {
    let checked =
        |html: &str, styles: Option<&str>| assets::studio_dependencies(html, styles, None);
    assert_eq!(checked(HTML, Some(BASE)).unwrap(), BTreeSet::new());
    assert_eq!(
        checked(
            &HTML.replace(r#"<link rel="stylesheet" href="styles.css">"#, ""),
            None
        )
        .unwrap(),
        BTreeSet::new()
    );
    assert_eq!(
        checked(HTML, None).unwrap_err().to_string(),
        "STUDIO_STYLESHEET_REQUIRED"
    );
    assert_eq!(
        checked(
            &HTML.replace("rel=\"stylesheet\"", "rel=\"icon\""),
            Some(BASE)
        )
        .unwrap_err()
        .to_string(),
        "STUDIO_STYLESHEET_LINK_REQUIRED"
    );
    assert_eq!(
        checked(HTML, Some(" ")).unwrap_err().to_string(),
        "INVALID_STUDIO_STYLESHEET"
    );
    assert!(checked(HTML, Some(&"a".repeat(48_001))).is_err());
    assert!(checked(HTML, Some("@import 'https://example.invalid/fixture.css';")).is_err());
    assert!(checked(HTML, Some("@import 'styles.css';")).is_err());
    assert!(checked(HTML, Some("main { background:url(../outside.png); }")).is_err());
    assert!(
        checked(
            HTML,
            Some("main { background:url(data:image/png;base64,abc); }")
        )
        .is_err()
    );
    assert_eq!(
        checked(
            &HTML.replace("</head>", "<script src=\"extra.js\"></script></head>"),
            Some(BASE)
        )
        .unwrap_err()
        .to_string(),
        "STUDIO_SCRIPT_MUST_BE_INLINE"
    );
}

fn capture_fixture(s: &mut Store, run: &str) -> R<()> {
    // Fixture metadata for the always-on store test. Real browser evidence is
    // tested separately using the identical fixture flow with the worker.
    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQjkwFAAGEAOJ2JsKoAAAAAElFTkSuQmCC";
    s.candidate(run, "fixture", None, "source", None)?;
    s.put_artifact(
        run,
        "fixture-shot-inline",
        "image/png",
        &STANDARD.decode(PNG)?,
    )?;
    s.bind_evidence(
        run,
        "fixture",
        "fixture-shot-inline",
        "/",
        "initial",
        "390x844",
    )?;
    s.set_state(
        run,
        RunState::Completed,
        Some(Verdict::Open),
        "No browser in store-only test",
    )?;
    Ok(())
}

#[test]
fn studio_stylesheet_revision_and_restore() -> R<()> {
    const TEST: &str = "studio::build::multifile_tests::studio_stylesheet_revision_and_restore";
    let home = tempfile::tempdir()?;
    if std::env::var_os("HARNESS_MULTIFILE_TEST_CHILD").is_none() {
        let status = Process::new(std::env::current_exe()?)
            .args(["--exact", TEST, "--nocapture"])
            .env("DESIGN_HARNESS_HOME", home.path())
            .env("HARNESS_MULTIFILE_TEST_CHILD", "1")
            .status()?;
        assert!(status.success());
        return Ok(());
    }

    let p = crate::register("Disposable multi-file Studio", None)?;
    let sentinel = p.root.join("styles.css");
    fs::write(&sentinel, b"/* existing user bytes; Studio must ignore */")?;
    let sid = p.store()?.add_session("Locally isolated printed sizes")?;
    let steps = json!([
        {"action":"click","role":"button","name":"Show size"},
        {"action":"expectVisible","role":"heading","name":"A3"}
    ]);
    open(
        &p,
        &sid,
        "Let a visitor reveal a print size.",
        Mode::Create,
        &json!({"test_plan":{"steps":steps}}),
    )?;
    let mut store = p.store()?;
    let mut doc = stored(&store, &sid)?.unwrap();
    // The test begins after a selection; exercises the runtime, not human taste.
    doc.studies.push(serde_json::from_value(
        json!({"id":"fixture-study","question":"Which print size?","query":{},"sources":[]}),
    )?);
    doc.boards.push(serde_json::from_value(json!({"id":"fixture-board","study_id":"fixture-study","title":"Print sizes","concept":"Readable printed sizes","preserve":"Print size content","behavior":"Reveal size","observations":[],"frames":{},"favorite":false,"notes":[]}))?);
    let board_id = "fixture-board".to_string();
    doc.chosen = Some(board_id.clone());
    doc.state = Stage::Selected;
    doc.save_frame(&mut store, None)?;

    let make = |html: &str, styles: Option<&str>| SiteDraft {
        html: html.into(),
        styles: styles.map(str::to_owned),
    };
    let get = || -> R<Value> { dispatch(&p, &sid, &json!({"action":"get"})) };
    let assert_source = |s: &Store, run: &str, html: &str, css: &str| -> R<Snapshot> {
        let snapshot = s.snapshot(run, "source")?;
        assert_eq!(snapshot.files.len(), 2);
        for (name, value) in [("index.html", html), (assets::STUDIO_STYLESHEET, css)] {
            let hash = snapshot.files[name].as_ref().unwrap();
            assert_eq!(hash, &digest(value.as_bytes()), "{name}");
            assert_eq!(s.read_blob(hash)?, value.as_bytes(), "{name}");
        }
        let manifest = digest(&s.artifact(run, "source")?);
        assert_eq!(s.run(run)?.config["studio_snapshot"]["digest"], manifest);
        Ok(snapshot)
    };
    let check_before_save = |command: Value, expected: &str, revision: &Value| -> R<()> {
        assert_eq!(
            dispatch(&p, &sid, &command).unwrap_err().to_string(),
            expected
        );
        assert_eq!(&get()?["revision"], revision);
        Ok(())
    };

    let first = stage_bundle(
        &p,
        &mut store,
        doc,
        board_id.clone(),
        make(HTML, Some(BASE)),
        None,
    )?;
    let original = assert_source(&store, &first, HTML, BASE)?;
    let real_browser = std::env::var_os("HARNESS_MULTIFILE_REAL_BROWSER").is_some();
    let first = if real_browser {
        store.set_state(
            &first,
            RunState::Completed,
            Some(Verdict::Open),
            "Fixture interrupted before capture",
        )?;
        drop(store);
        let reopened = get()?;
        let rechecked = dispatch(
            &p,
            &sid,
            &json!({"action":"recheck","revision":reopened["revision"],"run_id":first}),
        )?;
        let replacement = rechecked["active_version"].as_str().unwrap().to_owned();
        assert_ne!(replacement, first);
        assert_eq!(rechecked["versions"][0]["prior_checks"], json!([first]));
        assert_eq!(
            rechecked["versions"][0]["technical"], "PASS",
            "{rechecked:?}"
        );
        assert_eq!(
            rechecked["versions"][0]["captures"]
                .as_array()
                .unwrap()
                .len(),
            6
        );
        assert_eq!(
            assert_source(&p.store()?, &replacement, HTML, BASE)?,
            original
        );
        replacement
    } else {
        capture_fixture(&mut store, &first)?;
        drop(store);
        first
    };
    let diagnose = |id: &str| -> R<Value> {
        let current = get()?;
        let captures = current["versions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|version| version["run_id"] == id)
            .unwrap()["captures"]
            .as_array()
            .unwrap();
        let capture = &captures[0];
        dispatch(
            &p,
            &sid,
            &json!({
                "action":"diagnose","revision":current["revision"],"run_id":id,
                "viewport":capture["viewport"],"sha256":capture["sha256"],
                "problem":"The hierarchy lacks emphasis.", "effect":"The control is easy to miss.",
                "preserve":"Name, route and interaction."
            }),
        )
    };
    let diagnosed = diagnose(&first)?;
    let implement = |revision: &Value, parent: &str, html: &str, styles: Option<&str>| {
        json!({
            "action":"implement", "revision":revision, "board_id":board_id,
            "html":html, "styles":styles, "parent":parent
        })
    };
    let revision = &diagnosed["revision"];
    check_before_save(
        implement(revision, "wrong", HTML, Some(NEXT)),
        "REVISION_PARENT_MISMATCH",
        revision,
    )?;
    check_before_save(
        implement(revision, &first, HTML, Some(BASE)),
        "UNCHANGED_VERSION",
        revision,
    )?;
    let unlinked = HTML.replace(r#"<link rel="stylesheet" href="styles.css">"#, "");
    check_before_save(
        implement(revision, &first, &unlinked, None),
        "STUDIO_STYLESHEET_LINK_REQUIRED",
        revision,
    )?;
    check_before_save(
        implement(
            revision,
            &first,
            HTML,
            Some("body { background:url(not-authorized.png) }"),
        ),
        "ASSET_NOT_AUTHORIZED",
        revision,
    )?;
    check_before_save(
        implement(revision, &first, HTML, None),
        "UNCHANGED_VERSION",
        revision,
    )?;

    let promote = |revision: &Value, parent: &str, html: &str, styles: Option<&str>| -> R<Value> {
        if real_browser {
            let reply = dispatch(&p, &sid, &implement(revision, parent, html, styles))?;
            let last = reply["versions"].as_array().unwrap().last().unwrap();
            assert_eq!(last["technical"], "PASS", "{last:?}");
            assert_eq!(last["captures"].as_array().unwrap().len(), 6);
            Ok(reply)
        } else {
            let mut s = p.store()?;
            let current = stored(&s, &sid)?.unwrap();
            let id = stage_bundle(
                &p,
                &mut s,
                current,
                board_id.clone(),
                make(html, styles),
                Some(parent.into()),
            )?;
            capture_fixture(&mut s, &id)?;
            drop(s);
            get()
        }
    };
    let second = promote(revision, &first, HTML, Some(NEXT))?;
    let child = second["active_version"].as_str().unwrap();
    assert_eq!(second["versions"][1]["parent"], first);
    assert_eq!(
        second["versions"][1]["sha256"],
        second["versions"][0]["sha256"]
    );
    let new = assert_source(&p.store()?, child, HTML, NEXT)?;
    assert_ne!(original, new);
    if real_browser {
        let original_capture = &second["versions"][0]["captures"][0];
        let revised_capture = &second["versions"][1]["captures"][0];
        assert_eq!(original_capture["viewport"], revised_capture["viewport"]);
        assert_ne!(original_capture["sha256"], revised_capture["sha256"]);
    }

    let child_diagnosed = diagnose(child)?;
    let changed = HTML.replace("<h1>Print sizes", "<h1>Available print sizes");
    let third = promote(&child_diagnosed["revision"], child, &changed, None)?;
    let third_id = third["active_version"].as_str().unwrap();
    assert_eq!(third["versions"][2]["parent"], child);
    assert_source(&p.store()?, third_id, &changed, NEXT)?;
    let restored = dispatch(
        &p,
        &sid,
        &json!({
            "action":"restore","revision":third["revision"],"run_id":first,"reason":"The original remains preferable."
        }),
    )?;
    assert_eq!(restored["active_version"], first);
    assert_eq!(restored["versions"].as_array().unwrap().len(), 3);
    let s = p.store()?;
    allow_preview(&s, &sid, &first)?;
    assert_eq!(
        allow_preview(&s, &sid, child).unwrap_err().to_string(),
        "VERSION_NOT_ACTIVE"
    );
    assert_eq!(assert_source(&s, &first, HTML, BASE)?, original);
    assert_eq!(assert_source(&s, child, HTML, NEXT)?, new);
    assert_eq!(
        fs::read(sentinel)?,
        b"/* existing user bytes; Studio must ignore */"
    );
    assert!(!p.root.join("index.html").exists());
    drop(s);

    let legacy_sid = p.store()?.add_session("One-file backwards compatibility")?;
    open(
        &p,
        &legacy_sid,
        "Standalone HTML before and after the amendment.",
        Mode::Create,
        &json!({"test_plan":{"steps":steps}}),
    )?;
    let mut store = p.store()?;
    let mut legacy = stored(&store, &legacy_sid)?.unwrap();
    let first_doc = stored(&store, &sid)?.unwrap();
    legacy.studies = first_doc.studies;
    legacy.boards = first_doc.boards;
    legacy.chosen = first_doc.chosen;
    legacy.state = Stage::Selected;
    let revision = legacy.save_frame(&mut store, None)?["revision"].clone();
    let single = unlinked.replace("</head>", &format!("<style>{BASE}</style></head>"));
    let old = json!({"action":"implement","revision":revision,"board_id":board_id,"html":single,"parent":null});
    let id = if real_browser {
        drop(store);
        let done = dispatch(&p, &legacy_sid, &old)?;
        assert_eq!(done["versions"][0]["technical"], "PASS");
        done["active_version"].as_str().unwrap().to_owned()
    } else {
        let Command::Implement {
            html,
            styles: None,
            parent: None,
            board_id,
            ..
        } = serde_json::from_value(old)?
        else {
            panic!("Legacy parameters must parse without the optional CSS field");
        };
        let id = stage(&p, &mut store, legacy, board_id, html, None)?;
        drop(store);
        id
    };
    let s = p.store()?;
    let snapshot = s.snapshot(&id, "source")?;
    assert_eq!(snapshot.files.len(), 1);
    assert_eq!(
        snapshot.files["index.html"].as_deref(),
        Some(digest(single.as_bytes()).as_str())
    );
    Ok(())
}
