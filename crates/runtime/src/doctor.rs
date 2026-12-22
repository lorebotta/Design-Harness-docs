//! Offline diagnostics. Only the explicit browser smoke test starts a browser; no
//! project source, provider service, paid call, login or account is touched.
use super::{R, app, bounded, browser, digest, fail, get, home, resources, tr};
use design_harness_store::Store;
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

const MIN_STORAGE: u64 = 128 * 1024 * 1024;
const WIDTH: u64 = 390;
const HEIGHT: u64 = 844;
const SYNTHETIC_HTML:&[u8]=br#"<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design Harness diagnostic</title><style>body{color:#172938;background:#f8f6ed;font:18px system-ui;margin:28px}h1{font-size:30px}</style></head><body><main><h1>Local diagnostic</h1><p>Synthetic fixture. No account or network.</p></main></body></html>"#;

fn executable_file(p: &Path) -> bool {
    let Ok(meta) = fs::metadata(p) else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.is_file() && meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        meta.is_file()
    }
}
pub(super) fn executable(path: Option<&std::ffi::OsStr>, name: &str) -> Option<PathBuf> {
    let file = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.into()
    };
    std::env::split_paths(path?)
        .filter(|d| d.is_absolute())
        .map(|d| d.join(&file))
        .find(|f| executable_file(f))
        .and_then(|f| f.canonicalize().ok())
}
fn clients() -> Value {
    use design_harness_providers::{Provider, probe};
    [
        ("codex", Provider::Codex),
        ("claude", Provider::Claude),
        ("ollama", Provider::Ollama),
    ]
    .map(|(id, p)| {
        let found = probe(p);
        json!({"id":id,"available":found.available,"status":found.status,"auth_verified":false,"live_verified":false,"launched":false})
    })
    .into()
}
/// The same facts for a person: what is ready, what is missing, what to do.
fn plain(v: &Value) -> String {
    let mark = |ok: bool| {
        if ok {
            "ok      "
        } else {
            tr("manca   ", "missing ")
        }
    };
    let found: Vec<&str> = v["providers"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["available"] == true)
        .filter_map(|p| match p["id"].as_str()? {
            "codex" => Some("Codex"),
            "claude" => Some("Claude Code"),
            _ => Some("Ollama"),
        })
        .collect();
    let browser = v["browser"]["candidate"]
        .as_str()
        .is_some_and(|c| matches!(c, "override_present" | "pinned_cache_candidate"));
    let ready = v["health"] == "ok" && browser && !found.is_empty();
    let mut out = vec![
        if ready {
            tr("Design Harness è pronto.", "Design Harness is ready.").into()
        } else {
            tr(
                "Design Harness non è ancora pronto.",
                "Design Harness is not ready yet.",
            )
            .to_string()
        },
        String::new(),
        format!(
            "{}{}: {}",
            mark(!found.is_empty()),
            tr("La tua AI", "Your AI"),
            if found.is_empty() {
                tr(
                    "nessuna trovata. Installa Codex o Claude Code e accedi, oppure avvia Ollama.",
                    "none found. Install Codex or Claude Code and sign in, or start Ollama.",
                )
                .into()
            } else {
                format!(
                    "{}. {}",
                    found.join(", "),
                    tr(
                        "L'accesso si controlla alla prima richiesta.",
                        "Its sign-in is checked at the first request."
                    )
                )
            }
        ),
        format!(
            "{}{}{}",
            mark(browser),
            tr("Browser delle verifiche", "Browser for the checks"),
            if browser {
                ""
            } else {
                tr(
                    ": usa design-harness setup browser --download",
                    ": use design-harness setup browser --download",
                )
            }
        ),
        format!(
            "{}Node {}",
            mark(v["node_runtime"]["supported"] == true),
            v["node"].as_str().unwrap_or(tr("non trovato", "not found"))
        ),
        format!(
            "{}{}",
            mark(
                v["resources"]["worker_dependencies"] == true
                    && v["resources"]["catalog_verified"] == true
                    && v["ipc"]["browser_request_schema"] == true
            ),
            tr("File del programma", "Program files")
        ),
        format!(
            "{}{}",
            mark(v["sqlite"] == "ok" && v["storage"]["writable"] == true),
            tr("Archivio dei progetti", "Project archive")
        ),
    ];
    let advice: Vec<&str> = v["recommendations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    if !advice.is_empty() {
        out.push(String::new());
        out.extend(advice.iter().map(|a| format!("- {a}")));
    }
    out.join("\n")
}
fn node_release(cwd: &Path) -> Option<Value> {
    let bin = executable(std::env::var_os("PATH").as_deref(), "node")?;
    let mut cmd = Command::new(bin);
    cmd.arg("-p")
        .arg("JSON.stringify({version:process.version,lts:process.release.lts||null})")
        .current_dir(cwd)
        .env_clear()
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped());
    #[cfg(windows)]
    if let Some(v) = std::env::var_os("SystemRoot") {
        cmd.env("SystemRoot", v);
    }
    let mut child = cmd.spawn().ok()?;
    let mut out = child.stdout.take()?;
    let until = Instant::now() + Duration::from_secs(3);
    loop {
        match child.try_wait() {
            Ok(Some(s)) if s.success() => {
                let mut b = vec![];
                out.by_ref().take(4097).read_to_end(&mut b).ok()?;
                if b.len() > 4096 {
                    return None;
                }
                return serde_json::from_slice(&b).ok();
            }
            Ok(Some(_)) => return None,
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}
fn release_report(info: Option<&Value>) -> Value {
    let version = info
        .and_then(|v| v["version"].as_str())
        .filter(|v| valid_version(v.trim_start_matches('v'), 3));
    let major = version.and_then(|s| {
        s.trim_start_matches('v')
            .split('.')
            .next()?
            .parse::<u16>()
            .ok()
    });
    let lts = info.and_then(|v| v["lts"].as_str()).filter(|s| {
        !s.is_empty()
            && s.len() <= 40
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | ' '))
    });
    let supported = major.is_some_and(|v| (24..27).contains(&v));
    let status = match (version, supported, lts) {
        (None, _, _) => "missing_or_unreadable",
        (_, false, _) => "unsupported",
        (_, true, None) => "supported_non_lts",
        _ => "supported_lts",
    };
    json!({"version":version,"major":major,"lts":lts,"supported":supported,"status":status,"required":">=24 <27","recommendation":tr("Usa una release Node LTS compatibile (24 o 26); una versione diversa può impedire il funzionamento del worker.", "Use a compatible Node LTS release (24 or 26); a different version can stop the worker from running.")})
}
fn valid_version(v: &str, segments: usize) -> bool {
    v.len() <= 40
        && v.split('.').count() == segments
        && v.split('.')
            .all(|c| !c.is_empty() && c.bytes().all(|x| x.is_ascii_digit()))
}
fn writable(p: &Path) -> bool {
    let r = (|| -> R<bool> {
        let mut f = tempfile::NamedTempFile::new_in(p)?;
        let marker = b"design-harness-doctor-only";
        f.write_all(marker)?;
        f.as_file().sync_all()?;
        Ok(bounded(f.path(), 128)? == marker)
    })();
    r.unwrap_or(false)
}
#[cfg(unix)]
fn free_space(path: &Path) -> Option<u64> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let p = CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut stats = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // statvfs only initializes stats on success; f_bavail excludes blocks reserved for root.
    if unsafe { libc::statvfs(p.as_ptr(), stats.as_mut_ptr()) } != 0 {
        return None;
    }
    let s = unsafe { stats.assume_init() };
    let raw = u128::from(s.f_bavail) * u128::from(s.f_frsize);
    if s.f_frsize == 0 {
        return None;
    }
    u64::try_from(raw).ok()
}
#[cfg(windows)]
fn free_space(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            path: *const u16,
            available: *mut u64,
            total: *mut u64,
            free: *mut u64,
        ) -> i32;
    }
    let mut p: Vec<u16> = path.as_os_str().encode_wide().collect();
    if p.contains(&0) {
        return None;
    }
    p.push(0);
    let mut available = 0;
    // The UTF-16 path is NUL-terminated and the writable buffer holds ULARGE_INTEGER.
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            p.as_ptr(),
            &mut available,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    (ok != 0).then_some(available)
}
#[cfg(not(any(unix, windows)))]
fn free_space(_: &Path) -> Option<u64> {
    None
}
fn space_status(available: Option<u64>) -> &'static str {
    match available {
        None => "unverified",
        Some(n) if n < MIN_STORAGE => "low",
        Some(_) => "ok",
    }
}

fn desktop_ipc() -> bool {
    let valid = app::exchange(br#"{"v":1,"id":"doctor-ipc","op":"doctor.unsupported","input":{}}"#);
    let incompatible =
        app::exchange(br#"{"v":99,"id":"doctor-ipc","op":"doctor.unsupported","input":{}}"#);
    let unknown_field = app::exchange(
        br#"{"v":1,"id":"doctor-ipc","op":"doctor.unsupported","input":{},"unknown":true}"#,
    );
    valid["v"] == 1
        && valid["id"] == "doctor-ipc"
        && valid["ok"] == false
        && valid["error"]["code"] == "UNKNOWN_OPERATION"
        && incompatible["v"] == 1
        && incompatible["error"]["code"] == "PROTOCOL_ERROR"
        && unknown_field["ok"] == false
        && unknown_field["error"]["code"] != "UNKNOWN_OPERATION"
}
fn contract(root: &Path, side: &str) -> bool {
    let f = root.join(format!("schemas/v1/browser-worker-{side}.schema.json"));
    let Ok(v) = get(&f) else { return false };
    v["$id"] == format!("urn:design-harness:browser-{side}:1")
        && v["$schema"] == "https://json-schema.org/draft/2020-12/schema"
        && v["oneOf"].as_array().is_some_and(|choices| {
            !choices.is_empty()
                && choices.iter().all(|b| {
                    b["properties"]["v"]["const"] == 1
                        && b["required"]
                            .as_array()
                            .is_some_and(|r| r.iter().any(|x| x == "v"))
                })
        })
}
#[derive(Default)]
struct Worker {
    compiled: bool,
    dependencies: bool,
    playwright: Option<String>,
    axe: Option<String>,
    expected: Option<String>,
    revision: Option<String>,
    dependency_root: Option<PathBuf>,
}
/// Only traverse our exact known layouts. Do not search NODE_PATH, arbitrary
/// ancestors, home directories, globally installed packages, or symlink targets.
fn trusted_manifest(base: &Path, rel: &str) -> Option<Value> {
    let p = base.join(rel);
    (p.canonicalize().ok()? == p)
        .then(|| get(&p).ok())
        .flatten()
}
fn host_node_target() -> Option<(&'static str, &'static str)> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("linux", "x86_64") => Some(("linux", "x64")),
        ("macos", "x86_64") => Some(("darwin", "x64")),
        ("macos", "aarch64") => Some(("darwin", "arm64")),
        ("windows", "x86_64") => Some(("win32", "x64")),
        _ => None,
    }
}
fn absent(p: &Path) -> bool {
    matches!(fs::symlink_metadata(p),Err(e) if e.kind()==std::io::ErrorKind::NotFound)
}
fn package_resources(root: &Path) -> Option<&Path> {
    root.parent()
        .filter(|p| p.file_name().is_some_and(|s| s == "workers"))
        .and_then(Path::parent)
        .filter(|p| p.file_name().is_some_and(|s| s == "resources"))
}
fn is_real_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.is_dir())
}
fn dependency_location(root: &Path, worker: &Value) -> Option<PathBuf> {
    let node_dir = root.join("node_modules");
    if !absent(&root.join("dist/node_modules")) {
        return None;
    }
    let packaged = package_resources(root);
    let chosen = if let Some(resources) = packaged {
        let platform = resources.parent()?;
        let (os, cpu) = host_node_target()?;
        let package = trusted_manifest(platform, "package.json")?;
        if package["name"] != format!("@design-harness-local/{os}-{cpu}")
            || package["version"] != env!("CARGO_PKG_VERSION")
            || package["os"] != json!([os])
            || package["cpu"] != json!([cpu])
            || ["playwright", "axe-core"]
                .into_iter()
                .any(|k| package["dependencies"][k] != worker["dependencies"][k])
        {
            return None;
        }
        // These would shadow the expected bundled packages under Node's resolution.
        if !absent(&node_dir)
            || !absent(&resources.join("workers/node_modules"))
            || !absent(&resources.join("node_modules"))
        {
            return None;
        }
        platform.join("node_modules")
    } else {
        node_dir
    };
    (chosen.canonicalize().ok()? == chosen && chosen.is_dir()).then_some(chosen)
}
fn inspect_worker(path: Option<&Path>) -> Worker {
    let Some(path) = path.filter(|p| p.is_absolute()) else {
        return Worker::default();
    };
    let Some(raw_root) = path.parent().and_then(Path::parent) else {
        return Worker::default();
    };
    // A symlink in the claimed worker/package layout cannot redirect diagnostics to
    // a structurally valid but unrelated checkout. User-selected volume parents can be aliases.
    let declared = package_resources(raw_root);
    if declared.is_some() && raw_root.file_name().is_none_or(|s| s != "browser") {
        return Worker::default();
    }

    if !is_real_dir(raw_root)
        || !is_real_dir(&raw_root.join("dist"))
        || declared.is_some_and(|p| {
            !is_real_dir(p)
                || !is_real_dir(&p.join("workers"))
                || p.parent().is_none_or(|platform| !is_real_dir(platform))
        })
    {
        return Worker::default();
    }
    let Ok(root) = raw_root.canonicalize() else {
        return Worker::default();
    };
    if declared.is_some() != package_resources(&root).is_some() {
        return Worker::default();
    }
    if path.file_name().is_none_or(|n| n != "worker.js")
        || path
            .parent()
            .and_then(Path::file_name)
            .is_none_or(|n| n != "dist")
        || path.canonicalize().ok().as_deref() != Some(root.join("dist/worker.js").as_path())
        || !fs::symlink_metadata(root.join("dist/worker.js")).is_ok_and(|m| m.is_file())
    {
        return Worker::default();
    }
    let base = Worker {
        compiled: true,
        ..Worker::default()
    };
    let Some(m) = trusted_manifest(&root, "package.json") else {
        return base;
    };
    if m["name"] != "@design-harness/browser-worker" || m["version"] != env!("CARGO_PKG_VERSION") {
        return base;
    }
    let Some(dep) = dependency_location(&root, &m) else {
        return base;
    };
    let pw = trusted_manifest(&dep, "playwright/package.json").unwrap_or(Value::Null);
    let pc = trusted_manifest(&dep, "playwright-core/package.json").unwrap_or(Value::Null);
    let ax = trusted_manifest(&dep, "axe-core/package.json").unwrap_or(Value::Null);
    let names = trusted_manifest(&dep, "playwright-core/browsers.json").unwrap_or(Value::Null);
    let pin = names["browsers"]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["name"] == "chromium-headless-shell"));
    let verified = |s: &Value, parts| {
        s.as_str()
            .filter(|v| valid_version(v, parts))
            .map(str::to_owned)
    };
    let playwright = verified(&pw["version"], 3);
    let axe = verified(&ax["version"], 3);
    let expected = pin.and_then(|r| verified(&r["browserVersion"], 4));
    let revision = pin.and_then(|r| verified(&r["revision"], 1));
    let dependencies = playwright.is_some()
        && axe.is_some()
        && expected.is_some()
        && revision.is_some()
        && pw["name"] == "playwright"
        && pc["name"] == "playwright-core"
        && ax["name"] == "axe-core"
        && pw["version"] == m["dependencies"]["playwright"]
        && pw["version"] == pc["version"]
        && ax["version"] == m["dependencies"]["axe-core"]
        && absent(&dep.join("playwright/node_modules/playwright-core"));
    Worker {
        compiled: true,
        dependencies,
        playwright,
        axe,
        expected,
        revision,
        dependency_root: dependencies.then_some(dep),
    }
}
fn cached_executable(w: &Worker) -> Option<bool> {
    cached_executable_at(w, std::env::var_os("PLAYWRIGHT_BROWSERS_PATH"))
}
fn cached_executable_at(w: &Worker, env: Option<std::ffi::OsString>) -> Option<bool> {
    let root = w.dependency_root.as_ref()?;
    let rev = w.revision.as_ref()?;
    let hermetic = env.as_deref().is_some_and(|p| p == "0");
    let location = match env {
        Some(p) if p == "0" => root.join("playwright-core/.local-browsers"),
        Some(p) if !p.is_empty() => {
            let p = PathBuf::from(p);
            if !p.is_absolute() {
                return None;
            }
            p
        }
        _ => {
            if cfg!(windows) {
                PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("ms-playwright")
            } else {
                PathBuf::from(std::env::var_os("HOME")?).join(if cfg!(target_os = "macos") {
                    "Library/Caches/ms-playwright"
                } else {
                    ".cache/ms-playwright"
                })
            }
        }
    };
    let folder = location.join(format!("chromium_headless_shell-{rev}"));
    // The recorded files are merely compatible candidates, never a successful launch.
    let table: &[&str] = &[
        "chrome-linux/headless_shell",
        "chrome-linux64/chrome-headless-shell",
        "chrome-linux-arm64/chrome-headless-shell",
        "chrome-mac/headless_shell",
        "chrome-mac-arm64/chrome-headless-shell",
        "chrome-mac-x64/chrome-headless-shell",
        "chrome-win/headless_shell.exe",
        "chrome-win64/chrome-headless-shell.exe",
        "chrome-headless-shell-linux64/chrome-headless-shell",
        "chrome-headless-shell-linux-arm64/chrome-headless-shell",
        "chrome-headless-shell-mac-arm64/chrome-headless-shell",
        "chrome-headless-shell-mac-x64/chrome-headless-shell",
        "chrome-headless-shell-win64/chrome-headless-shell.exe",
    ];
    Some(table.iter().any(|path| {
        let p = folder.join(path);
        executable_file(&p) && (!hermetic || p.canonicalize().is_ok_and(|target| target == p))
    }))
}
fn sqlite_probe(parent: &Path) -> R<(bool, bool)> {
    let t = tempfile::tempdir_in(parent)?;
    let dir = t.path().join("source");
    fs::create_dir(&dir)?;
    let vault = t.path().join("vault");
    let mut store = Store::open(&vault, &dir)?;
    let session = store.add_session("Temporary diagnostic")?;
    store.append_message(&session, "user", "synthetic")?;
    let fts = store.fts_available();
    drop(store);
    let reopened = Store::open(&vault, &dir)?;
    Ok((
        reopened
            .messages(&session)?
            .first()
            .is_some_and(|m| m.text == "synthetic"),
        fts,
    ))
}
fn smoke(parent: &Path, w: &Worker) -> R<Value> {
    let tmp = tempfile::tempdir_in(parent)?;
    let base = tmp.path().canonicalize()?;
    let pages = base.join("site");
    let artifacts = base.join("captures");
    fs::create_dir(&pages)?;
    fs::create_dir(&artifacts)?;
    let entry = pages.join("index.html");
    fs::write(&entry, SYNTHETIC_HTML)?;
    let r = browser::run(
        &pages,
        &artifacts,
        "doctor-local",
        &[json!({"op":"capture","input":{
          "candidate":"doctor-fixture","route":"/","origin_id":"preview1","viewport":{"width":WIDTH,"height":HEIGHT,"dpr":1},
          "state":"ready","locale":"en-US","reduced_motion":true
        }})],
        &base.join("cancel"),
        Duration::from_secs(28),
    )?;
    if r.len() != 1 {
        return fail("SMOKE_RECEIPT_COUNT");
    }
    let report = check_capture(
        &r[0],
        &artifacts,
        w.expected.as_deref().ok_or("SMOKE_NO_BROWSER_PIN")?,
    )?;
    if bounded(&entry, 4096)? != SYNTHETIC_HTML {
        return fail("SMOKE_SOURCE_CHANGED");
    }
    Ok(report)
}
fn check_capture(v: &Value, root: &Path, expected: &str) -> R<Value> {
    let b = &v["subject"];
    if b["candidate"] != "doctor-fixture"
        || b["route"] != "/"
        || b["state"] != "ready"
        || b["viewport"] != json!({"width":WIDTH,"height":HEIGHT,"dpr":1})
        || b["browser"] != expected
    {
        return fail("SMOKE_VERSION_OR_CONTEXT");
    }
    if v["ready"] != true
        || v["network"]["blocked"] != 0
        || v["errors"]["httpErrors"] != 0
        || v["errors"]["pageErrors"] != 0
        || v["metrics"]["brokenImages"] != 0
        || v["metrics"]["horizontalOverflow"] != 0
    {
        return fail("SMOKE_RENDER_ERRORS");
    }
    let rows = v["artifacts"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= 10)
        .ok_or("SMOKE_NO_ARTIFACTS")?;
    let png = v["evidence"]["viewport"].as_str().ok_or("SMOKE_NO_PNG")?;
    let graph = v["evidence"]["graph"].as_str().ok_or("SMOKE_NO_GRAPH")?;
    let mut known = BTreeSet::new();
    let mut png_hash = None;
    let mut graph_hash = None;
    let accessible = v["evidence"]["accessibility"]
        .as_str()
        .ok_or("SMOKE_NO_ACCESSIBILITY")?;
    let mut accessibility_hash = None;
    for row in rows {
        let id = row["id"].as_str().ok_or("SMOKE_INVALID_ARTIFACT")?;
        let (hash, ext) = id.split_once('.').ok_or("SMOKE_INVALID_ARTIFACT")?;
        let media = match ext {
            "png" => "image/png",
            "json" => "application/json",
            "txt" => "text/plain",
            _ => return fail("SMOKE_INVALID_ARTIFACT"),
        };
        if !design_harness_core::valid_digest(hash)
            || row["sha256"] != hash
            || row["media"] != media
        {
            return fail("SMOKE_INVALID_ARTIFACT");
        }
        // The viewport and full page legitimately reference the same bytes on a short fixture.
        // Validate every receipt, but count immutable artifact IDs only once.
        known.insert(id);
        let bytes = bounded(&root.join(id), 8 * 1024 * 1024)?;
        if row["size"] != bytes.len() as u64 || digest(&bytes) != hash {
            return fail("SMOKE_ARTIFACT_MISMATCH");
        }
        if id == png {
            if row["media"] != "image/png" || ext != "png" || !valid_png_header(&bytes) {
                return fail("SMOKE_PNG_INVALID");
            }
            png_hash = Some(hash);
        }
        if id == graph {
            if ext != "json" {
                return fail("SMOKE_GRAPH_INVALID");
            }
            let view: Value = serde_json::from_slice(&bytes)?;
            let key = digest(b"heading\0Local diagnostic");

            if view["truncated"] != false
                || view["metrics"]["viewport"] != json!([WIDTH, HEIGHT])
                || view["nodes"].as_array().is_none_or(|nodes| {
                    !nodes.iter().any(|n| {
                        n["role"] == "heading"
                            && n["semanticKey"] == key[..20]
                            && n["visible"] == true
                            && n["offscreen"] == false
                    })
                })
            {
                return fail("SMOKE_FIXTURE_NOT_VISIBLE");
            }
            graph_hash = Some(hash);
        }
        if id == accessible {
            if ext != "txt"
                || !std::str::from_utf8(&bytes)
                    .is_ok_and(|t| t.contains(r#"heading "Local diagnostic""#))
            {
                return fail("SMOKE_FIXTURE_NOT_ACCESSIBLE");
            }
            accessibility_hash = Some(hash);
        }
    }
    if v["evidence"].as_object().is_none_or(|o| {
        o.values()
            .any(|x| x.as_str().is_none_or(|s| !known.contains(s)))
    }) {
        return fail("SMOKE_UNBOUND_ARTIFACT");
    }
    Ok(json!({
        "synthetic":true,"origin":"isolated-static-preview","checksums_verified":true,"browser_version":expected,
        "width":WIDTH,"height":HEIGHT,"png_sha256":png_hash.ok_or("SMOKE_UNBOUND_PNG")?,
        "graph_sha256":graph_hash.ok_or("SMOKE_UNBOUND_GRAPH")?,"accessibility_sha256":accessibility_hash.ok_or("SMOKE_UNBOUND_ACCESSIBILITY")?,"fixture_sha256":digest(SYNTHETIC_HTML),
        "synthetic_heading_visible_and_accessible":true,
        "network_blocked":0,"page_errors":0,"artifact_count":known.len(),"artifacts_retained":false
    }))
}
fn valid_png_header(bytes: &[u8]) -> bool {
    bytes.len() >= 45
        && bytes.starts_with(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")
        && bytes[16..20] == (WIDTH as u32).to_be_bytes()
        && bytes[20..24] == (HEIGHT as u32).to_be_bytes()
        && bytes.ends_with(b"IEND\xaeB\x60\x82")
}
fn smoke_code(e: &(dyn std::error::Error + Send + Sync)) -> String {
    let error = e.to_string();
    let code = error.strip_prefix("WORKER: ").unwrap_or(&error);
    if code.len() <= 90
        && code
            .bytes()
            .all(|c| matches!(c,b'A'..=b'Z'|b'0'..=b'9'|b'_'))
    {
        code.into()
    } else {
        "SMOKE_FAILED".into()
    }
}

// Keep machine codes stable and put a concrete, separate recovery step next to the error.
// Inspired by W3C Error Suggestion and Apple HIG Writing; not a compliance claim.
fn resources_recovery() -> &'static str {
    tr(
        "Avvia il launcher del kit completo. Solo se stai usando un binario compilato dai sorgenti, imposta DESIGN_HARNESS_RESOURCES al percorso assoluto della radice del checkout.",
        "Start the launcher of the complete kit. Only if you are using a binary built from source, set DESIGN_HARNESS_RESOURCES to the absolute path of the checkout's root.",
    )
}

fn browser_recovery(code: &str) -> &'static str {
    match code {
        "RESOURCES_MISSING" => resources_recovery(),
        "NODE_UNSUPPORTED_OR_MISSING" => tr(
            "Avvia Design Harness con Node LTS 24 o 26, poi ripeti il controllo del browser.",
            "Start Design Harness with Node LTS 24 or 26, then repeat the browser check.",
        ),
        "INVALID_CHROMIUM_OVERRIDE" => tr(
            "Rimuovi DESIGN_HARNESS_CHROMIUM per usare il browser già installato dal kit, oppure correggilo con il percorso assoluto dell’eseguibile compatibile.",
            "Remove DESIGN_HARNESS_CHROMIUM to use the browser already installed by the kit, or correct it with the absolute path of the compatible executable.",
        ),
        "WORKER_UNAVAILABLE" | "WORKER_SCHEMA_UNVERIFIED" => tr(
            "Verifica l’installazione locale: il programma, il componente browser e gli schemi devono provenire dallo stesso kit.",
            "Check the local installation: the program, the browser component and the schemas must come from the same kit.",
        ),
        "BROWSER_VERSION_MISMATCH" => tr(
            "Usa la versione di Chromium indicata in expected_version. Il comando setup browser è facoltativo e scarica il browser soltanto quando lo esegui.",
            "Use the Chromium version given in expected_version. The setup browser command is optional and downloads the browser only when you run it.",
        ),
        "BROWSER_UNAVAILABLE" => tr(
            "Chromium non è partito. Verifica che il browser previsto sia installato e che il sistema supporti la sua sandbox; non disabilitarla.",
            "Chromium did not start. Check that the expected browser is installed and that the system supports its sandbox; do not disable it.",
        ),
        "TEMP_DIRECTORY_UNAVAILABLE" => tr(
            "Rendi disponibile una cartella temporanea locale e scrivibile, poi ripeti il controllo.",
            "Provide a local, writable temporary folder, then repeat the check.",
        ),
        "TIME_LIMIT" | "WORKER_TIMEOUT" => tr(
            "La prova non è terminata in tempo. Riprovala a computer libero. Nessun risultato mancante è stato contato come superato.",
            "The test did not finish in time. Repeat it when the computer is idle. No missing result was counted as passed.",
        ),
        _ => tr(
            "La verifica non ha prodotto una prova valida. Controlla l’integrità del kit e ripeti doctor --check-browser; se persiste, riferisci soltanto il codice diagnostico.",
            "The check did not produce valid evidence. Verify that the kit is intact and repeat doctor --check-browser; if it persists, report only the diagnostic code.",
        ),
    }
}

pub(super) fn evaluate(check_browser: bool) -> R<Value> {
    let tmp = tempfile::tempdir().ok();
    let data = home().ok();
    let cwd = tmp.as_ref().map(|t| t.path());
    let node = release_report(cwd.and_then(node_release).as_ref());
    let worker_path = browser::worker_path().ok();
    let worker = inspect_worker(worker_path.as_deref());
    let resources = resources().ok();
    let resources_error = resources.is_none().then_some("RESOURCES_MISSING");
    let (request, response) = resources
        .as_deref()
        .map(|p| (contract(p, "request"), contract(p, "response")))
        .unwrap_or_default();
    let seed = resources
        .as_deref()
        .and_then(|p| design_harness_design::Catalog::load(p).ok())
        .map(|c| c.rows.len());
    let paths_ok = resources.as_deref().is_some_and(|r| {
        r.join("apps/desktop/launcher.mjs").is_file() && r.join("knowledge/manifest.json").is_file()
    });
    let writable = data.as_deref().is_some_and(writable);
    let space = data.as_deref().and_then(free_space);
    let (db, fts) = data
        .as_deref()
        .or(cwd)
        .and_then(|p| sqlite_probe(p).ok())
        .unwrap_or_default();
    let configured = std::env::var_os("DESIGN_HARNESS_CHROMIUM").map(PathBuf::from);
    let override_ok = configured
        .as_deref()
        .is_some_and(|p| p.is_absolute() && executable_file(p));
    let cached = cached_executable(&worker);
    let candidate = match (&configured, override_ok, cached) {
        (Some(_), true, _) => "override_present",
        (Some(_), false, _) => "override_invalid",
        (_, _, Some(true)) => "pinned_cache_candidate",
        (_, _, Some(false)) => "pinned_cache_not_found",
        _ => "unverified",
    };
    let precheck = if resources_error.is_some() {
        resources_error
    } else if node["supported"] != true {
        Some("NODE_UNSUPPORTED_OR_MISSING")
    } else if !worker.compiled || !worker.dependencies {
        Some("WORKER_UNAVAILABLE")
    } else if !request || !response {
        Some("WORKER_SCHEMA_UNVERIFIED")
    } else if configured.is_some() && !override_ok {
        Some("INVALID_CHROMIUM_OVERRIDE")
    } else {
        None
    };
    let smoke_res = if check_browser {
        Some(match (precheck, cwd) {
            (Some(c), _) => Err(c.into()),
            (_, None) => Err("TEMP_DIRECTORY_UNAVAILABLE".into()),
            (None, Some(p)) => smoke(p, &worker),
        })
    } else {
        None
    };
    let desktop_ok = desktop_ipc();
    let (smoke_status, smoke_error, receipt) = match smoke_res {
        None => ("not_run", None, None),
        Some(Ok(v)) => ("passed", None, Some(v)),
        Some(Err(e)) => ("failed", Some(smoke_code(e.as_ref())), None),
    };
    let binary = std::env::current_exe().ok().is_some_and(|p| p.is_file());
    let ipc_ok = desktop_ok && request && response;
    let healthy = binary
        && ipc_ok
        && node["supported"] == true
        && db
        && fts
        && writable
        && space_status(space) == "ok"
        && worker.dependencies
        && paths_ok
        && seed.is_some()
        && (!check_browser || smoke_status == "passed");
    let mut advice = vec![];
    if !writable {
        advice.push(tr(
            "Imposta DESIGN_HARNESS_HOME a una cartella locale assoluta e scrivibile.",
            "Set DESIGN_HARNESS_HOME to an absolute, writable local folder.",
        ))
    }
    if !db {
        advice.push(tr(
            "Verifica permessi e spazio per aprire un nuovo archivio SQLite locale.",
            "Check permissions and space for opening a new local SQLite archive.",
        ))
    }
    if !fts {
        advice.push(tr("FTS5 non verificato: l’archivio può usare la ricerca locale limitata, se SQLite funziona.", "FTS5 not verified: the archive can use limited local search, if SQLite works."))
    }
    if space_status(space) != "ok" {
        advice.push(tr(
            "Controlla lo spazio disponibile sulla cartella dati prima di generare catture.",
            "Check the space available in the data folder before taking captures.",
        ))
    }
    if node["status"] != "supported_lts" {
        advice.push(tr(
            "Installa una release Node LTS compatibile (24 o 26), poi ripeti doctor.",
            "Install a compatible Node LTS release (24 or 26), then repeat doctor.",
        ))
    }
    if resources_error.is_some() {
        advice.push(resources_recovery());
    } else if !paths_ok || seed.is_none() || !ipc_ok || !worker.dependencies {
        advice.push(tr("Usa un’installazione completa e coerente di Design Harness, inclusi risorse, schemi v1 e dipendenze del worker.", "Use a complete and consistent installation of Design Harness, including resources, v1 schemas and worker dependencies."))
    }
    if smoke_status == "not_run" && resources_error.is_none() {
        advice.push(tr(
            "Esegui doctor --check-browser per verificare realmente Chromium e la sua sandbox.",
            "Run doctor --check-browser to really test Chromium and its sandbox.",
        ))
    } else if let Some(code) = smoke_error.as_deref() {
        let next = browser_recovery(code);
        if !advice.contains(&next) {
            advice.push(next)
        }
    }
    let mut report = json!({
      "platform":std::env::consts::OS,"arch":std::env::consts::ARCH,"version":env!("CARGO_PKG_VERSION"),"binary":binary,
      "health":if healthy{"ok"}else{"degraded"},"health_scope":"local_checks_only","sqlite":if db{"ok"}else{"failed"},"fts5":fts,
      "node":node["version"],"node_runtime":node,"worker_compiled":worker.compiled,
      "ipc":{"version":1,"desktop_roundtrip":desktop_ok,"browser_request_schema":request,"browser_response_schema":response,
             "browser_roundtrip":if smoke_status=="passed"{json!(true)}else{Value::Null}},
      "resources":{"error":resources_error,"desktop_launcher":paths_ok,"catalog_verified":seed.is_some(),"worker_dependencies":worker.dependencies},
      "external_browser_configured":configured.is_some(),"explicit_browser":override_ok,
      "browser_smoke":smoke_status,"browser":{"candidate":candidate,"expected_version":worker.expected,"playwright_version":worker.playwright,"axe_version":worker.axe,
       "smoke_error":smoke_error,"receipt":receipt,"sandbox":if smoke_status=="passed"{"headless_smoke_passed"}else{"unverified"},
       "native_desktop":"not_tested","downloaded":false},
      "data_directory":data.is_some(),"storage":{"writable":writable,"available_bytes":space,"capacity_status":space_status(space),"warning_below_bytes":MIN_STORAGE},
      "seed_records":seed,"providers":clients(),
      "metered_calls":0,"recommendations":advice,"note":tr("La presenza di un eseguibile non certifica un account o una finestra grafica. Nessun provider avviato.", "Finding an executable does not prove an account or a graphical window. No provider was started.")
    });
    report["message"] = json!(plain(&report));
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn node_versions_distinguish_unsupported_current_and_lts() {
        let lts = release_report(Some(&json!({"version":"v24.24.0","lts":"Krypton"})));
        assert_eq!(lts["status"], "supported_lts");
        assert_eq!(lts["major"], 24);
        assert_eq!(
            release_report(Some(&json!({"version":"v25.0.0","lts":null})))["status"],
            "supported_non_lts"
        );
        assert_eq!(
            release_report(Some(&json!({"version":"v27.0.0","lts":null})))["status"],
            "unsupported"
        );
        assert_eq!(
            release_report(Some(&json!({"version":"foreign output","lts":null})))["status"],
            "missing_or_unreadable"
        );
    }
    #[test]
    fn permissions_storage_and_sqlite_are_measured_without_persisting_the_fixture() {
        let t = tempfile::tempdir().unwrap();
        assert!(writable(t.path()));
        let no = t.path().join("not-there");
        assert!(!writable(&no));
        assert_eq!(free_space(&no), None);
        #[cfg(any(unix, windows))]
        assert!(free_space(t.path()).is_some());
        assert_eq!(space_status(None), "unverified");
        assert_eq!(space_status(Some(0)), "low");
        assert_eq!(space_status(Some(MIN_STORAGE)), "ok");
        assert_eq!(sqlite_probe(t.path()).unwrap(), (true, true));
        assert_eq!(fs::read_dir(t.path()).unwrap().count(), 0);
    }
    #[test]
    fn ipc_contracts_agree_and_invalid_envelopes_do_not_dispatch() {
        assert!(desktop_ipc());
        let r = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        assert!(contract(&r, "request"));
        assert!(contract(&r, "response"));
        assert!(!contract(&r, "wrong"));
    }
    #[test]
    fn missing_executable_does_not_run_provider_and_browser_receipts_fail_closed() {
        assert!(executable(None, "ollama").is_none());
        // What a person reads must name what is missing and how to fix it.
        let text = plain(
            &json!({"providers":[{"id":"codex","available":true}],"browser":{"candidate":"pinned_cache_not_found"}}),
        );
        assert!(text.starts_with("Design Harness non") && text.contains("AI: Codex."));
        assert!(text.contains("setup browser --download"));
        assert!(
            browser_recovery("INVALID_CHROMIUM_OVERRIDE")
                .contains("Rimuovi DESIGN_HARNESS_CHROMIUM")
        );
        assert!(browser_recovery("BROWSER_UNAVAILABLE").contains("non disabilitarla"));

        let t = tempfile::tempdir().unwrap();
        assert!(check_capture(&json!({}), t.path(), "0.0.0.0").is_err());
        assert!(!valid_png_header(b"\x89PNG\r\n\x1a\n"));
        assert_eq!(
            smoke_code(&std::io::Error::other("private /path/file")),
            "SMOKE_FAILED"
        );
        assert_eq!(
            smoke_code(&std::io::Error::other("WORKER: BROWSER_UNAVAILABLE")),
            "BROWSER_UNAVAILABLE"
        );
    }
}

#[cfg(test)]
mod installed_layout_tests {
    use super::*;
    fn write(path: &Path, v: Value) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, serde_json::to_vec(&v).unwrap()).unwrap();
    }
    fn fixture_worker(root: &Path) -> PathBuf {
        let file = root.join("dist/worker.js");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, b"// scope fixture; never executed").unwrap();
        write(
            &root.join("package.json"),
            json!({"name":"@design-harness/browser-worker","version":env!("CARGO_PKG_VERSION"),"dependencies":{"playwright":"1.65.2","axe-core":"4.14.1"}}),
        );
        file
    }
    fn fake_deps(dir: &Path) {
        for (k, v) in [
            ("playwright", "1.65.2"),
            ("playwright-core", "1.65.2"),
            ("axe-core", "4.14.1"),
        ] {
            write(
                &dir.join(k).join("package.json"),
                json!({"name":k,"version":v}),
            );
        }
        write(
            &dir.join("playwright-core/browsers.json"),
            json!({"browsers":[{"name":"chromium-headless-shell","browserVersion":"159.0.8154.6","revision":"1255"}]}),
        );
    }
    fn platform_manifest(p: &Path, os: &str, cpu: &str, version: &str, name: &str) {
        write(
            &p.join("package.json"),
            json!({"name":name,"version":version,"os":[os],"cpu":[cpu],"dependencies":{"playwright":"1.65.2","axe-core":"4.14.1"}}),
        );
    }
    #[test]
    fn resolves_only_the_exact_vendor_platform_tree_and_hermetic_cache() {
        let Some((os, arch)) = host_node_target() else {
            return;
        };
        let t = tempfile::tempdir().unwrap();
        let base = t.path().canonicalize().unwrap().join("platform");
        let target = base.join("resources/workers/browser");
        let worker = fixture_worker(&target);
        let deps = base.join("node_modules");
        fake_deps(&deps);
        // Mere presence of a valid-looking dependency directory or different package is insufficient.
        assert!(!inspect_worker(Some(&worker)).dependencies);
        platform_manifest(&base, os, arch, env!("CARGO_PKG_VERSION"), "different-app");
        assert!(!inspect_worker(Some(&worker)).dependencies);
        let name = format!("@design-harness-local/{os}-{arch}");
        platform_manifest(&base, os, arch, "0.0.0", &name);
        assert!(!inspect_worker(Some(&worker)).dependencies);
        platform_manifest(&base, os, arch, env!("CARGO_PKG_VERSION"), &name);
        let inspected = inspect_worker(Some(&worker));
        assert!(inspected.compiled && inspected.dependencies);
        assert_eq!(inspected.dependency_root.as_deref(), Some(deps.as_path()));
        assert_eq!(
            cached_executable_at(&inspected, Some("0".into())),
            Some(false)
        );
        // A look-alike cache in the old source-tree location must not qualify.
        let fake=target.join("node_modules/playwright-core/.local-browsers/chromium_headless_shell-1255/chrome-linux64/chrome-headless-shell");
        fs::create_dir_all(fake.parent().unwrap()).unwrap();
        fs::write(&fake, b"not launched").unwrap();
        assert_eq!(
            cached_executable_at(&inspected, Some("0".into())),
            Some(false)
        );
        assert!(
            !inspect_worker(Some(&worker)).dependencies,
            "a shadow candidate is refused"
        );
        let right=deps.join("playwright-core/.local-browsers/chromium_headless_shell-1255/chrome-linux64/chrome-headless-shell");
        fs::create_dir_all(right.parent().unwrap()).unwrap();
        fs::write(&right, b"file detection only").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&right, fs::Permissions::from_mode(0o700)).unwrap();
        }
        assert_eq!(
            cached_executable_at(&inspected, Some("0".into())),
            Some(true)
        );
    }
    #[test]
    fn checkout_can_use_local_modules_but_not_ancestors_or_linked_dependencies() {
        let t = tempfile::tempdir().unwrap();
        let base = t.path().canonicalize().unwrap();
        let root = base.join("workers/browser");
        let worker = fixture_worker(&root);
        let external = base.join("node_modules");
        fake_deps(&external);
        assert!(!inspect_worker(Some(&worker)).dependencies);
        #[cfg(unix)]
        {
            let dep = root.join("node_modules");
            std::os::unix::fs::symlink(&external, &dep).unwrap();
            assert!(!inspect_worker(Some(&worker)).dependencies);
            fs::remove_file(dep).unwrap();
        }
        fake_deps(&root.join("node_modules"));
        assert!(inspect_worker(Some(&worker)).dependencies);
        let impostor = root.join("dist/fork.js");
        fs::write(&impostor, b"x").unwrap();
        assert!(!inspect_worker(Some(&impostor)).compiled);
        #[cfg(unix)]
        {
            let outer = base.join("foreign/resources/workers");
            fs::create_dir_all(&outer).unwrap();
            std::os::unix::fs::symlink(&root, outer.join("browser")).unwrap();
            assert!(!inspect_worker(Some(&outer.join("browser/dist/worker.js"))).compiled);
        }
    }
}
