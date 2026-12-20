//! An export is a new, explicit directory; never merge it into existing user design or brand files.
use super::*;
use std::collections::BTreeMap;
pub(super) fn write_new(path: &Path, files: &BTreeMap<String, Vec<u8>>) -> R<Value> {
    if !path.is_absolute() || path.file_name().is_none() {
        return fail("ABSOLUTE_NEW_EXPORT_DIRECTORY_REQUIRED");
    }
    let parent = path.parent().ok_or("NO_EXPORT_PARENT")?;
    if !parent.is_dir() || parent.canonicalize()? != parent || fs::symlink_metadata(path).is_ok() {
        return fail("EXPORT_DESTINATION_MUST_BE_NEW");
    }
    use std::path::Component;
    if files.is_empty()
        || files.len() > 20
        || files.keys().any(|k| {
            Path::new(k).components().count() != 1
                || !matches!(Path::new(k).components().next(), Some(Component::Normal(_)))
                || k.contains(['/', '\\'])
                || k.starts_with('.')
        })
    {
        return fail("INVALID_MEMORY_EXPORT");
    }
    // Receipt last: interrupted exports are visibly incomplete, never confused with a successful handoff.
    fs::create_dir(path)?;
    private(path)?;
    let mut manifest = serde_json::Map::new();
    for (name, bytes) in files {
        if bytes.len() > 8 * 1024 * 1024 {
            return fail("MEMORY_EXPORT_TOO_LARGE");
        }
        let dest = path.join(name);
        let mut f = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(dest)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        manifest.insert(
            name.clone(),
            json!({"bytes":bytes.len(),"sha256":digest(bytes)}),
        );
    }
    put(
        &path.join("export-receipt.json"),
        &json!({"format":1,"files":manifest,"selection_is_not_user_approval":true}),
    )?;
    Ok(json!({"path":path,"files":manifest,"receipt":"export-receipt.json"}))
}
pub(super) fn from_store(s: &Store, rid: &str, path: &Path) -> R<Value> {
    let r = s.run(rid)?;
    if r.state != design_harness_core::RunState::Completed
        || !matches!(
            r.mode,
            design_harness_core::Mode::Create | design_harness_core::Mode::Redesign
        )
    {
        return fail("RUN_HAS_NO_COMPLETED_DESIGN_MEMORY");
    }
    let raw = s.artifact(rid, "design-memory-input")?;
    let m: Value = serde_json::from_slice(&raw)?;
    if m["run_id"] != rid {
        return fail("MEMORY_RUN_MISMATCH");
    }
    let c = id(&m, "candidate_id")?;
    if digest(&s.artifact(rid, &format!("snapshot-{c}"))?) != text(&m, "snapshot")? {
        return fail("MEMORY_SNAPSHOT_CHANGED");
    }
    let memory = design_harness_design::build_design_memory(&m)?;
    let mut files = memory.files();
    let mut quality = json!({"run_id":rid,"snapshot":m["snapshot"],"verdict":r.verdict,"state":r.state,"selection":"automatic_not_user_approval","private":true});
    if m["design_findings"]["schema"] == "design-critique/1" {
        let findings = &m["design_findings"];
        files.insert(
            "design-critique.json".into(),
            serde_json::to_vec_pretty(findings)?,
        );
        files.insert(
            "DESIGN-CRITIQUE.md".into(),
            workflow::critique::markdown(findings).into_bytes(),
        );
        quality["design_critique"] = json!({"document":"DESIGN-CRITIQUE.md","data":"design-critique.json","coverage":findings["coverage"]});
    }
    files.insert("quality.json".into(), serde_json::to_vec_pretty(&quality)?);
    write_new(path, &files)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completed_run_exports_findings_as_bound_bytes_and_legacy_still_exports() {
        use design_harness_core::{Mode, Profile, RunState, Verdict};
        let td = tempfile::tempdir().unwrap();
        let root = td.path().join("site");
        fs::create_dir(&root).unwrap();
        fs::write(
            root.join("index.html"),
            b"<!doctype html><title>Fixture</title>",
        )
        .unwrap();
        let mut store = Store::open(&td.path().join("vaults"), &root).unwrap();
        let session = store.add_session("Revisione esportata").unwrap();
        for structured in [false, true] {
            let run = store
                .create_run(
                    &session,
                    Mode::Create,
                    Profile::Fast,
                    &digest(b"export-critique"),
                    &json!({}),
                )
                .unwrap();
            store
                .save_snapshot(&run, "snapshot-c1", &["index.html".into()])
                .unwrap();
            let snap = digest(&store.artifact(&run, "snapshot-c1").unwrap());
            let mut input = json!({"run_id":run,"candidate_id":"c1","snapshot":snap,"selected_by":"system","selection_reason":"Fixture",
                "contract":{"goal":"Apri collezione"},"direction":{"title":"Mostra"},"captures":[{"route":"/","state":"ready",
                "snapshot":snap,"screenshot_sha256":"a".repeat(64),"graph":{"metrics":{"viewport":[390,844]},
                "nodes":[{"id":"n0","role":"main","box":[0,0,390,844]}],"edges":[]}}]});
            if structured {
                input["design_findings"] = json!({"schema":"design-critique/1","coverage":"structured_findings_returned","findings":[{
                    "candidate_id":"c1","snapshot":snap,"disposition":"selected_snapshot","dimension":"composition","status":"observed",
                    "severity":"minor","observation":"Il titolo è dopo la descrizione.","impact":"Gerarchia meno immediata",
                    "change":"Portare il titolo al livello principale","retest":"Aprire la scheda Mostra a 390 px","viewport":[390,844],"route":"/","state":"ready"}]});
            }
            store
                .put_artifact(
                    &run,
                    "design-memory-input",
                    "application/json",
                    &serde_json::to_vec(&input).unwrap(),
                )
                .unwrap();
            store
                .set_state(
                    &run,
                    RunState::Completed,
                    Some(Verdict::Open),
                    "Fixture non applicata",
                )
                .unwrap();
            let path = td.path().canonicalize().unwrap().join(if structured {
                "Design strutturato"
            } else {
                "Design legacy"
            });
            let receipt = from_store(&store, &run, &path).unwrap();
            assert!(receipt["files"]["DESIGN.md"]["sha256"].is_string());
            if structured {
                let findings = bounded(&path.join("design-critique.json"), 1024 * 1024).unwrap();
                assert_eq!(
                    serde_json::from_slice::<Value>(&findings).unwrap(),
                    input["design_findings"]
                );
                assert_eq!(
                    receipt["files"]["design-critique.json"]["sha256"],
                    digest(&findings)
                );
                assert!(
                    fs::read_to_string(path.join("DESIGN-CRITIQUE.md"))
                        .unwrap()
                        .contains("Portare il titolo al livello principale")
                );
            } else {
                assert!(receipt["files"]["design-critique.json"].is_null());
                assert!(!path.join("DESIGN-CRITIQUE.md").exists());
            }
        }
        assert_eq!(
            fs::read(root.join("index.html")).unwrap(),
            b"<!doctype html><title>Fixture</title>"
        );
    }
    #[test]
    fn refuses_existing_stores_exact_contents_and_receipt() {
        let td = tempfile::tempdir().unwrap();
        let at = td.path().canonicalize().unwrap().join("Design local");
        let docs = BTreeMap::from([("DESIGN.md".into(), b"# Intent".to_vec())]);
        let x = write_new(&at, &docs).unwrap();
        assert_eq!(x["files"]["DESIGN.md"]["sha256"], digest(b"# Intent"));
        assert!(write_new(&at, &docs).is_err());
        assert_eq!(fs::read(at.join("DESIGN.md")).unwrap(), b"# Intent");
    }
}
