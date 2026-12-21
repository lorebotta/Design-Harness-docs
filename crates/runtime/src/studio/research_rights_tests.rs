//! Permission/transport checks with a local receiving function, never an external client.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::time::Instant;

const PAGE: &str = "https://studio.example.org/catalogue";
const ORIGINAL: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAHXRFWHREZXNjcmlwdGlvbgBQUklWQVRFLUFOQ0lMTEFSWUq9BbcAAAAPSURBVHicY/gQoKFxyQ0ACjkCqWEcCNIAAAAASUVORK5CYII=";
const OTHER: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAHXRFWHREZXNjcmlwdGlvbgBQUklWQVRFLUFOQ0lMTEFSWUq9BbcAAAAPSURBVHicYxCRu7MlqgIAB80ClTE+4bQAAAAASUVORK5CYII=";

fn approval(id: &str) -> Approval {
    serde_json::from_value(
        json!({"id":id,"kind":"photo","identification":id,"license":"PRIVATE-RIGHTS",
        "modify":true,"codex_vision":true}),
    )
    .unwrap()
}

// Fast default-suite storage regression. The working PNG deliberately omits the original comment.
// This test makes no claim about the compositor (the receiver integration below does).
#[test]
fn withdrawal_is_narrow_durable_and_project_bound() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("vaults");
    let root = dir.path().join("one");
    let other = dir.path().join("two");
    std::fs::create_dir(&root).unwrap();
    std::fs::create_dir(&other).unwrap();
    let png = STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4EKChcckNAAo5AqlhHAjSAAAAAElFTkSuQmCC").unwrap();
    let original = STANDARD.decode(ORIGINAL).unwrap();
    let sha = digest(&png);
    for project in [&root, &other] {
        let mut store = Store::open(&data, project).unwrap();
        let mut source = approval("photo")
            .source(
                store.project_id(),
                PAGE,
                &digest(b"page"),
                &format!("{PAGE}/photo.png"),
                &digest(&original),
            )
            .unwrap();
        source.original = Some(design_harness_design::sources::Original {
            format: "png".into(),
            sha256: digest(&original),
        });
        source.sha256 = sha.clone();
        store
            .add_visual_source_with_original(&json!(source), &png, Some(&original))
            .unwrap();
    }
    let grant: Vec<library::CodexMaterial> =
        serde_json::from_value(json!([{"id":"photo","sha256":sha}])).unwrap();
    let mut store = Store::open(&data, &root).unwrap();
    // The derive RPC keeps this exclusive Store from reading the parent through publishing
    // the derived PNG. A competing revocation cannot open a second writer in that interval.
    assert_eq!(
        Store::open(&data, &root)
            .err()
            .expect("concurrent writer")
            .to_string(),
        "PROJECT_BUSY"
    );

    library::validate_codex_materials(&store, &grant).unwrap();
    assert_eq!(
        store
            .revoke_web_vision("photo", &digest(b"wrong"))
            .unwrap_err()
            .to_string(),
        "MATERIAL_CHANGED"
    );
    assert_eq!(store.revoke_web_vision("photo", &sha).unwrap(), 1);
    drop(store);
    let mut reopened = Store::open(&data, &root).unwrap();
    assert_eq!(reopened.revoke_web_vision("photo", &sha).unwrap(), 0);
    assert_eq!(
        library::validate_codex_materials(&reopened, &grant)
            .unwrap_err()
            .to_string(),
        "CODEX_MATERIAL_DENIED"
    );
    assert_eq!(reopened.read_blob(&sha).unwrap(), png);
    assert_eq!(reopened.read_blob(&digest(&original)).unwrap(), original);
    let row = reopened.visual_sources().unwrap().remove(0);
    assert_eq!(row["permissions"]["local"], true);
    assert_eq!(row["material"]["metadata_url"], format!("{PAGE}/photo.png"));
    assert_eq!(row["material"]["license"], "PRIVATE-RIGHTS");
    assert_eq!(row["material"]["website"], true);
    // An identically-named and byte-identical source belongs to a different project.
    library::validate_codex_materials(&Store::open(&data, &other).unwrap(), &grant).unwrap();
}

// A deliberately one-way receiver: observe only the payload available at the real
// inference boundary. Never derive the observation from coordinator receipts.
fn receive(job: &Value, _: Instant, _: &Path) -> R<Value> {
    let dir = crate::home()?;
    let images = job["images"].as_array().unwrap();
    assert_eq!(images.len(), 1);
    let png = STANDARD.decode(images[0].as_str().unwrap()).unwrap();
    for marker in [
        "PRIVATE-RIGHTS",
        "PRIVATE-ANCILLARY",
        "studio.example.org",
        "other-sample",
    ] {
        assert!(!job.to_string().contains(marker));
        assert!(
            !png.windows(marker.len())
                .any(|part| part == marker.as_bytes())
        );
    }
    // A second delivery would be observable even if the bytes were identical.
    std::fs::File::create_new(dir.join("received-once.png"))
        .expect("no duplicate receiver invocation")
        .write_all(&png)?;
    fail("SYNTHETIC_RECEIVER_DONE")
}

#[test]
#[ignore = "integration: requires installed boards and research workers; no network, credentials or model"]
fn material_receiver() {
    // Preserve isolation even when the workspace is testing multiple projects in parallel.
    if std::env::var_os("HARNESS_RIGHTS_SUBTEST").is_none() {
        let home = tempfile::tempdir().unwrap();
        std::fs::write(
            home.path().join(".rights-receiver-test"),
            b"synthetic receiver",
        )
        .unwrap();
        let process = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--ignored",
                "--exact",
                std::thread::current().name().unwrap(),
            ])
            .env("DESIGN_HARNESS_HOME", home.path())
            .env("HARNESS_RIGHTS_SUBTEST", home.path())
            .status()
            .unwrap();
        assert!(process.success());
        return;
    }
    let profile = PathBuf::from(std::env::var_os("HARNESS_RIGHTS_SUBTEST").unwrap());
    assert_eq!(
        Some(profile.as_os_str().to_owned()),
        std::env::var_os("DESIGN_HARNESS_HOME")
    );
    assert!(profile.starts_with(std::env::temp_dir()));
    assert_eq!(std::fs::read_dir(&profile).unwrap().count(), 1);
    assert_eq!(
        std::fs::read(profile.join(".rights-receiver-test")).unwrap(),
        b"synthetic receiver"
    );
    let project = crate::register("Rights fixture", None).unwrap();
    let mut store = project.store().unwrap();
    let sid = store.add_session("Rights").unwrap();
    drop(store);
    open(
        &project,
        &sid,
        "Scegli una stampa.",
        Mode::Create,
        &json!({"online_research":true,"allow_remote":true,"offline":false,"limits":{"calls":4}}),
    )
    .unwrap();
    let mut store = project.store().unwrap();
    let mut doc: Studio = serde_json::from_value(store.studio(&sid).unwrap().unwrap()).unwrap();
    let html = format!(
        r#"<!doctype html><article><img src="{PAGE}/approved.png" alt="Stampa"><img src="{PAGE}/other-sample.png" alt="Altra stampa"></article>"#
    );
    let report = digest(html.as_bytes());
    assert!(
        record_with(&project, &mut doc, PAGE, false, false, |_, _, _, _| panic!(
            "no consent"
        ))
        .is_err()
    );
    // Substitute bytes for the HTTP transport, not a prewritten discovery result:
    // the actual project parser sees synthetic HTML in a Node process without network permission.
    record_with(&project, &mut doc, PAGE, true, false, |_,_,url,res| {
        assert_eq!(url,PAGE);
        assert!(matches!(res, Resource::Page));
        let node=crate::doctor::executable(std::env::var_os("PATH").as_deref(),"node").unwrap();
        let mut cmd=std::process::Command::new(node);
        cmd.env_clear().current_dir(crate::resources()?.join("apps/desktop"));
        #[cfg(windows)]
        cmd.env("SystemRoot", std::env::var_os("SystemRoot").unwrap());
        let output=cmd.args(["--permission","--allow-fs-read=.","--input-type=module","--eval",
            "import {collect} from './research.mjs';const [page,html]=process.argv.slice(1);process.stdout.write(JSON.stringify(collect(page,html)))",
            PAGE,&html]).output()?;
        assert!(output.status.success(),"{}",String::from_utf8_lossy(&output.stderr));
        let items:Value=serde_json::from_slice(&output.stdout)?;
        assert_eq!(items.as_array().unwrap().len(),2);
        Ok(serde_json::to_vec(&json!({"page":PAGE,"sha256":report,"items":items}))?)
    }).unwrap();
    assert!(
        check_lead(
            &doc,
            PAGE,
            &report,
            &format!("{PAGE}/absent.png"),
            true,
            None
        )
        .is_err()
    );
    assert!(
        check_lead(
            &doc,
            PAGE,
            &digest(b"stale page"),
            &format!("{PAGE}/approved.png"),
            true,
            None
        )
        .is_err()
    );
    let mut grants = vec![];
    for (id, fixture) in [("approved", ORIGINAL), ("other-sample", OTHER)] {
        let url = format!("{PAGE}/{id}.png");
        let raw = STANDARD.decode(fixture).unwrap();
        let user = approval(id);
        check_lead(&doc, PAGE, &report, &url, true, Some(user.kind())).unwrap();
        let src = user
            .source(&project.key, PAGE, &report, &url, &digest(&raw))
            .unwrap();
        let saved = library::save_material(&mut store, src, raw.clone()).unwrap();
        assert_eq!(saved["original"]["sha256"], digest(&raw));
        assert_ne!(saved["sha256"], saved["original"]["sha256"]);
        grants.push(json!({"id":id,"sha256":saved["sha256"]}));
    }
    let opened = doc.commit(&mut store).unwrap();
    drop(store);
    let key = project.key.clone();
    let lib = |cmd: Value| library::dispatch(&project, &cmd);
    let list = || {
        lib(json!({"action":"list"})).unwrap()["sources"]
            .as_array()
            .unwrap()
            .clone()
    };
    let before = list();
    let source = before.iter().find(|r| r["id"] == "approved").unwrap();
    assert_eq!(
        source["material"]["metadata_url"],
        format!("{PAGE}/approved.png")
    );
    assert_eq!(source["material"]["license"], "PRIVATE-RIGHTS");
    assert_eq!(source["material"]["report_sha256"], report);
    assert_eq!(source["permissions"]["external"], false);
    let derivative =
        lib(json!({"action":"derive","parent_id":"approved","id":"crop","width":4,"height":3}))
            .unwrap();
    let crop = json!({"id":"crop","sha256":derivative["sha256"]});
    let study = dispatch(
        &project,
        &sid,
        &json!({"action":"research","revision":opened["revision"],
        "question":"Quale immagine?","query":{"task":"stampa"},"source_ids":["crop"]}),
    )
    .unwrap();
    let study_id = &study["studies"][0]["id"];
    let attempt = |permit: Value, policy: Option<(&str, Value)>| {
        let store = project.store()?;
        let mut doc: Studio = serde_json::from_value(store.studio(&sid)?.unwrap())?;
        if let Some((key, value)) = policy {
            doc.options[key] = value;
        }
        let req = serde_json::from_value(
            json!({"engine":"codex_sol","revision":doc.revision,"study_id":study_id,
            "max_calls":1,"max_studies":1,"max_new_tokens":64,"max_seconds":60,"codex_materials":permit}),
        )?;
        // Never call execute/sol::infer. start is supplied only our in-process receiver.
        explore::start(&project, store, doc, req, receive)
    };
    let received = crate::home().unwrap().join("received-once.png");
    assert!(!received.exists());
    // Hard spending bounds and offline policy are run-snapshot inputs, not options for a model.
    // These are rejected before reserving a call; no provider is used to assert what it would cost.
    for (field, value, reason) in [
        ("offline", json!(true), "REMOTE_NOT_ALLOWED"),
        ("allow_remote", json!(false), "REMOTE_NOT_ALLOWED"),
        ("limits", json!({"cost_micros":0}), "UNSUPPORTED_HARD_LIMIT"),
    ] {
        assert_eq!(
            attempt(json!([crop]), Some((field, value)))
                .unwrap_err()
                .to_string(),
            reason
        );
    }
    assert!(!received.exists());
    assert_eq!(
        project.store().unwrap().studio(&sid).unwrap().unwrap()["explorations"],
        json!([])
    );
    let job = |permit: Value| attempt(permit, None);
    let delivered = job(json!([crop])).unwrap();
    assert_eq!(
        delivered["explorations"][0]["receipts"][0]["attachments"],
        json!([crop["sha256"]])
    );
    let captured = std::fs::read(&received).unwrap();
    assert_eq!(digest(&captured), crop["sha256"]);
    let exact = lib(json!({"action":"picture","id":"crop"})).unwrap();
    assert_eq!(
        captured,
        STANDARD.decode(exact["png"].as_str().unwrap()).unwrap()
    );
    assert_ne!(captured, STANDARD.decode(ORIGINAL).unwrap());
    let revoke = |id: &Value, h: &Value, consent: bool| {
        lib(json!({"action":"revoke_codex_vision","id":id,"sha256":h,"confirm":consent}))
    };
    assert_eq!(
        revoke(&crop["id"], &crop["sha256"], true)
            .unwrap_err()
            .to_string(),
        "SOURCE_ORIGINAL_REQUIRED"
    );
    assert_eq!(
        revoke(&grants[0]["id"], &grants[1]["sha256"], true)
            .unwrap_err()
            .to_string(),
        "MATERIAL_CHANGED"
    );
    assert_eq!(
        revoke(&grants[0]["id"], &grants[0]["sha256"], false)
            .unwrap_err()
            .to_string(),
        "CONFIRM_REQUIRED"
    );
    let revoked = || revoke(&grants[0]["id"], &grants[0]["sha256"], true).unwrap();
    assert_eq!(revoked()["changed"], 2);
    assert_eq!(revoked()["revoked"], false);
    assert_eq!(
        job(json!([crop])).unwrap_err().to_string(),
        "CODEX_MATERIAL_DENIED"
    );
    assert_eq!(
        job(json!([grants[0]])).unwrap_err().to_string(),
        "CODEX_MATERIAL_DENIED"
    );
    // A different asset's valid grant cannot deliver this study's revoked pixels.
    let denied = job(json!([grants[1]])).unwrap();
    assert_eq!(
        denied["explorations"].as_array().unwrap().last().unwrap()["receipts"],
        json!([])
    );
    assert_eq!(
        denied["explorations"].as_array().unwrap().last().unwrap()["reason"],
        "REFERENCE_NO_LONGER_ELIGIBLE"
    );
    // Opposite ordering: a new local variation is still visible and inherits the withdrawal.
    let later=lib(json!({"action":"derive","parent_id":"approved","id":"after-revocation","width":5,"height":3})).unwrap();
    let later_grant = json!({"id":"after-revocation","sha256":later["sha256"]});
    assert_eq!(
        job(json!([later_grant])).unwrap_err().to_string(),
        "CODEX_MATERIAL_DENIED"
    );
    assert_eq!(
        lib(json!({"action":"picture","id":"after-revocation"})).unwrap()["sha256"],
        later["sha256"]
    );
    let after = list();
    for id in ["approved", "crop", "after-revocation", "other-sample"] {
        let r = after.iter().find(|r| r["id"] == id).unwrap();
        assert_eq!(r["client"], key);
        assert_eq!(r["material"]["codex_vision"] == true, id == "other-sample");
        assert_eq!(r["material"]["website"], true);
        assert_eq!(r["permissions"]["local"], true);
        assert_eq!(r["material"]["report_sha256"], report);
    }
    let local = dispatch(&project, &sid, &json!({"action":"context","id":study_id})).unwrap();
    assert_eq!(local["attachments"][0]["sha256"], crop["sha256"]);
    assert_eq!(std::fs::read(received).unwrap(), captured); // can't recall a past delivery
}
