use super::*;
use design_harness_core::{Mode, RunState, Verdict};
use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::OsString,
    process::Command,
};

const HELP: &str = "Design Harness • beta locale\n  desktop | doctor --json | init --agent both | uninstall --agent both\n  create | redesign | research --brief file.md [--profile fast|studio|flagship]\n  critique | verify --flow piano.json [--project cartella] | verify --run ID\n  status | pause | resume | cancel | report | apply | restore | recover | export --run ID [--json]\n  memory --project-id ID legge una richiesta JSON da stdin, solo in locale.\n  create e redesign aprono una galleria (codice 3). Usa ui su stdin per lo studio.\n  --pr1 riserva il percorso storico ai confronti in una sessione separata.\n  create e redesign con --pr1 tengono 30 secondi per la verifica finale. Usa --final-seconds N per regolare la riserva.\n  --online-research --public-page URL [--explore-site] legge la pagina e, se richiesto, fino a tre pagine collegate dello stesso sito.\n  --require-logo e --require-photo vincolano lo studio ai materiali autorizzati.\n  Ricerca locale predefinita. Il progetto sorgente cambia solo con apply esplicito.";
const FINAL_SECONDS_REQUIRES_PR1: &str = "FINAL_SECONDS_REQUIRE_PR1_DESIGN";
const STUDIO_BUDGET_HELP: &str = "Per limitare il tempo di esplorazione nello Studio, usa --max-minutes N con create o redesign. La verifica ha una scadenza separata.";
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
                "--check-browser"
                    | "--pr1"
                    | "--allow-reference-upload"
                    | "--confirm"
                    | "--offline"
                    | "--online-research"
                    | "--explore-site"
                    | "--require-logo"
                    | "--require-photo"
                    | "--allow-remote"
                    | "--no-network"
                    | "--review-only"
                    | "--apply"
                    | "--redact"
                    | "--json"
                    | "--require-professional-reference"
            ) {
                if !a.flags.insert(k.clone()) {
                    return fail("DUPLICATE_FLAG");
                }
            } else if matches!(
                k.as_str(),
                "--provider-timeout-ms"
                    | "--out"
                    | "--project"
                    | "--run"
                    | "--session"
                    | "--brief"
                    | "--text"
                    | "--provider"
                    | "--profile"
                    | "--model"
                    | "--flow"
                    | "--scope"
                    | "--reference-manifest"
                    | "--assets-manifest"
                    | "--agent"
                    | "--candidate"
                    | "--journal"
                    | "--url"
                    | "--work"
                    | "--choose"
                    | "--reject"
                    | "--public-page"
                    | "--max-calls"
                    | "--max-minutes"
                    | "--final-seconds"
                    | "--max-tokens"
                    | "--max-turns"
                    | "--max-cost-micros"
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
    let source = bounded(&resources()?.join("skills/design-harness/SKILL.md"), 131072)?;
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
    Ok(json!({"files":rows,"scope":"project-only"}))
}
fn run(argv: Vec<String>) -> R<(i32, Value)> {
    let cmd = argv.first().map(String::as_str).unwrap_or("help");
    match cmd {
        "help" | "--help" | "-h" => {
            return Ok((
                0,
                json!({"message":format!("{HELP}\n{}\n  {STUDIO_BUDGET_HELP}",site::HELP)}),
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
        "_job" => {
            if argv.len() != 3 {
                return fail("JOB_ARGUMENTS");
            }
            let p = project(&argv[1])?;
            workflow::execute(&p, &argv[2])?;
            return Ok((0, json!({})));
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
                json!({"verdict":"OPEN","detail":"Nessun download implicito. Installa Chromium corrispondente al Playwright del pacchetto con npm exec --offline -- playwright install chromium dalla cartella workers/browser, solo se autorizzi il download. Imposta DESIGN_HARNESS_CHROMIUM sul binario compatibile per un'installazione esistente."}),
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
            confirm: a.on("--confirm"),
        };
        return Ok((0, site::run(&ask)?));
    }
    if (a.val("--public-page").is_some()
        || a.on("--explore-site")
        || a.on("--require-logo")
        || a.on("--require-photo"))
        && (a.on("--pr1") || !matches!(cmd, "create" | "redesign"))
    {
        return fail("STUDIO_REQUIRED");
    }
    if a.val("--final-seconds").is_some()
        && !(a.on("--pr1") && matches!(cmd, "create" | "redesign"))
    {
        return fail(FINAL_SECONDS_REQUIRES_PR1);
    }
    if a.val("--url").is_some()
        && matches!(
            cmd,
            "create" | "redesign" | "critique" | "verify" | "research"
        )
    {
        return Ok((
            3,
            json!({"verdict":"OPEN","reason":"LIVE_ORIGIN_NOT_AUTHORIZED","detail":"La verifica integrata usa una copia statica locale isolata; non apre URL arbitrari."}),
        ));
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
                "redesign"
                    | "verify"
                    | "critique"
                    | "purge"
                    | "status"
                    | "report"
                    | "apply"
                    | "pause"
                    | "resume"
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
        .unwrap_or("Progetto");
    let p = register(name, Some(&root))?;
    if binding.is_some() && p.root != root {
        return fail("STATIC_SCOPE_IDENTITY_CHANGED");
    }
    if matches!(
        cmd,
        "purge"
            | "status"
            | "report"
            | "apply"
            | "pause"
            | "resume"
            | "cancel"
            | "restore"
            | "recover"
            | "export"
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
                if a.val("--candidate").is_some_and(|c| c != "best") {
                    return fail("ONLY_VERIFIED_BEST_CAN_BE_APPLIED");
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
            "pause" => {
                drop(s);
                let v = workflow::request_pause(&p, rid)?;
                return Ok((if v["accepted"] == true { 0 } else { 3 }, v));
            }
            "cancel" => {
                drop(s);
                let v = workflow::request_cancel(&p, rid)?;
                return Ok((if v["state"] == "cancelled" { 130 } else { 3 }, v));
            }
            "resume" => {
                if run.config.get("studio_snapshot").is_some() {
                    return fail("USE_STUDIO_RECHECK");
                }
                if run.state == RunState::Cancelled {
                    return Ok((
                        130,
                        json!({"run_id":rid,"state":"cancelled","reason":"CANCELLED"}),
                    ));
                }
                if run.state == RunState::Paused {
                    drop(s);
                    match workflow::resume_paused(&p, rid) {
                        Ok(()) => {}
                        Err(e) if e.to_string() == "INPUT_CHANGED" => {
                            return Ok((
                                3,
                                json!({"run_id":rid,"state":"paused","verdict":"OPEN","reason":"INPUT_CHANGED","detail":"Il progetto è cambiato dal checkpoint. Il lavoro salvato rimane intatto."}),
                            ));
                        }
                        Err(e) if e.to_string() == "PAUSE_CHECKPOINT_UNAVAILABLE" => {
                            return Ok((
                                3,
                                json!({"run_id":rid,"state":"paused","verdict":"OPEN","reason":"PAUSE_CHECKPOINT_UNAVAILABLE","detail":"Questa pausa non ha un checkpoint riprendibile. Le prove e il budget originali non sono cambiati."}),
                            ));
                        }
                        Err(e) => return Err(e),
                    }
                    let state = p.store()?.run(rid)?;
                    let v = state.verdict.unwrap_or(Verdict::Open);
                    return Ok((
                        if state.state == RunState::Cancelled {
                            130
                        } else {
                            v.exit_code()
                        },
                        json!({"run_id":rid,"verdict":v,"state":state.state,"resumed":"same_run_checkpoint"}),
                    ));
                }

                if let Ok(f) = get(&dir.join("input-fingerprint.json")) {
                    if digest(&s.artifact(rid, "baseline")?) != text(&f, "snapshot_sha256")? {
                        return fail("INPUT_FINGERPRINT_CORRUPT");
                    }
                    let snap = s.snapshot(rid, "baseline")?;
                    for (key, h) in snap.files {
                        let actual = s.read_source_file(&key)?.as_deref().map(digest);
                        if actual != h {
                            return fail("INPUT_CHANGED: progetto modificato dopo il checkpoint");
                        }
                    }
                }
                if run.state == RunState::Running {
                    let guard = fs::OpenOptions::new()
                        .create(true)
                        .truncate(false)
                        .read(true)
                        .write(true)
                        .open(dir.join("job.lock"))?;
                    guard.try_lock().map_err(|_| "JOB_ALREADY_RUNNING")?;
                    s.set_state(
                        rid,
                        RunState::Completed,
                        Some(Verdict::Open),
                        "Processo non attivo; riprendi con ricevute e budget conservati",
                    )?;
                }
                let child = s.resume(rid, &run.input_hash)?;
                drop(s);
                let cr = p.store()?.run(&child)?;
                if cr.state == RunState::Running {
                    workflow::execute(&p, &child)?;
                }
                let state = p.store()?.run(&child)?;
                let v = state.verdict.unwrap_or(Verdict::Open);
                return Ok((
                    if state.state == RunState::Cancelled {
                        130
                    } else {
                        v.exit_code()
                    },
                    json!({"run_id":child,"verdict":v,"state":state.state}),
                ));
            }
            _ => unreachable!(),
        }
    }
    let mode: Mode = cmd.parse().map_err(|_| "UNKNOWN_COMMAND")?;
    if a.on("--apply") && a.on("--review-only") {
        return fail("INCOMPATIBLE_APPLY_FLAGS");
    }
    let brief = match (a.val("--brief"), a.val("--text")) {
        (Some(f), None) => String::from_utf8(bounded(Path::new(f), 16000)?)?,
        (None, Some(t)) => t.to_owned(),
        (None, None) if matches!(mode, Mode::Verify | Mode::Critique) => {
            "Valuta il percorso del progetto senza modificare i file.".into()
        }
        _ => return fail("PROVIDE_ONE_BRIEF_OR_TEXT"),
    };
    let mut config = json!({});
    if a.on("--explore-site") {
        if a.val("--public-page").is_none() {
            return fail("PUBLIC_PAGE_REQUIRED");
        }
        config["explore_site"] = json!(true);
    }
    if let Some(page) = a.val("--public-page") {
        if !a.on("--online-research") {
            return fail("RESEARCH_CONFIRM_REQUIRED");
        }
        config["public_page"] = json!(page);
    }
    let required: Vec<_> = ["logo", "photo"]
        .into_iter()
        .filter(|kind| a.on(&format!("--require-{kind}")))
        .collect();
    if !required.is_empty() {
        config["required_materials"] = json!(required);
    }
    if let Some(binding) = &binding {
        config["scope_binding"] = serde_json::to_value(binding)?;
    }
    for (k, opt) in [
        ("profile", "--profile"),
        ("model", "--model"),
        ("provider", "--provider"),
        ("scope", "--scope"),
    ] {
        if let Some(v) = a.val(opt) {
            if k == "provider" && v == "auto" {
                continue;
            }
            config[k] = json!(v)
        }
    }
    if let Some(v) = a.val("--provider-timeout-ms") {
        let ms: u64 = v.parse()?;
        if !(1000..=600000).contains(&ms) {
            return fail("PROVIDER_TIMEOUT_OUT_OF_RANGE");
        }
        config["provider_timeout_ms"] = json!(ms);
    }
    if a.on("--allow-remote") {
        config["allow_remote"] = json!(true)
    }
    if a.on("--no-network") {
        config["no_network"] = json!(true)
    }
    if a.on("--offline") {
        config["offline"] = json!(true)
    }
    if a.on("--online-research") {
        if a.on("--offline") || a.on("--no-network") {
            return fail("ONLINE_CONFLICTS_WITH_OFFLINE");
        }
        config["online_research"] = json!(true);
        config["offline"] = json!(false)
    }
    if a.on("--require-professional-reference") {
        config["require_professional_reference"] = json!(true)
    }
    for (k, opt) in [
        ("calls", "--max-calls"),
        ("minutes", "--max-minutes"),
        ("final_seconds", "--final-seconds"),
        ("tokens", "--max-tokens"),
        ("turns", "--max-turns"),
        ("cost_micros", "--max-cost-micros"),
    ] {
        if let Some(n) = a.val(opt) {
            let n: u64 = n.parse()?;
            config["limits"][k] = json!(n)
        }
    }
    if let Some(file) = a.val("--reference-manifest") {
        let path = Path::new(file).canonicalize()?;
        let mut v = get(&path)?;
        let file = text(&v, "file")?;
        if Path::new(file).components().count() != 1
            || !file.ends_with(".png")
            || file.contains(['/', '\\'])
        {
            return fail("REFERENCE_FILENAME_REQUIRED");
        }
        let full = path.parent().ok_or("REFERENCE_PARENT")?.join(file);
        let b = bounded(&full, 4 * 1024 * 1024)?;
        v["path"] = json!(full);
        v["sha256"] = json!(digest(&b));
        config["reference"] = v;
    }
    if a.on("--allow-reference-upload") {
        config["allow_reference_upload"] = json!(true)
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
    if matches!(mode, Mode::Create | Mode::Redesign) && !a.on("--pr1") {
        return Ok((3, studio::open(&p, &sid, &brief, mode, &config)?));
    }
    let v = app::start(&p, &sid, &brief, mode, false, Some(&config))?;
    if v["state"] == "cancelled" {
        return Ok((130, v));
    }
    let ver = v["verdict"].as_str().unwrap_or("OPEN").parse::<Verdict>()?;
    if a.on("--apply") && ver == Verdict::Pass {
        if !matches!(mode, Mode::Create | Mode::Redesign) {
            return fail("MODE_CANNOT_APPLY");
        }
        let rid = text(&v, "run_id")?;
        let scoped = assets::allowed(&p, rid)?;
        let x = p.store()?.apply(rid, "baseline", &scoped)?;
        return Ok((0, json!({"result":v,"applied":x})));
    }
    Ok((ver.exit_code(), v))
}
pub fn run_cli(argv: Vec<OsString>) -> i32 {
    let args: Result<Vec<String>, _> = argv.into_iter().map(OsString::into_string).collect();
    let Ok(args) = args else {
        eprintln!("Argomento non UTF-8");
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
                eprintln!("Errore: {code}");
                if code == FINAL_SECONDS_REQUIRES_PR1 {
                    eprintln!("{STUDIO_BUDGET_HELP}");
                }
            }
            2
        }
    }
}
