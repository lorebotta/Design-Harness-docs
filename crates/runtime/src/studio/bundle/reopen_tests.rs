use super::*;
use design_harness_core::{Profile, Verdict};
use std::process::Command;

fn plan() -> Value {
    json!({"steps":[
        {"action":"click","role":"button","name":"Show size"},
        {"action":"expectVisible","role":"heading","name":"A3"}
    ]})
}

#[test]
#[ignore = "requires pinned local Chromium sandbox and browser worker; no model"]
fn verify_export_in_a_clean_profile() -> R<()> {
    const TEST: &str = "studio::bundle::reopen_tests::verify_export_in_a_clean_profile";
    let role = std::env::var("DH_EXPORT_TEST_ROLE").unwrap_or_default();
    if role.is_empty() {
        let home = tempfile::tempdir()?;
        let destination = tempfile::tempdir()?;
        crate::private(destination.path())?;
        let path = destination.path().join("Independent site");
        let binary = std::env::current_exe()?;
        let child = |role: &str, profile: &Path| {
            Command::new(&binary)
                .args(["--ignored", "--exact", TEST, "--nocapture"])
                .env("DH_EXPORT_TEST_ROLE", role)
                .env("DH_EXPORT_FIXTURE_PATH", &path)
                .env("DESIGN_HARNESS_HOME", profile)
                .status()
        };
        assert!(child("export", home.path())?.success());
        // Remove only the synthetic profile that this test created.
        home.close()?;
        let clean = tempfile::tempdir()?;
        assert!(child("reopen", clean.path())?.success());
        return Ok(());
    }

    let path = PathBuf::from(std::env::var_os("DH_EXPORT_FIXTURE_PATH").unwrap());
    if role == "reopen" {
        assert!(registry(|rows| Ok((rows.is_empty(), false)))?);
        let receipt: Value = serde_json::from_slice(&fs::read(path.join("studio-bundle.json"))?)?;
        assert_eq!(receipt["files"].as_object().unwrap().len(), 4);
        for (name, entry) in receipt["files"].as_object().unwrap() {
            assert_eq!(digest(&fs::read(path.join(name))?), entry["sha256"]);
        }
        let p = register("Independent offline test", Some(&path))?;
        let mut s = p.store()?;
        let sid = s.add_session("Only exported files")?;
        let run = s.create_run(
            &sid,
            Mode::Verify,
            Profile::Studio,
            &digest(b"export reopen"),
            &json!({"brief":"Verify the copied print-size interaction offline.", "offline":true,"allow_remote":false,"test_plan":plan()}),
        )?;
        drop(s);
        workflow::execute(&p, &run)?;
        let s = p.store()?;
        let report = get(&p.job(&run)?.join("report.json"))?;
        assert_eq!(
            s.run(&run)?.verdict,
            Some(Verdict::Pass),
            "verify result: {:?}",
            report["missing"]
        );
        assert_eq!(s.studio_captures(&run)?.len(), 6);
        return Ok(());
    }

    assert_eq!(role, "export");
    let p = register("A12 synthetic source", None)?;
    let sid = p.store()?.add_session("Portable local export")?;
    open(
        &p,
        &sid,
        "Reveal the format without leaving the page.",
        Mode::Create,
        &json!({"test_plan":plan()}),
    )?;
    let mut store = p.store()?;
    let mut doc = stored(&store, &sid)?.unwrap();
    doc.studies.push(serde_json::from_value(
        json!({"id":"fixture-study","question":"Which print size?","query":{},"sources":[]}),
    )?);
    doc.boards.push(serde_json::from_value(
        json!({"id":"fixture-board","study_id":"fixture-study",
        "title":"Print sizes","concept":"Readable print sizes","preserve":"Print size content",
        "behavior":"Reveal size","observations":[],"frames":{},"favorite":false,"notes":[]}),
    )?);
    doc.chosen = Some("fixture-board".into());
    doc.state = Stage::Selected;
    let selected = doc.save_frame(&mut store, None)?;
    drop(store);
    let html = r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Print sizes</title><link rel="stylesheet" href="styles.css"></head><body><main><h1>Print sizes</h1><button type="button" aria-controls="size" onclick="document.getElementById('size').classList.add('visible')">Show size</button><h2 id="size">A3</h2></main></body></html>"#;
    let css = "@font-face { font-family: Lora; src: url('Lora_400Regular.ttf') } body {font-family: Lora,serif} #size:not(.visible){display:none;}";
    let verified = dispatch(
        &p,
        &sid,
        &json!({"action":"implement","revision":selected["revision"],"board_id":"fixture-board",
        "html":html,"styles":css,"parent":null}),
    )?;
    assert_eq!(verified["versions"][0]["technical"], "PASS");
    let mut cmd = json!({"action":"export_bundle","revision":verified["revision"],"run_id":verified["active_version"],"path":path,"confirm":false});
    assert_eq!(
        dispatch(&p, &sid, &cmd).unwrap_err().to_string(),
        "STUDIO_EXPORT_CONFIRM_REQUIRED"
    );
    assert!(!path.exists());
    cmd["confirm"] = json!(true);
    let active = cmd["run_id"].clone();
    cmd["run_id"] = json!("not-active");
    assert_eq!(
        dispatch(&p, &sid, &cmd).unwrap_err().to_string(),
        "VERSION_NOT_ACTIVE"
    );
    cmd["run_id"] = active;
    let manifest = dispatch(&p, &sid, &cmd)?;
    assert_eq!(
        manifest["files"]["styles.css"]["sha256"],
        digest(css.as_bytes())
    );
    assert_eq!(fs::read(path.join("index.html"))?, html.as_bytes());
    assert_eq!(fs::read(path.join("styles.css"))?, css.as_bytes());
    assert_eq!(
        manifest,
        serde_json::from_slice::<Value>(&fs::read(path.join("studio-bundle.json"))?)?
    );
    assert!(!p.root.join("index.html").exists());
    assert!(!p.root.join("styles.css").exists());
    Ok(())
}
