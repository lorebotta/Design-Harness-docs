//! The local coordinator is the sole authority for permissions, persistence and verdicts.
mod app;
mod assets;
mod board_render;
mod browser;
mod cli;
mod client_memory;
mod doctor;
mod export;
mod flow_contract;
mod fonts;
mod library;
mod remove;
mod scope;
mod site;
mod studio;
mod workflow;
pub use cli::run_cli;
use design_harness_core::{digest, english, speak_english, tr};
use design_harness_store::Store;
use serde_json::{Value, json};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
pub type R<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
fn fail<T>(s: &str) -> R<T> {
    Err(s.to_string().into())
}
fn text<'a>(v: &'a Value, k: &str) -> R<&'a str> {
    v.get(k)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= 16384)
        .ok_or_else(|| format!("INVALID_{k}").into())
}
fn id<'a>(v: &'a Value, k: &str) -> R<&'a str> {
    let s = text(v, k)?;
    if !design_harness_core::valid_id(s) {
        return fail("INVALID_ID");
    }
    Ok(s)
}
fn private(p: &Path) -> R<()> {
    fs::create_dir_all(p)?;
    if !fs::symlink_metadata(p)?.is_dir() {
        return fail("INVALID_PRIVATE_DIRECTORY");
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(p, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}
fn bounded(p: &Path, cap: usize) -> R<Vec<u8>> {
    let m = fs::symlink_metadata(p)?;
    if !m.is_file() || m.len() > cap as u64 {
        return fail("FILE_UNSAFE_OR_TOO_LARGE");
    }
    let mut b = vec![];
    fs::File::open(p)?
        .take(cap as u64 + 1)
        .read_to_end(&mut b)?;
    if b.len() > cap {
        return fail("FILE_TOO_LARGE");
    }
    Ok(b)
}
fn atomic(p: &Path, buf: &[u8]) -> R<()> {
    let parent = p.parent().ok_or("NO_PARENT")?;
    private(parent)?;
    if p.exists() && !fs::symlink_metadata(p)?.is_file() {
        return fail("NOT_REGULAR_FILE");
    }
    let mut t = tempfile::NamedTempFile::new_in(parent)?;
    t.write_all(buf)?;
    t.as_file().sync_all()?;
    t.persist(p)?;
    #[cfg(unix)]
    fs::File::open(parent)?.sync_all()?;
    Ok(())
}
fn put(p: &Path, v: &Value) -> R<()> {
    atomic(p, &serde_json::to_vec(v)?)
}
fn get(p: &Path) -> R<Value> {
    Ok(serde_json::from_slice(&bounded(p, 16 * 1024 * 1024)?)?)
}

fn home_path() -> R<PathBuf> {
    let p = if let Some(h) = std::env::var_os("DESIGN_HARNESS_HOME") {
        PathBuf::from(h)
    } else if let Some(h) = std::env::var_os("XDG_DATA_HOME") {
        PathBuf::from(h).join("design-harness")
    } else if cfg!(windows) {
        PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("HOME_MISSING")?).join("DesignHarness")
    } else {
        PathBuf::from(std::env::var_os("HOME").ok_or("HOME_MISSING")?).join(
            if cfg!(target_os = "macos") {
                "Library/Application Support/DesignHarness"
            } else {
                ".local/share/design-harness"
            },
        )
    };
    if !p.is_absolute() {
        return fail("ABSOLUTE_HOME_REQUIRED");
    }
    Ok(p)
}
/// What the person chose, or the language of their computer; English when it is neither.
fn language() -> &'static str {
    let known = |v: &str| match v.trim() {
        "it" => Some("it"),
        "en" => Some("en"),
        _ => None,
    };
    let asked = std::env::var("DESIGN_HARNESS_LANG").ok();
    let saved = || {
        let file = home_path().ok()?.join("language");
        String::from_utf8(bounded(&file, 8).ok()?).ok()
    };
    asked
        .as_deref()
        .and_then(known)
        .or_else(|| known(&saved()?))
        .unwrap_or(if italian_computer() { "it" } else { "en" })
}
#[cfg(windows)]
fn italian_computer() -> bool {
    const ITALIAN: u16 = 0x10;
    // SAFETY: takes no argument and only returns the identifier of a language.
    let id = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
    id & 0x3ff == ITALIAN
}
#[cfg(not(windows))]
fn italian_computer() -> bool {
    ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|k| std::env::var(k).ok())
        .find(|v| !v.is_empty())
        .is_some_and(|v| v.starts_with("it"))
}
fn home() -> R<PathBuf> {
    let path = home_path()?;
    private(&path)?;
    Ok(path.canonicalize()?)
}
fn resources() -> R<PathBuf> {
    let mut candidates = vec![];
    if let Some(s) = std::env::var_os("DESIGN_HARNESS_RESOURCES") {
        candidates.push(PathBuf::from(s))
    }
    if let Ok(exe) = std::env::current_exe()
        && let Some(parent) = exe.parent()
    {
        candidates.push(parent.join("../share/design-harness"));
        candidates.push(parent.join("../resources"));
    }
    // A packaged binary must not retain or read from the build machine's checkout.
    #[cfg(debug_assertions)]
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."));
    candidates
        .into_iter()
        .find(|p| p.join("knowledge/manifest.json").is_file())
        .ok_or_else(|| "RESOURCES_MISSING".into())
}
#[derive(Clone)]
struct Project {
    root: PathBuf,
    key: String,
}
impl Project {
    fn store(&self) -> R<Store> {
        let data = home()?.join("vaults");
        // Work, window and terminal share one lock: on a slow disk a turn takes seconds.
        const TURNS: u32 = 200;
        for n in 1..=TURNS {
            match Store::open(&data, &self.root) {
                Ok(s) if s.project_id() == self.key => return Ok(s),
                Ok(_) => return fail("PROJECT_IDENTITY_CHANGED"),
                Err(e) if n < TURNS && e.to_string() == "PROJECT_BUSY" => {
                    std::thread::sleep(std::time::Duration::from_millis(40))
                }
                Err(e) => return Err(e.into()),
            }
        }
        fail("PROJECT_BUSY")
    }
    fn meta(&self) -> R<PathBuf> {
        let p = home()?.join("ui").join(&self.key);
        private(&p)?;
        Ok(p)
    }
    fn job(&self, id: &str) -> R<PathBuf> {
        if !design_harness_core::valid_id(id) {
            return fail("INVALID_RUN_ID");
        }
        let p = self.meta()?.join("jobs").join(id);
        private(&p)?;
        Ok(p)
    }
    fn settings(&self) -> R<Value> {
        let p = self.meta()?.join("settings.json");
        if !p.exists() {
            return Ok(
                json!({"provider":"ollama","model":"","profile":"studio","offline":true,"allow_remote":false}),
            );
        }
        get(&p)
    }
}
fn registry<F, T>(f: F) -> R<T>
where
    F: FnOnce(&mut Vec<Value>) -> R<(T, bool)>,
{
    let h = home()?;
    let lock_path = h.join("registry.lock");
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(lock_path)?;
    lock.lock()?;
    let p = h.join("projects.json");
    let mut rows: Vec<Value> = if p.exists() {
        serde_json::from_slice(&bounded(&p, 1024 * 1024)?)?
    } else {
        vec![]
    };
    let (ret, changed) = f(&mut rows)?;
    if changed {
        put(&p, &json!(rows))?;
    }
    Ok(ret)
}
fn project(k: &str) -> R<Project> {
    if !design_harness_core::valid_id(k) {
        return fail("INVALID_PROJECT_ID");
    }
    registry(|rows| {
        let v = rows
            .iter()
            .find(|v| v["id"] == k)
            .ok_or("UNKNOWN_PROJECT")?;
        let root = PathBuf::from(text(v, "path")?);
        if root.canonicalize()? != root {
            return fail("PROJECT_PATH_CHANGED");
        }
        Ok((
            Project {
                root,
                key: k.into(),
            },
            false,
        ))
    })
}
fn register(name: &str, path: Option<&Path>) -> R<Project> {
    if name.trim().is_empty() || name.len() > 160 {
        return fail("INVALID_PROJECT_NAME");
    }
    let root = match path {
        Some(p) => {
            if !p.is_dir() {
                return fail("SELECT_EXISTING_DIRECTORY");
            }
            p.canonicalize()?
        }
        None => {
            let base = home()?.join("managed");
            private(&base)?;
            let p = base.join(uuid::Uuid::new_v4().simple().to_string());
            private(&p)?;
            p
        }
    };
    let store = Store::open(&home()?.join("vaults"), &root)?;
    let key = store.project_id().to_string();
    let p = Project {
        root: root.clone(),
        key: key.clone(),
    };
    registry(|r| {
        if r.iter().any(|v| v["id"] == key) {
            return Ok(((), false));
        }
        r.push(json!({"id":key,"name":name,"path":root}));
        Ok(((), true))
    })?;
    Ok(p)
}
