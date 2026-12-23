use super::*;
use design_harness_core::{Mode, Verdict};
use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::OsString,
    process::Command,
};

const HELP: &str =
    "Design Harness • beta\n  desktop | doctor --json | init --agent both | uninstall --agent both";
fn more() -> &'static str {
    tr(
        "  verify --flow piano.json [--project cartella] | verify --run ID | critique --flow piano.json\n  status | cancel | report | apply | restore | recover | export | purge --run ID [--json]\n  memory --project-id ID legge una richiesta JSON da stdin, solo in locale.",
        "  verify --flow plan.json [--project folder] | verify --run ID | critique --flow plan.json\n  status | cancel | report | apply | restore | recover | export | purge --run ID [--json]\n  memory --project-id ID reads one JSON request from stdin, on this computer only.",
    )
}
struct Args {
    kv: BTreeMap<String, String>,
    flags: BTreeSet<String>,
}
impl Args {
    fn parse(argv: &[String]) -> R<Self> {
        let mut a = Self {
            kv: BTreeMap::new(),
            flags: BTreeSet::new(),
        };
        let mut i = 0;
        while i < argv.len() {
            let k = &argv[i];
            if matches!(
                k.as_str(),
                "--check-browser" | "--confirm" | "--redact" | "--json"
            ) {
                if !a.flags.insert(k.clone()) {
                    return fail("DUPLICATE_FLAG");
                }
            } else if matches!(
                k.as_str(),
                "--out"
                    | "--project"
                    | "--run"
                    | "--session"
                    | "--brief"
                    | "--text"
                    | "--provider"
                    | "--model"
                    | "--effort"
                    | "--flow"
                    | "--scope"
                    | "--assets-manifest"
                    | "--agent"
                    | "--journal"
                    | "--url"
                    | "--work"
                    | "--choose"
                    | "--reject"
            ) {
                i += 1;
                let v = argv
                    .get(i)
                    .filter(|v| !v.is_empty() && !v.starts_with("--"))
                    .ok_or("OPTION_VALUE_REQUIRED")?;
                if a.kv.insert(k.clone(), v.into()).is_some() {
                    return fail("DUPLICATE_OPTION");
                }
            } else {
                return Err(format!("UNKNOWN_OPTION: {k}").into());
            }
            i += 1
        }
        Ok(a)
    }
    fn val(&self, k: &str) -> Option<&str> {
        self.kv.get(k).map(String::as_str)
    }
    fn on(&self, k: &str) -> bool {
        self.flags.contains(k)
    }
    fn key(&self, k: &str) -> R<&str> {
        self.val(k)
            .filter(|x| design_harness_core::valid_id(x))
            .ok_or_else(|| format!("REQUIRED_ID: {k}").into())
    }
}
fn cmd_docs(root: &Path, a: &Args, remove: bool) -> R<Value> {
    let who = a.val("--agent").unwrap_or("both");
    let which: &[&str] = match who {
        "codex" => &[".agents"],
        "claude" => &[".claude"],
        "both" => &[".agents", ".claude"],
        _ => return fail("UNKNOWN_AGENT"),
    };
    let mut source = bounded(&resources()?.join("skills/design-harness/SKILL.md"), 131072)?;
    // A kit is not on PATH: tell the agent where this copy lives.
    if let Some(command) = std::env::var("DESIGN_HARNESS_COMMAND")
        .ok()
        .filter(|c| Path::new(c).is_file() && !c.contains(['`', '\n', '\r']))
    {
        source.extend_from_slice(
            format!("\n## This computer\n\nIf `design-harness` is not found, run `\"{command}\"` with the same arguments (in PowerShell put `&` before it).\n").as_bytes(),
        );
    }
    let mut rows = vec![];
    for first in which {
        let mut p = root.to_owned();
        let mut missing = false;
        for n in [*first, "skills", "design-harness"] {
            p.push(n);
            match fs::symlink_metadata(&p) {
                Ok(m) if m.is_dir() => {}
                Ok(_) => return fail("UNSAFE_SKILL_PATH"),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    if remove {
                        missing = true;
                        break;
                    } else {
                        fs::create_dir(&p)?
                    }
                }
                Err(e) => return Err(e.into()),
            }
        }
        if missing {
            rows.push(json!({"agent":first,"state":"absent"}));
            continue;
        }
        let dest = p.join("SKILL.md");
        let marker = p.join(".managed-sha256");
        let current = match fs::symlink_metadata(&dest) {
            Ok(_) => Some(bounded(&dest, 131072)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.into()),
        };
        let prior = if fs::symlink_metadata(&marker).is_ok() {
            Some(String::from_utf8(bounded(&marker, 64)?)?)
        } else {
            None
        };
        let state = if let Some(current) = current {
            if prior.as_deref() != Some(&digest(&current)) {
                "preserved-user-file"
            } else if remove {
                fs::remove_file(dest)?;
                fs::remove_file(marker)?;
                "removed"
            } else if current == source {
                "unchanged"
            } else {
                let backup = p.join(format!("SKILL-{}.bak", &digest(&current)[..12]));
                if !backup.exists() {
                    atomic(&backup, &current)?
                }
                atomic(&dest, &source)?;
                atomic(&marker, digest(&source).as_bytes())?;
                "upgraded"
            }
        } else if remove {
            "absent"
        } else {
            let mut f = fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&dest)?;
            f.write_all(&source)?;
            f.sync_all()?;
            atomic(&marker, digest(&source).as_bytes())?;
            "installed"
        };
        rows.push(json!({"agent":first,"state":state}));
    }
    let kept = rows.iter().any(|r| r["state"] == "preserved-user-file");
    let message = match (kept, remove) {
        (true, _) => tr(
            "Una guida modificata da te è rimasta com'era: spostala e ripeti, se vuoi quella nuova.",
            "A guide you edited was left as it was: move it and repeat, if you want the new one.",
        ),
        (_, true) => tr(
            "Guida tolta da questa cartella.",
            "Guide removed from this folder.",
        ),
        _ => tr(
            "Guida pronta in questa cartella. Ora chiedi alla tua AI: «Rifai il design del mio sito» e indica l'indirizzo.",
            "Guide ready in this folder. Now ask your AI: “Redesign my site” and give it the address.",
        ),
    };
    Ok(json!({"files":rows,"scope":"project-only","message":message}))
}
fn run(argv: Vec<String>) -> R<(i32, Value)> {
    let mut cmd = argv.first().map(String::as_str).unwrap_or("help");
    if argv.iter().any(|a| a == "--help") {
        cmd = "help";
    }
    match cmd {
        "help" | "--help" | "-h" => {
            return Ok((
                0,
                json!({"message":format!("{HELP}\n{}\n{}", site::help(), more())}),
            ));
        }
        "--version" | "version" => return Ok((0, json!({"version":env!("CARGO_PKG_VERSION")}))),
        "ui" => {
            if argv.len() != 1 {
                return fail("UNEXPECTED_ARGUMENT");
            }
            let mut b = vec![];
            std::io::stdin().take(262145).read_to_end(&mut b)?;
            if b.len() > 262144 {
                return fail("INPUT_TOO_LARGE");
            }
            return Ok((0, app::exchange(&b)));
        }
        "memory" => {
            if argv.len() != 3 || argv[1] != "--project-id" {
                return fail("MEMORY_PROJECT_ID_REQUIRED");
            }
            return Ok((
                0,
                client_memory::command(&argv[2], std::io::stdin().lock())?,
            ));
        }
        "desktop" => {
            if argv.len() != 1 {
                return fail("UNEXPECTED_ARGUMENT");
            }
            let status = Command::new("node")
                .arg(resources()?.join("apps/desktop/launcher.mjs"))
                .env("DESIGN_HARNESS_BIN", std::env::current_exe()?)
                .status()?;
            return Ok((
                status.code().unwrap_or(2),
                json!({"state":if status.success(){"closed"}else{"desktop-unavailable"}}),
            ));
        }
        "setup" if argv.get(1).map(String::as_str) == Some("browser") => {
            return Ok((
                3,
                json!({"verdict":"OPEN","detail":tr("Nessun download implicito. Installa Chromium corrispondente al Playwright del pacchetto con npm exec --offline -- playwright install chromium dalla cartella workers/browser, solo se autorizzi il download. Imposta DESIGN_HARNESS_CHROMIUM sul binario compatibile per un'installazione esistente.", "No implicit download. Install the Chromium that matches the package's Playwright with npm exec --offline -- playwright install chromium from the workers/browser folder, only if you allow the download. For an existing installation, set DESIGN_HARNESS_CHROMIUM to the compatible binary.")}),
            ));
        }
        _ => {}
    }
    let a = Args::parse(&argv[1..])?;
    if cmd == "site" {
        let ask = site::Ask {
            url: a.val("--url"),
            text: a.val("--text"),
            work: a.val("--work"),
            choose: a.val("--choose"),
            reject: a.val("--reject"),
            provider: a.val("--provider"),
            model: a.val("--model"),
            effort: a.val("--effort"),
            confirm: a.on("--confirm"),
        };
        return Ok((0, site::run(&ask)?));
    }
    let project_arg = a.val("--project");
    let parent = match project_arg {
        Some(p) => PathBuf::from(p),
        None => std::env::current_dir()?,
    };
    let binding = if let Some(route) = a
        .val("--scope")
        .filter(|route| !matches!(*route, "/" | "index.html" | "/index.html"))
    {
        if project_arg.is_none()
            || !matches!(
                cmd,
                "verify"
                    | "critique"
                    | "purge"
                    | "status"
                    | "report"
                    | "apply"
                    | "cancel"
                    | "restore"
                    | "recover"
                    | "export"
            )
        {
            return fail("STATIC_SCOPE_REQUIRES_EXPLICIT_PROJECT_AND_SUPPORTED_COMMAND");
        }
        let binding = match scope::Scope::enter(&parent, route) {
            Ok(binding) => binding,
            Err(error) if error.to_string().starts_with("STATIC_SCOPE_OPEN: ") => {
                return Ok((
                    3,
                    json!({"verdict":"OPEN","reason":"STATIC_SCOPE_OPEN","detail":error.to_string()}),
                ));
            }
            Err(error) => return Err(error),
        };
        binding.check_output_outside_parent(&home_path()?)?;
        Some(binding)
    } else {
        None
    };
    let root = match &binding {
        Some(binding) => binding.local_root()?,
        None => parent.canonicalize()?,
    };
    if !root.is_dir() {
        return fail("INVALID_PROJECT_ROOT");
    }
    if cmd == "doctor" {
        return Ok((0, doctor::evaluate(a.on("--check-browser"))?));
    }
    if matches!(cmd, "init" | "uninstall") {
        return Ok((0, cmd_docs(&root, &a, cmd == "uninstall")?));
    }
    let name = root
        .file_name()
        .and_then(|v| v.to_str())
        .unwrap_or(tr("Progetto", "Project"));
    let p = register(name, Some(&root))?;
    if binding.is_some() && p.root != root {
        return fail("STATIC_SCOPE_IDENTITY_CHANGED");
    }
    if matches!(
        cmd,
        "purge" | "status" | "report" | "apply" | "cancel" | "restore" | "recover" | "export"
    ) {
        let rid = a.key("--run")?;
        let mut s = p.store()?;
        let run = s.run(rid)?;
        scope::matches_request(&p.root, binding.as_ref(), &run.config)?;
        let dir = p.job(rid)?;
        match cmd {
            "purge" => {
                if !a.on("--confirm") {
                    return fail("CONFIRM_REQUIRED");
                }
                drop(s);
                return Ok((0, app::purge(&p, rid)?));
            }
            "export" => {
                let dest = Path::new(a.val("--out").ok_or("NEW_EXPORT_DIRECTORY_REQUIRED")?);
                if let Some(scope) = &binding {
                    scope.check_output_outside_parent(dest)?;
                }
                return Ok((0, export::from_store(&s, rid, dest)?));
            }
            "recover" => {
                let j = a.key("--journal")?;
                let v = s.resume_run_journal(rid, j)?;
                return Ok((0, json!(v)));
            }
            "status" => {
                return Ok((
                    0,
                    json!({"journals":s.journals_for_run(rid)?,"run_id":rid,"state":run.state,"phase":run.phase,"verdict":run.verdict,"calls":run.spent,"budget":run.cap,"events":s.events(rid)?.len()}),
                ));
            }
            "report" => {
                let v = get(&dir.join("report.json"))?;
                return Ok((
                    0,
                    if a.on("--redact") {
                        json!({"run_id":rid,"verdict":run.verdict,"phase":run.phase,"state":run.state,"calls":run.spent,"reference_coverage":v["reference_coverage"],"covered_views":v["covered_views"],"redacted":true})
                    } else {
                        v
                    },
                ));
            }
            "apply" => {
                if !matches!(run.mode, Mode::Create | Mode::Redesign)
                    || run.verdict != Some(Verdict::Pass)
                {
                    return fail("APPLY_REQUIRES_PASS");
                }
                if s.journals_for_run(rid)?
                    .iter()
                    .any(|j| j.can_resume || j.can_undo || j.state.as_str() == "conflict")
                {
                    return fail("JOURNAL_ALREADY_ACTIVE");
                }
                drop(s);
                let scoped = assets::allowed(&p, rid)?;
                let v = p.store()?.apply(rid, "baseline", &scoped)?;
                return Ok((0, json!(v)));
            }
            "restore" => {
                drop(s);
                let scoped = assets::allowed(&p, rid)?;
                let v = p
                    .store()?
                    .restore_snapshot(rid, a.key("--journal")?, &scoped)?;
                return Ok((0, json!(v)));
            }
            "cancel" => {
                drop(s);
                let v = workflow::request_cancel(&p, rid)?;
                return Ok((if v["state"] == "cancelled" { 130 } else { 3 }, v));
            }
            _ => unreachable!(),
        }
    }
    let mode = match cmd {
        "verify" => Mode::Verify,
        "critique" => Mode::Critique,
        "create" | "redesign" | "research" => {
            return fail(tr(
                "USE_SITE: usa design-harness site",
                "USE_SITE: use design-harness site",
            ));
        }
        _ => return fail("UNKNOWN_COMMAND"),
    };
    let brief = match (a.val("--brief"), a.val("--text")) {
        (Some(f), None) => String::from_utf8(bounded(Path::new(f), 16000)?)?,
        (None, Some(t)) => t.to_owned(),
        (None, None) => tr(
            "Valuta il percorso del progetto senza modificare i file.",
            "Assess the project's path without changing its files.",
        )
        .into(),
        _ => return fail("PROVIDE_ONE_BRIEF_OR_TEXT"),
    };
    let mut config = json!({});
    if let Some(binding) = &binding {
        config["scope_binding"] = serde_json::to_value(binding)?;
    }
    if let Some(v) = a.val("--scope") {
        config["scope"] = json!(v);
    }
    if let Some(file) = a.val("--assets-manifest") {
        config["assets_manifest"] = get(Path::new(file))?;
    }
    if let Some(flow) = a.val("--flow") {
        let v = get(Path::new(flow))?;
        config["test_plan"] = if v.is_array() { json!({"steps":v}) } else { v };
    }
    if let Some(prior) = a.val("--run") {
        if mode != Mode::Verify || !design_harness_core::valid_id(prior) {
            return fail("INVALID_VERIFICATION_TARGET");
        }
        let s = p.store()?;
        let source = s.run(prior)?;
        scope::matches_request(&p.root, binding.as_ref(), &source.config)?;
        let best = s.best(prior)?.ok_or("BEST_SNAPSHOT_UNAVAILABLE")?;
        config["verify_source"] = json!({"run":prior,"candidate":best});
        if config["test_plan"].is_null() {
            config["test_plan"] = get(&p.job(prior)?.join("product.json"))?;
        }
        drop(s);
        let _ = source;
    }
    let sid = if let Some(q) = a.val("--session") {
        q.to_owned()
    } else {
        p.store()?
            .add_session(&brief.chars().take(80).collect::<String>())?
    };
    let v = app::start(&p, &sid, &brief, mode, &config)?;
    if v["state"] == "cancelled" {
        return Ok((130, v));
    }
    let ver = v["verdict"].as_str().unwrap_or("OPEN").parse::<Verdict>()?;
    Ok((ver.exit_code(), v))
}
pub fn run_cli(argv: Vec<OsString>) -> i32 {
    // Windows abbreviates TEMP when the user name is long or has a space
    // (C:\Users\MARIOR~1): the workers take that for a link and refuse it.
    #[cfg(windows)]
    if let Ok(full) = std::env::temp_dir().canonicalize() {
        let full = full.to_string_lossy();
        let _ = tempfile::env::override_temp_dir(std::path::Path::new(
            full.strip_prefix(r"\\?\").unwrap_or(&full),
        ));
    }
    speak_english(language() == "en");
    let args: Result<Vec<String>, _> = argv.into_iter().map(OsString::into_string).collect();
    let Ok(args) = args else {
        eprintln!("{}", tr("Argomento non UTF-8", "Argument is not UTF-8"));
        return 2;
    };
    let machine = args
        .first()
        .is_some_and(|x| matches!(x.as_str(), "ui" | "memory"))
        || args.iter().any(|x| x == "--json");
    match run(args) {
        Ok((code, v)) => {
            if machine {
                println!("{v}")
            } else if let Some(t) = v["message"].as_str() {
                println!("{t}")
            } else {
                println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default())
            }
            code
        }
        Err(e) => {
            let code = e.to_string();
            if machine {
                println!("{}", json!({"ok":false,"verdict":"ERROR","error":code}));
            } else {
                eprintln!("{}: {code}", tr("Errore", "Error"));
            }
            2
        }
    }
}
