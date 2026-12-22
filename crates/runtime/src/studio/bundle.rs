//! Portable Studio v1 export: exact static bytes, no vault, provider or original-project reads.
use super::*;
use design_harness_store::Snapshot;

// Native export authority is exercised only by Rust semantic tests for now.
#[cfg(test)]
mod authority;

const RECEIPT: &str = "studio-bundle.json";

fn package(s: &Store, snapshot: &Snapshot) -> R<(BTreeMap<String, Vec<u8>>, Value)> {
    let mut files = BTreeMap::new();
    let mut entries = BTreeMap::new();
    let mut notices = BTreeMap::new();
    for (name, hash) in &snapshot.files {
        let hash = hash.as_deref().ok_or("SNAPSHOT_INCOMPLETE")?;
        let kind = match name.as_str() {
            "index.html" => "html",
            assets::STUDIO_STYLESHEET => "stylesheet",
            name if name.ends_with(".ttf") => "font",
            _ => return fail("STUDIO_EXPORT_UNATTESTED_ASSET"),
        };
        let licence = if kind == "font" {
            let (notice, text) = fonts::redistribution_notice(name, hash)?;
            notices.insert(notice.to_owned(), text);
            Some(notice)
        } else {
            None
        };
        let bytes = s.read_blob(hash)?;
        let record = json!({"role":kind,"sha256":hash,"bytes":bytes.len()});
        let record = if let Some(notice) = licence {
            let mut r = record;
            r["license"] = json!("OFL-1.1");
            r["notice"] = json!(notice);
            r
        } else {
            record
        };
        entries.insert(name.clone(), record);
        files.insert(name.clone(), bytes);
    }
    let html = std::str::from_utf8(files.get("index.html").ok_or("STATIC_ENTRY_MISSING")?)?;
    let css = files
        .get(assets::STUDIO_STYLESHEET)
        .map(|body| std::str::from_utf8(body))
        .transpose()?;
    let dependencies = assets::portable_studio_dependencies(html, css)?;
    let fonts: std::collections::BTreeSet<_> = entries
        .iter()
        .filter(|(_, row)| row["role"] == "font")
        .map(|(name, _)| name.clone())
        .collect();
    require(dependencies == fonts, "STUDIO_EXPORT_DEPENDENCIES_MISMATCH")?;
    for (name, text) in notices {
        entries.insert(
            name.clone(),
            json!({"role":"license-notice","sha256":digest(text),"bytes":text.len()}),
        );
        files.insert(name, text.to_vec());
    }
    let receipt = json!({"format":"design-harness/studio-bundle/1","entry":"index.html",
        "manifest_sha256":digest(&serde_json::to_vec(&entries)?),"files":entries});
    Ok((files, receipt))
}

pub(super) fn export(s: &Store, path: &Path, snapshot: &Snapshot) -> R<Value> {
    #[cfg(target_os = "linux")]
    {
        require(
            path.is_absolute()
                && !path
                    .components()
                    .any(|c| matches!(c, std::path::Component::ParentDir)),
            "STUDIO_EXPORT_ABSOLUTE_NEW_PATH_REQUIRED",
        )?;
        require(
            !path.starts_with(s.project_root()) && !path.starts_with(home()?),
            "STUDIO_EXPORT_OUTSIDE_PROJECT_REQUIRED",
        )?;
        let (files, receipt) = package(s, snapshot)?;
        linux::publish(path, &files, &receipt)?;
        Ok(receipt)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (s, path, snapshot, package, RECEIPT);
        fail(EXPORT_PLATFORM_NOT_QUALIFIED)
    }
}

// Use an OS-enforced non-replacing rename, never an existence check followed by
// clobbering rename. Existing caller-selected directories are not modified.
#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use std::{
        ffi::CString,
        fs::File,
        os::fd::{AsRawFd, FromRawFd},
        os::unix::{
            ffi::OsStrExt,
            fs::{MetadataExt, OpenOptionsExt, PermissionsExt},
        },
        path::Component,
    };

    fn parent(path: &Path) -> R<File> {
        let mut file = fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
            .open("/")?;
        for component in path.components() {
            let name = match component {
                Component::RootDir => continue,
                Component::Normal(name) => CString::new(name.as_bytes())?,
                _ => return fail("STUDIO_EXPORT_UNSAFE_PARENT"),
            };
            // SAFETY: name is NUL-terminated and the current parent handle stays live.
            let descriptor = unsafe {
                libc::openat(
                    file.as_raw_fd(),
                    name.as_ptr(),
                    libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                )
            };
            if descriptor < 0 {
                return fail("STUDIO_EXPORT_UNSAFE_PARENT");
            }
            // SAFETY: openat returned a new owned descriptor.
            file = unsafe { File::from_raw_fd(descriptor) };
        }
        let m = file.metadata()?;
        // Do not stage a private bundle in a group/other-accessible parent.
        require(
            m.mode() & 0o077 == 0 && m.uid() == unsafe { libc::geteuid() },
            "STUDIO_EXPORT_PRIVATE_PARENT_REQUIRED",
        )?;
        Ok(file)
    }

    pub(super) fn publish(
        path: &Path,
        files: &BTreeMap<String, Vec<u8>>,
        receipt: &Value,
    ) -> R<()> {
        let name = path.file_name().ok_or("STUDIO_EXPORT_NAME_REQUIRED")?;
        let name = name.to_str().ok_or("STUDIO_EXPORT_NAME_REQUIRED")?;
        require(
            !name.starts_with('.')
                && !name.ends_with(['.', ' '])
                && name.len() <= 120
                && name
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | ' ')),
            "STUDIO_EXPORT_NAME_REQUIRED",
        )?;
        let name = CString::new(name)?;
        let parent = parent(path.parent().ok_or("STUDIO_EXPORT_UNSAFE_PARENT")?)?;
        let fd = parent.as_raw_fd();
        // Pin the reviewed parent through all operations, including staging cleanup.
        let proc = PathBuf::from(format!("/proc/self/fd/{fd}"));
        let stage = tempfile::Builder::new()
            .prefix(".studio-bundle-")
            .permissions(fs::Permissions::from_mode(0o700))
            .tempdir_in(&proc)?;
        for (filename, bytes) in files {
            write(stage.path().join(filename), bytes)?;
        }
        write(
            stage.path().join(RECEIPT),
            &serde_json::to_vec_pretty(receipt)?,
        )?;
        verify_staging(stage.path(), files, receipt)?;
        File::open(stage.path())?.sync_all()?;
        let from = CString::new(
            stage
                .path()
                .file_name()
                .ok_or("STUDIO_EXPORT_STAGE")?
                .as_bytes(),
        )?;
        // SAFETY: pinned parent and NUL-terminated local leaf names; no provider/network.
        let status = unsafe {
            libc::syscall(
                libc::SYS_renameat2,
                fd,
                from.as_ptr(),
                fd,
                name.as_ptr(),
                libc::RENAME_NOREPLACE,
            )
        };
        if status != 0 {
            let e = std::io::Error::last_os_error();
            return match e.raw_os_error() {
                Some(libc::EEXIST | libc::ENOTEMPTY) => fail("STUDIO_EXPORT_DESTINATION_EXISTS"),
                _ => fail("STUDIO_EXPORT_ATOMIC_PUBLISH_UNAVAILABLE"),
            };
        }
        let _published_stage_path = stage.keep();
        // The bundle is already visible if filesystem synchronization fails.
        parent
            .sync_all()
            .map_err(|_| "STUDIO_EXPORT_DURABILITY_UNCONFIRMED")?;
        Ok(())
    }

    // Internal only. Called on the freshly created private staging directory,
    // never on an externally supplied path, bundle or receipt.
    pub(super) fn verify_staging(
        dir: &Path,
        files: &BTreeMap<String, Vec<u8>>,
        receipt: &Value,
    ) -> R<()> {
        fn exact(path: &Path, expected: &[u8]) -> R<()> {
            let file = fs::OpenOptions::new()
                .read(true)
                .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
                .open(path)
                .map_err(|_| "STUDIO_EXPORT_READBACK_CHANGED")?;
            let metadata = file.metadata()?;
            require(
                metadata.is_file() && metadata.len() == expected.len() as u64,
                "STUDIO_EXPORT_READBACK_CHANGED",
            )?;
            let mut observed = vec![];
            file.take(expected.len() as u64 + 1)
                .read_to_end(&mut observed)?;
            require(observed == expected, "STUDIO_EXPORT_READBACK_CHANGED")
        }
        let mut count = 0;
        for entry in fs::read_dir(dir)? {
            count += 1;
            let name = entry?.file_name();
            require(
                count <= files.len() + 1
                    && (name == RECEIPT || name.to_str().is_some_and(|n| files.contains_key(n))),
                "STUDIO_EXPORT_READBACK_CHANGED",
            )?;
        }
        require(count == files.len() + 1, "STUDIO_EXPORT_READBACK_CHANGED")?;
        exact(&dir.join(RECEIPT), &serde_json::to_vec_pretty(receipt)?)?;
        for (name, bytes) in files {
            exact(&dir.join(name), bytes)?;
        }
        Ok(())
    }

    fn write(path: PathBuf, bytes: &[u8]) -> R<()> {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .custom_flags(libc::O_NOFOLLOW)
            .open(path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::{
        os::unix::fs::symlink,
        sync::{Arc, Barrier},
    };
    const HTML: &[u8] = b"<!doctype html><html lang='en'><head><title>Print size</title><link href='styles.css' rel='stylesheet'></head><body><main><h1>Print size</h1></main></body></html>";
    const CSS: &[u8] = b"@font-face { font-family: Lora; src: url('Lora_400Regular.ttf') } body {font-family: Lora,serif}";
    const FONT: &[u8] = include_bytes!("../../../../apps/desktop/public/fonts/Lora_400Regular.ttf");

    #[test]
    fn bundle_denies_unknown_rights_and_requires_exact_portable_dependencies() -> R<()> {
        use design_harness_core::Profile;
        let temp = tempfile::tempdir()?;
        let project = temp.path().join("source");
        fs::create_dir(&project)?;
        let mut s = Store::open(&temp.path().join("vaults"), &project)?;
        let sid = s.add_session("Synthetic personal export")?;
        let run = s.create_run(
            &sid,
            Mode::Verify,
            Profile::Studio,
            &digest(b"synthetic bundle"),
            &json!({}),
        )?;
        let initial = BTreeMap::from([
            ("index.html".to_string(), Some(HTML.to_vec())),
            ("styles.css".to_string(), Some(CSS.to_vec())),
            ("Lora_400Regular.ttf".to_string(), Some(FONT.to_vec())),
        ]);
        let snapshot = s.proposed_snapshot(&run, "safe", &initial)?;
        let (files, receipt) = package(&s, &snapshot)?;
        assert_eq!(files.len(), 4);
        assert_eq!(files["Lora_400Regular.ttf"], FONT);
        assert_eq!(
            receipt["files"]["Lora_400Regular.ttf"]["license"],
            "OFL-1.1"
        );
        assert_eq!(
            receipt["files"]["Lora_400Regular.ttf"]["notice"],
            "Lora-OFL.txt"
        );
        assert_eq!(
            files["Lora-OFL.txt"],
            include_bytes!("../../../../apps/desktop/public/fonts/Lora-OFL.txt")
        );
        assert!(!receipt.to_string().contains(s.project_id()));
        assert!(!receipt.to_string().contains(project.to_str().unwrap()));

        let mut changed = initial.clone();
        changed.insert(
            "unapproved.png".into(),
            Some(b"synthetic bytes only".to_vec()),
        );
        let snapshot = s.proposed_snapshot(&run, "asset", &changed)?;
        assert_eq!(
            package(&s, &snapshot).unwrap_err().to_string(),
            "STUDIO_EXPORT_UNATTESTED_ASSET"
        );
        changed.remove("unapproved.png");
        changed.insert("Lora_400Regular.ttf".into(), Some(b"wrong bytes".to_vec()));
        let snapshot = s.proposed_snapshot(&run, "wrong-font", &changed)?;
        assert_eq!(
            package(&s, &snapshot).unwrap_err().to_string(),
            "STUDIO_EXPORT_UNVERIFIED_FONT"
        );
        changed = initial.clone();
        changed.insert(
            "styles.css".into(),
            Some(b"body { background:url(/Lora_400Regular.ttf) }".to_vec()),
        );
        let snapshot = s.proposed_snapshot(&run, "root-relative", &changed)?;
        assert_eq!(
            package(&s, &snapshot).unwrap_err().to_string(),
            "STUDIO_EXPORT_REFERENCE_NOT_PORTABLE"
        );
        changed.remove("Lora_400Regular.ttf");
        changed.remove("styles.css");
        changed.insert(
            "index.html".into(),
            Some(b"<html lang='en'><title>Legacy</title><main>Legacy</main></html>".to_vec()),
        );
        let legacy = s.proposed_snapshot(&run, "legacy", &changed)?;
        let (legacy, _) = package(&s, &legacy)?;
        assert_eq!(legacy.len(), 1);
        Ok(())
    }

    #[test]
    fn bundle_writer_never_overwrites_or_follows_unsafe_destinations() -> R<()> {
        let temp = tempfile::tempdir()?;
        let private = temp.path();
        crate::private(private)?;
        let output = private.join("Independent site");
        let files = BTreeMap::from([("index.html".to_string(), HTML.to_vec())]);
        let receipt = json!({"fixture":"atomic export test"});
        let gate = Arc::new(Barrier::new(2));
        let outcomes = std::thread::scope(|scope| {
            let f = || {
                gate.wait();
                linux::publish(&output, &files, &receipt).map_err(|e| e.to_string())
            };
            let first = scope.spawn(f);
            let second = scope.spawn(f);
            [first.join().unwrap(), second.join().unwrap()]
        });
        assert_eq!(
            outcomes.iter().filter(|r| r.is_ok()).count(),
            1,
            "{outcomes:?}"
        );
        assert!(outcomes.into_iter().any(|r| {
            r.as_ref()
                .is_err_and(|e| e == "STUDIO_EXPORT_DESTINATION_EXISTS")
        }));
        assert_eq!(fs::read(output.join("index.html"))?, HTML);
        let unsafe_alias = private.join("alias");
        symlink(&output, &unsafe_alias)?;
        assert!(linux::publish(&unsafe_alias.join("No output"), &files, &receipt).is_err());
        assert!(!output.join("No output").exists());
        assert!(linux::publish(&unsafe_alias, &files, &receipt).is_err());
        assert_eq!(fs::read(output.join("index.html"))?, HTML);
        linux::verify_staging(&output, &files, &receipt)?;
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(output.metadata()?.permissions().mode() & 0o777, 0o700);
        let shared = private.join("shared");
        fs::create_dir(&shared)?;
        fs::set_permissions(&shared, fs::Permissions::from_mode(0o755))?;
        assert_eq!(
            linux::publish(&shared.join("No output"), &files, &receipt)
                .unwrap_err()
                .to_string(),
            "STUDIO_EXPORT_PRIVATE_PARENT_REQUIRED"
        );
        assert!(!shared.join("No output").exists());
        fs::write(output.join("index.html"), vec![b'x'; HTML.len()])?;
        assert!(linux::verify_staging(&output, &files, &receipt).is_err());
        fs::write(output.join("index.html"), HTML)?;
        fs::write(output.join("extra.txt"), b"untracked")?;
        assert!(linux::verify_staging(&output, &files, &receipt).is_err());
        fs::remove_file(output.join("extra.txt"))?;
        fs::remove_file(output.join("index.html"))?;
        assert!(linux::verify_staging(&output, &files, &receipt).is_err());
        symlink(output.join(RECEIPT), output.join("index.html"))?;
        assert!(linux::verify_staging(&output, &files, &receipt).is_err());
        Ok(())
    }
}

#[cfg(all(test, target_os = "linux"))]
mod reopen_tests;
