//! An export is a new, explicit directory; never merge it into existing user design or brand files.
use super::*;
use std::collections::BTreeMap;
/// Names are plain files, or plain files in one folder.
fn plain(name: &str) -> bool {
    let parts: Vec<_> = name.split('/').collect();
    parts.len() <= 2
        && parts.iter().all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        })
}
fn direct(folder: &Path) -> bool {
    // Windows spells the same resolved folder with a `\\?\` prefix.
    let name = |p: &Path| {
        let p = p.to_string_lossy().into_owned();
        if cfg!(windows) {
            p.trim_start_matches(r"\\?\").to_lowercase()
        } else {
            p
        }
    };
    folder.is_dir()
        && folder
            .canonicalize()
            .is_ok_and(|real| name(&real) == name(folder))
}
pub(super) fn write_new(path: &Path, files: &BTreeMap<String, Vec<u8>>) -> R<Value> {
    if !path.is_absolute() || path.file_name().is_none() {
        return fail("ABSOLUTE_NEW_EXPORT_DIRECTORY_REQUIRED");
    }
    let parent = path.parent().ok_or("NO_EXPORT_PARENT")?;
    if !direct(parent) || fs::symlink_metadata(path).is_ok() {
        return fail("EXPORT_DESTINATION_MUST_BE_NEW");
    }
    if files.is_empty() || files.len() > 64 || !files.keys().all(|k| plain(k)) {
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
        if let Some((folder, _)) = name.split_once('/') {
            private(&path.join(folder))?;
        }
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
    let quality = json!({"run_id":rid,"snapshot":m["snapshot"],"verdict":r.verdict,"state":r.state,"selection":"automatic_not_user_approval","private":true});
    files.insert("quality.json".into(), serde_json::to_vec_pretty(&quality)?);
    write_new(path, &files)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_completed_earlier_run_still_exports_its_memory() {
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
        let input = json!({"run_id":run,"candidate_id":"c1","snapshot":snap,"selected_by":"system","selection_reason":"Fixture",
                "contract":{"goal":"Apri collezione"},"direction":{"title":"Mostra"},"captures":[{"route":"/","state":"ready",
                "snapshot":snap,"screenshot_sha256":"a".repeat(64),"graph":{"metrics":{"viewport":[390,844]},
                "nodes":[{"id":"n0","role":"main","box":[0,0,390,844]}],"edges":[]}}]});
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
        let path = td.path().canonicalize().unwrap().join("Design legacy");
        let receipt = from_store(&store, &run, &path).unwrap();
        assert!(receipt["files"]["DESIGN.md"]["sha256"].is_string());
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
