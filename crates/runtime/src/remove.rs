//! Removing one work for good: all this program keeps about it, nothing else.
//! A folder the person named and the sites already exported are never touched.
use super::*;
use std::time::Duration;

/// Another process may be reading for a moment: about eight seconds of patience.
const TURNS: u32 = 200;
const TURN: Duration = Duration::from_millis(40);

/// Nobody holds this lock. A missing file was never locked.
fn idle(lock: &Path) -> R<bool> {
    match fs::OpenOptions::new().read(true).write(true).open(lock) {
        Ok(file) => Ok(file.try_lock().is_ok()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e.into()),
    }
}

fn names(dir: &Path) -> R<Vec<String>> {
    match fs::read_dir(dir) {
        Ok(rows) => rows
            .map(|row| Ok(row?.file_name().to_string_lossy().into_owned()))
            .collect(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(e.into()),
    }
}

pub(super) fn project(key: &str) -> R<Value> {
    // Out of the list first, so nothing new can start on it.
    let (at, row) = registry(|rows| {
        let at = rows
            .iter()
            .position(|v| v["id"] == key)
            .ok_or("UNKNOWN_PROJECT")?;
        Ok(((at, rows.remove(at)), true))
    })?;
    let bin = home()?.join("removed");
    if let Err(e) = set_aside(key, &row, &bin) {
        registry(|rows| {
            rows.insert(at.min(rows.len()), row);
            Ok(((), true))
        })?;
        return Err(e);
    }
    // Also what an earlier removal could not finish.
    let complete = (0..TURNS).any(|n| {
        if n > 0 {
            std::thread::sleep(TURN);
        }
        fs::remove_dir_all(&bin).is_ok()
    });
    Ok(json!({"complete":complete}))
}

/// Move every folder of the work out of use, or none: a half-removed work
/// would keep the window from opening.
fn set_aside(key: &str, row: &Value, bin: &Path) -> R<()> {
    let home = home()?;
    let path = text(row, "path")?;
    let (vault, ui) = (
        home.join("vaults").join(digest(path.as_bytes())),
        home.join("ui").join(key),
    );
    let mut folders = vec![vault.clone(), ui.clone()];
    for name in names(&ui)? {
        let work = name
            .strip_prefix("exploration-")
            .and_then(|v| v.strip_suffix(".lock"));
        if let Some(session) = work.filter(|v| design_harness_core::valid_id(v)) {
            if !idle(&ui.join(&name))? {
                return fail("WORK_STILL_RUNNING");
            }
            folders.push(home.join("gallery").join(session));
        }
    }
    for run in names(&ui.join("jobs"))? {
        if !idle(&ui.join("jobs").join(run).join("job.lock"))? {
            return fail("WORK_STILL_RUNNING");
        }
    }
    // Only a folder this program made for the work.
    let root = PathBuf::from(path);
    if root.parent() == Some(home.join("managed").as_path()) {
        folders.push(root);
    }
    let bin = bin.join(uuid::Uuid::new_v4().simple().to_string());
    private(&bin)?;
    let mut moved: Vec<(PathBuf, PathBuf)> = vec![];
    for (n, from) in folders.into_iter().enumerate() {
        let to = bin.join(n.to_string());
        let mut turn = 0;
        let done = loop {
            // Windows refuses to move a folder in use; elsewhere only the lock tells.
            let step = match idle(&vault.join("writer.lock")) {
                Ok(true) => fs::rename(&from, &to),
                _ => Err(std::io::ErrorKind::WouldBlock.into()),
            };
            turn += 1;
            match step {
                // Never made, for instance a gallery only the terminal writes.
                Err(_) if !from.try_exists()? => break true,
                Err(_) if turn < TURNS => std::thread::sleep(TURN),
                Err(_) => break false,
                Ok(()) => {
                    moved.push((from, to));
                    break true;
                }
            }
        };
        if !done {
            for (from, to) in moved.iter().rev() {
                fs::rename(to, from)?;
            }
            return fail("PROJECT_BUSY");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST: &str = "remove::tests::a_removed_work_leaves_nothing_and_its_neighbours_stay";

    #[test]
    fn a_removed_work_leaves_nothing_and_its_neighbours_stay() {
        // The data folder comes from the environment: a process of its own.
        if std::env::var_os("HARNESS_REMOVE_CHILD").is_none() {
            let home = tempfile::tempdir().unwrap();
            let status = std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--exact", TEST, "--nocapture"])
                .env("DESIGN_HARNESS_HOME", home.path().join("data"))
                .env("HARNESS_REMOVE_CHILD", home.path())
                .status()
                .unwrap();
            assert!(status.success());
            return;
        }
        let own = PathBuf::from(std::env::var_os("HARNESS_REMOVE_CHILD").unwrap()).join("mine");
        fs::create_dir(&own).unwrap();
        fs::write(own.join("index.html"), "mine").unwrap();
        let home = home().unwrap();
        let make = |name: &str, path: Option<&Path>| {
            let p = register(name, path).unwrap();
            let sid = p.store().unwrap().add_session(name).unwrap();
            put(&p.meta().unwrap().join("settings.json"), &json!({})).unwrap();
            fs::write(
                p.meta().unwrap().join(format!("exploration-{sid}.lock")),
                "",
            )
            .unwrap();
            private(&home.join("gallery").join(&sid)).unwrap();
            (p, sid)
        };
        let ((a, a_sid), (b, b_sid), (c, _)) = (
            make("a", None),
            make("b", None),
            make("c", Some(own.as_path())),
        );
        let ask = |input: Value| app::dispatch("project.delete", &input);
        let gone = |key: &str| ask(json!({"project_id":key,"confirm":true}));
        let count = |dir: &str| names(&home.join(dir)).unwrap().len();
        let error = |r: R<Value>| r.unwrap_err().to_string();

        assert_eq!(error(ask(json!({"project_id":a.key}))), "CONFIRM_REQUIRED");
        assert_eq!(error(gone("missing")), "UNKNOWN_PROJECT");
        // A work in progress is refused and stays exactly where it was.
        let lease = a.meta().unwrap().join(format!("exploration-{a_sid}.lock"));
        let held = fs::File::options().write(true).open(lease).unwrap();
        held.lock().unwrap();
        assert_eq!(error(gone(&a.key)), "WORK_STILL_RUNNING");
        drop(held);
        // So is one whose archive another process keeps open.
        let store = a.store().unwrap();
        assert_eq!(error(gone(&a.key)), "PROJECT_BUSY");
        drop(store);
        assert_eq!(a.store().unwrap().sessions().unwrap()[0].id, a_sid);
        let order = registry(|rows| Ok((rows.clone(), false))).unwrap();
        assert_eq!(order[0]["id"], a.key.as_str());

        assert_eq!(gone(&a.key).unwrap()["complete"], true);
        assert_eq!(error(gone(&a.key)), "UNKNOWN_PROJECT");
        assert!(!a.root.exists() && !home.join("gallery").join(&a_sid).exists());
        assert_eq!((count("vaults"), count("ui"), count("managed")), (2, 2, 1));
        assert!(!home.join("removed").exists());
        assert_eq!(b.store().unwrap().sessions().unwrap()[0].id, b_sid);
        assert!(home.join("gallery").join(&b_sid).exists());

        // The person's own folder is not ours to delete.
        assert_eq!(gone(&c.key).unwrap()["complete"], true);
        assert_eq!(fs::read(own.join("index.html")).unwrap(), b"mine");
        assert_eq!((count("vaults"), count("ui")), (1, 1));
    }
}
