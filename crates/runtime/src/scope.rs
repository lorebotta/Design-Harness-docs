//! An explicitly authorized static subtree, with its own immutable snapshots and playhead.
//! Paths are not rewritten in source HTML. Chromium sees only the mounted subtree.
use super::{R, fail, tr};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    path::{Component, Path, PathBuf},
};

const LIMIT: usize = 480;
const RESERVED: &[&str] = &[
    "node_modules",
    "vendor",
    "target",
    "secrets",
    "secret",
    "private",
    "tokens",
    "keychain",
    "credentials",
    "passwd",
    "id_rsa",
    "id_ed25519",
    "ntuser.dat",
];

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Scope {
    parent: PathBuf,
    pub(super) route: String,
    #[cfg(unix)]
    device: u64,
    #[cfg(unix)]
    inode: u64,
}

pub(super) fn open<T>(detail: &str) -> R<T> {
    fail(&format!("STATIC_SCOPE_OPEN: {detail}"))
}

fn safe_name(s: &str) -> bool {
    let lower = s.to_lowercase();
    !s.is_empty()
        && s.len() <= 180
        && !s.starts_with(['.', ' '])
        && !s.ends_with(['.', ' '])
        && !s.contains(['\\', ':', '%', '?', '#'])
        && !s.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        && !RESERVED.contains(&lower.as_str())
        && ![".pem", ".key", ".p12"].iter().any(|x| lower.ends_with(x))
        && ![
            "credentials.",
            "secrets.",
            "secret.",
            "api-key.",
            "api_key.",
            "auth-token.",
            "password.",
        ]
        .iter()
        .any(|x| lower.starts_with(x))
}

fn logical_path(route: &str) -> R<PathBuf> {
    if route.len() > LIMIT || !route.starts_with('/') || route == "/" {
        return fail("INVALID_STATIC_SCOPE_PATH");
    }
    let mut path = PathBuf::new();
    for component in route[1..].split('/') {
        if !safe_name(component) {
            return fail("INVALID_STATIC_SCOPE_PATH");
        }
        path.push(component);
    }
    Ok(path)
}

fn directory(path: &Path) -> R<fs::Metadata> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_dir() => Ok(m),
        Ok(_) => fail("STATIC_SCOPE_UNSAFE_DIRECTORY"),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            open(tr("cartella locale non trovata", "local folder not found"))
        }
        Err(e) => Err(e.into()),
    }
}

fn parent_path(path: &Path) -> R<PathBuf> {
    if path.components().any(|c| c == Component::ParentDir) {
        return fail("INVALID_STATIC_SCOPE_PARENT");
    }
    let abs = std::path::absolute(path)?;
    let mut components = PathBuf::new();
    for c in abs.components() {
        match c {
            Component::Normal(name) => {
                if !name.to_str().is_some_and(safe_name) {
                    return fail("INVALID_STATIC_SCOPE_PARENT");
                }
            }
            Component::ParentDir | Component::CurDir => return fail("INVALID_STATIC_SCOPE_PARENT"),
            #[cfg(windows)]
            Component::Prefix(prefix)
                if !matches!(
                    prefix.kind(),
                    std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_)
                ) =>
            {
                return fail("STATIC_SCOPE_LOCAL_DISK_REQUIRED");
            }
            _ => {}
        }
        components.push(c);
        if matches!(c, Component::Normal(_)) {
            directory(&components)?;
        }
    }
    let canonical = abs.canonicalize()?;
    if canonical.parent().is_none() {
        return fail("INVALID_STATIC_SCOPE_PARENT");
    }
    Ok(canonical)
}

fn regular_entry(root: &Path) -> R<()> {
    match fs::symlink_metadata(root.join("index.html")) {
        Ok(m) if m.is_file() && m.len() > 0 => reject_hardlink(&m),
        Ok(m) if !m.is_file() => fail("STATIC_SCOPE_UNSAFE_ENTRY"),
        Ok(_) => open(tr("index.html è vuoto", "index.html is empty")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => open(tr(
            "serve index.html nella cartella autorizzata; non è eseguita una build",
            "index.html is needed in the authorised folder; no build is run",
        )),
        Err(e) => Err(e.into()),
    }
}

fn reject_hardlink(meta: &fs::Metadata) -> R<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink() != 1 {
            return fail("STATIC_SCOPE_HARDLINK_UNSUPPORTED");
        }
    }
    #[cfg(not(unix))]
    let _ = meta;
    Ok(())
}

impl Scope {
    pub(super) fn enter(parent: &Path, route: &str) -> R<Self> {
        let local = logical_path(route)?;
        let parent = parent_path(parent)?;
        let mut root = parent.clone();
        let _top = directory(&parent)?;
        for part in &local {
            root.push(part);
            let _here = directory(&root)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if _here.dev() != _top.dev() {
                    return fail("STATIC_SCOPE_DEVICE_BOUNDARY");
                }
            }
            if fs::symlink_metadata(root.join(".git")).is_ok() {
                return fail("STATIC_SCOPE_NESTED_REPOSITORY");
            }
        }
        if !root.starts_with(&parent) || root == parent || root.canonicalize()? != root {
            return fail("STATIC_SCOPE_UNSAFE_DIRECTORY");
        }
        regular_entry(&root)?;
        #[cfg(unix)]
        let meta = {
            use std::os::unix::fs::MetadataExt;
            let file = directory(&root)?;
            (file.dev(), file.ino())
        };
        Ok(Self {
            parent,
            route: route.into(),
            #[cfg(unix)]
            device: meta.0,
            #[cfg(unix)]
            inode: meta.1,
        })
    }

    pub(super) fn local_root(&self) -> R<PathBuf> {
        Ok(self.parent.join(logical_path(&self.route)?))
    }

    fn assert_bound(&self, root: &Path) -> R<()> {
        let actual = Scope::enter(&self.parent, &self.route)?;
        if *self != actual || self.local_root()? != root {
            return fail("STATIC_SCOPE_IDENTITY_CHANGED");
        }
        Ok(())
    }

    pub(super) fn check_output_outside_parent(&self, path: &Path) -> R<()> {
        let absolute = std::path::absolute(path)?;
        if absolute.components().any(|c| c == Component::ParentDir)
            || absolute.starts_with(&self.parent)
        {
            return fail("STATIC_SCOPE_OUTPUT_INSIDE_PROJECT");
        }
        let mut ancestor = absolute.as_path();
        loop {
            match fs::symlink_metadata(ancestor) {
                Ok(_) => {
                    let canonical = ancestor.canonicalize()?;
                    if canonical.starts_with(&self.parent) {
                        return fail("STATIC_SCOPE_OUTPUT_INSIDE_PROJECT");
                    }
                    break;
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    ancestor = ancestor
                        .parent()
                        .ok_or("STATIC_SCOPE_OUTPUT_PARENT_REQUIRED")?;
                }
                Err(e) => return Err(e.into()),
            }
        }
        Ok(())
    }

    /// Convert declared origin-absolute asset paths to a name within the source subtree.
    /// The original browser path remains unchanged; root-local aliases are never invented.
    pub(super) fn relative_ref<'a>(&self, raw: &'a str, decoded: &'a str) -> R<&'a str> {
        if !decoded.starts_with('/') {
            return Ok(decoded);
        }
        if raw.starts_with("//") {
            return open(tr(
                "URL di rete non autorizzato",
                "network URL not authorised",
            ));
        }
        let relative = decoded
            .strip_prefix(&self.route)
            .and_then(|tail| tail.strip_prefix('/'))
            .ok_or(tr("STATIC_SCOPE_OPEN: riferimento assoluto non confinato; per la home del sottoprogetto usa il percorso con slash finale", "STATIC_SCOPE_OPEN: absolute reference outside the scope; for the sub-project's home use the path with a final slash"))?;
        if relative.starts_with('/') || relative.contains("//") {
            return open(tr(
                "il percorso assoluto contiene separatori ambigui",
                "the absolute path contains ambiguous separators",
            ));
        }
        Ok(relative)
    }

    /// Bounded no-follow source reads used by the existing snapshotter; fail closed on
    /// aliases and multi-link regular files before handing the relative path to Store.
    pub(super) fn check_source_file(&self, root: &Path, relative: &str) -> R<()> {
        let mut p = root.to_path_buf();
        let mut pieces = relative.split('/').peekable();
        while let Some(piece) = pieces.next() {
            if !safe_name(piece) {
                return fail("STATIC_SCOPE_UNSAFE_ASSET_PATH");
            }
            p.push(piece);
            match fs::symlink_metadata(&p) {
                Ok(m) if pieces.peek().is_some() && m.is_dir() => {
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::MetadataExt;
                        if m.dev() != self.device {
                            return fail("STATIC_SCOPE_DEVICE_BOUNDARY");
                        }
                    }
                }
                Ok(m) if pieces.peek().is_none() && m.is_file() => {
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::MetadataExt;
                        if m.dev() != self.device {
                            return fail("STATIC_SCOPE_DEVICE_BOUNDARY");
                        }
                    }
                    reject_hardlink(&m)?;
                }
                Ok(_) => return fail("STATIC_SCOPE_UNSAFE_ASSET_PATH"),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
                Err(e) => return Err(e.into()),
            }
        }
        Ok(())
    }

    fn encoded_prefix(&self) -> String {
        let mut exact = String::new();
        for b in self.route.bytes() {
            if b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'_' | b'.' | b'~') {
                exact.push(b as char);
            } else {
                use std::fmt::Write as _;
                write!(&mut exact, "%{b:02X}").expect("writing to an owned string cannot fail");
            }
        }
        exact.push('/');
        exact
    }

    pub(super) fn staging(&self, root: &Path) -> R<PathBuf> {
        Ok(root.join(logical_path(&self.route)?))
    }

    /// The browser sees the original public prefix, with *no* files beside it.
    /// Only the checked snapshot exists underneath the final mount directory.
    pub(super) fn check_staging_mount(&self, root: &Path) -> R<()> {
        let mut current = root.to_path_buf();
        directory(&current)?;
        let mount = logical_path(&self.route)?;
        for name in &mount {
            let mut rows = fs::read_dir(&current)?;
            let child = rows.next().ok_or("STATIC_SCOPE_MOUNT_MISSING")??;
            if child.file_name().as_os_str() != name
                || rows.next().is_some()
                || !child.file_type()?.is_dir()
            {
                return fail("STATIC_SCOPE_MOUNT_CONTAINS_UNAUTHORIZED_ENTRIES");
            }
            current.push(name);
        }
        Ok(())
    }

    pub(super) fn browser_contract(&self, original: &Value) -> R<Value> {
        let mut contract = original.clone();
        let browser_entry = self.encoded_prefix();
        let route = contract
            .as_object_mut()
            .ok_or("INVALID_LOCAL_TEST_PLAN")?
            .entry("route")
            .or_insert_with(|| Value::String(browser_entry));
        let path = route.as_str().ok_or("INVALID_LOCAL_ROUTE_OR_STATE")?;
        self.validate_browser_route(path)?;
        if let Some(steps) = contract["steps"].as_array() {
            for step in steps {
                if step["action"] == "expectURL" {
                    self.validate_browser_route(
                        step["value"]
                            .as_str()
                            .ok_or("INVALID_LOCAL_ROUTE_OR_STATE")?,
                    )?;
                }
            }
        }
        Ok(contract)
    }

    fn validate_browser_route(&self, raw: &str) -> R<()> {
        if raw.len() > 750 || !raw.starts_with('/') || raw.starts_with("//") {
            return open(tr(
                "il piano di verifica deve nominare la route originale nello scope",
                "the test plan must name the original route in the scope",
            ));
        }
        let decoded = super::assets::decode_path(raw.split(['?', '#']).next().unwrap_or(""))?;
        let relative = self.relative_ref(raw, &decoded)?;
        if !relative.trim_end_matches('/').is_empty()
            && !relative.trim_end_matches('/').split('/').all(safe_name)
        {
            return open(tr(
                "la route del piano esce dall'ambito o non è canonica",
                "the plan's route leaves the scope or is not canonical",
            ));
        }
        Ok(())
    }
}

pub(super) fn from_config(root: &Path, config: &Value) -> R<Option<Scope>> {
    let Some(value) = config.get("scope_binding") else {
        return Ok(None);
    };
    let scope: Scope = serde_json::from_value(value.clone())?;
    scope.assert_bound(root)?;
    Ok(Some(scope))
}

pub(super) fn matches_request(root: &Path, request: Option<&Scope>, config: &Value) -> R<()> {
    let bound = from_config(root, config)?;
    if bound.as_ref() != request {
        return fail(tr(
            "STATIC_SCOPE_SELECTION_MISMATCH: ripeti lo stesso --project e --scope",
            "STATIC_SCOPE_SELECTION_MISMATCH: repeat the same --project and --scope",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn bind_parent_and_route_and_reject_substitute_directory() {
        let temp = tempfile::Builder::new()
            .prefix("dh-scope-test-")
            .tempdir()
            .unwrap();
        let parent = temp
            .path()
            .canonicalize()
            .unwrap()
            .join("Studio È con spazi");
        let catalog = parent.join("Catalogo È");
        fs::create_dir_all(&catalog).unwrap();
        fs::write(catalog.join("index.html"), b"<h1>Autorizzata</h1>").unwrap();
        let saved = Scope::enter(&parent, "/Catalogo È").unwrap();
        let v = json!({"scope_binding": saved});
        assert_eq!(
            saved.browser_contract(&json!({"steps":[]})).unwrap()["route"],
            "/Catalogo%20%C3%88/"
        );
        assert!(
            saved
                .browser_contract(&json!({"route":"/", "steps":[]}))
                .unwrap_err()
                .to_string()
                .contains("STATIC_SCOPE_OPEN")
        );
        assert!(
            saved
                .browser_contract(&json!({"route":"/Catalogo%20%C3%88/../altro", "steps":[]}))
                .is_err()
        );
        assert!(
            saved
                .relative_ref("/Catalogo%20%C3%88//file.css", "/Catalogo È//file.css")
                .is_err()
        );
        assert_eq!(saved.local_root().unwrap(), catalog);
        assert!(matches_request(&catalog, None, &v).is_err());
        assert!(matches_request(&catalog, Some(&saved), &v).is_ok());
        assert!(Scope::enter(&parent, "/Catalogo È/../catalogo").is_err());
        assert!(Scope::enter(&parent, "/.git").is_err());
        assert!(
            saved
                .check_output_outside_parent(&parent.join("mai-creato/out"))
                .is_err()
        );
        assert!(!parent.join("mai-creato").exists());
        assert!(
            saved
                .check_output_outside_parent(&temp.path().join("esterno/out"))
                .is_ok()
        );

        #[cfg(unix)]
        {
            fs::rename(&catalog, parent.join("Archivio rinominato")).unwrap();
            fs::create_dir(&catalog).unwrap();
            fs::write(catalog.join("index.html"), b"<h1>Autorizzata</h1>").unwrap();
            assert!(matches_request(&catalog, Some(&saved), &v).is_err());
        }
    }

    #[test]
    fn mount_has_no_other_routes_or_symlinks() {
        let temp = tempfile::Builder::new()
            .prefix("dh-scope-test-")
            .tempdir()
            .unwrap();
        let p = temp.path().canonicalize().unwrap();
        fs::create_dir_all(p.join("owner/catalogo/edizione")).unwrap();
        fs::write(p.join("owner/catalogo/edizione/index.html"), "fixture").unwrap();
        let scope = Scope::enter(&p.join("owner"), "/catalogo/edizione").unwrap();
        let mount = p.join("preview");
        let leaf = scope.staging(&mount).unwrap();
        fs::create_dir_all(&leaf).unwrap();
        fs::write(leaf.join("index.html"), "only the authorized snapshot").unwrap();
        assert!(scope.check_staging_mount(&mount).is_ok());
        fs::write(mount.join("index.html"), "route outside scope").unwrap();
        assert!(scope.check_staging_mount(&mount).is_err());

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(p.join("owner/catalogo"), p.join("owner/alias")).unwrap();
            assert!(Scope::enter(&p.join("owner"), "/alias/edizione").is_err());
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn real_apply_and_undo_remain_in_scoped_directory() {
        use design_harness_core::{
            Assessment, CandidateIdentity, Check, CheckState, DesignGates, Mode, Phase, Profile,
            Verdict, digest,
        };
        use design_harness_store::Store;
        use std::collections::{BTreeMap, BTreeSet};

        let temp = tempfile::Builder::new()
            .prefix("dh-scope-test-")
            .tempdir()
            .unwrap();
        let p = temp.path().canonicalize().unwrap();
        let project = p.join("Studio È");
        let catalog = project.join("catalogo");
        for dir in [catalog.clone(), project.join("sibling")] {
            fs::create_dir_all(dir).unwrap();
        }
        let entry = b"<h1>Catalogo prima</h1>";
        let proposed = b"<h1>Catalogo dopo</h1>";
        let unchanged = [
            (project.join("index.html"), b"parent sentinel".as_slice()),
            (
                project.join("sibling/index.html"),
                b"sibling sentinel".as_slice(),
            ),
            (catalog.join("stile.css"), b"body{color:#222}".as_slice()),
        ];
        for (file, bytes) in &unchanged {
            fs::write(file, bytes).unwrap();
        }
        fs::write(catalog.join("index.html"), entry).unwrap();
        let scope = Scope::enter(&project, "/catalogo").unwrap();
        let root = scope.local_root().unwrap();
        let config = json!({"scope_binding": scope, "scope": "/catalogo"});
        let mut store = Store::open(&p.join("data"), &root).unwrap();
        let session = store.add_session("Fixture di scrittura locale").unwrap();
        let run = store
            .create_run(
                &session,
                Mode::Redesign,
                Profile::Fast,
                &digest(b"fixture scoped writes"),
                &config,
            )
            .unwrap();
        let baseline = BTreeMap::from([
            ("index.html".into(), Some(entry.to_vec())),
            ("stile.css".into(), Some(unchanged[2].1.to_vec())),
        ]);
        store
            .proposed_snapshot(&run, "baseline", &baseline)
            .unwrap();
        store
            .replace_entry(&run, "baseline", "snapshot-proposal", proposed)
            .unwrap();
        store
            .candidate(&run, "proposal", None, "snapshot-proposal", None)
            .unwrap();

        // Typed synthetic gate receipts establish a known input for the *disk* control.
        // The scope-browser integration separately runs real product/Chromium verification.
        for phase in [
            Phase::Brief,
            Phase::Research,
            Phase::Concepts,
            Phase::Prototypes,
            Phase::Arena,
            Phase::Implement,
            Phase::Capture,
            Phase::Critique,
            Phase::Decide,
            Phase::Finalize,
            Phase::Report,
        ] {
            store.transition(&run, phase).unwrap();
        }
        let receipts: Vec<_> = ["check", "source", "review", "comparison", "verification"]
            .into_iter()
            .map(|name| {
                store
                    .put_artifact(
                        &run,
                        name,
                        "text/plain",
                        format!("synthetic: {name}").as_bytes(),
                    )
                    .unwrap();
                store
                    .bind_evidence(&run, "proposal", name, "/catalogo/", "ready", "390x844")
                    .unwrap()
            })
            .collect();
        let verdict = store
            .finalize_assessment(&Assessment {
                candidate: CandidateIdentity {
                    run_id: run.clone(),
                    candidate_id: "proposal".into(),
                    snapshot: digest(&store.artifact(&run, "snapshot-proposal").unwrap()),
                },
                required: BTreeSet::from(["same-scope".into()]),
                checks: vec![Check {
                    id: "same-scope".into(),
                    result: CheckState::Passed,
                    proof: Some(receipts[0].clone()),
                }],
                regressions: vec![],
                gates: DesignGates {
                    reviewed_sources: Some(receipts[1].clone()),
                    distinct_concepts: 2,
                    independent_review: Some(receipts[2].clone()),
                    decisive_comparison: Some(receipts[3].clone()),
                    technical_verification: Some(receipts[4].clone()),
                    ..Default::default()
                },
            })
            .unwrap();
        assert_eq!(verdict.verdict, Verdict::Pass);

        matches_request(&root, Some(&scope), &store.run(&run).unwrap().config).unwrap();
        let allowed = BTreeSet::from(["index.html".into()]);
        let applied = store.apply(&run, "baseline", &allowed).unwrap();
        assert_eq!(fs::read(catalog.join("index.html")).unwrap(), proposed);
        for (file, bytes) in &unchanged {
            assert_eq!(fs::read(file).unwrap(), *bytes);
        }
        let restored = store
            .restore_snapshot(&run, &applied.journal, &allowed)
            .unwrap();
        assert!(!restored.journal.is_empty());
        assert_eq!(fs::read(catalog.join("index.html")).unwrap(), entry);
        for (file, bytes) in &unchanged {
            assert_eq!(fs::read(file).unwrap(), *bytes);
        }
    }
}
