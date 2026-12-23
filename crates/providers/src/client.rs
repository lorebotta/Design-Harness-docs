use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::json;
use std::ffi::OsString;

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use windows::codex;
#[cfg(windows)]
use windows::run;

/// Open the official program where the person can see it, to sign in or update.
/// It keeps their environment, minus the settings the design requests never see:
/// otherwise it could sign in somewhere those requests do not look.
pub(super) fn show(program: &Path, args: &[&str]) -> R<()> {
    let mut env: Vec<_> = std::env::vars_os()
        .filter(|(k, _)| {
            let k = k.to_string_lossy().to_ascii_uppercase();
            !["ANTHROPIC_", "CLAUDE", "OPENAI_", "CODEX_"]
                .iter()
                .any(|p| k.starts_with(p))
        })
        .collect();
    // What npm's own shim tells Codex, so that it knows how to update itself.
    if let Some(package) = program
        .ancestors()
        .find(|p| p.ends_with("node_modules/@openai/codex"))
    {
        env.push(("CODEX_MANAGED_BY_NPM".into(), "1".into()));
        env.push(("CODEX_MANAGED_PACKAGE_ROOT".into(), package.into()));
    }
    #[cfg(windows)]
    return windows::console(program, &strings(args), &env);
    // shortcut: outside Windows only the browser page appears, no terminal, until
    // the window is used on Linux by somebody who needs to paste a code.
    #[cfg(not(windows))]
    {
        use std::os::unix::process::CommandExt;
        Command::new(program)
            .args(args)
            .env_clear()
            .envs(env)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .map(drop)
            .map_err(|_| {
                err(
                    "CLI_START_FAILED",
                    tr(
                        "Avvio della CLI non riuscito.",
                        "The CLI could not be started.",
                    ),
                )
            })
    }
}

#[cfg(any(unix, test))]
use std::process::{Command, Stdio};
use std::{
    io::{Read, Write},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
};
const CAP: usize = 4 * 1024 * 1024;
/// Claude Code with none of the person's tools, hooks, servers or saved sessions.
const CLAUDE_ALONE: [&str; 13] = [
    "-p",
    "--permission-mode",
    "dontAsk",
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    "{\"mcpServers\":{}}",
    "--setting-sources",
    "",
    "--settings",
    "{\"disableAllHooks\":true}",
    "--disable-slash-commands",
];
#[cfg(windows)]
const CODEX: &str = "vendor/x86_64-pc-windows-msvc/bin/codex.exe";
/// npm puts only .cmd shims on PATH. The signed program is inside the package
/// next to them, so no shim and no shell ever has to run.
#[cfg(windows)]
fn packaged(dir: &Path, name: &str) -> Vec<PathBuf> {
    let modules = dir.join("node_modules");
    if name == "codex" {
        vec![
            modules
                .join("@openai/codex/node_modules/@openai/codex-win32-x64")
                .join(CODEX),
            modules.join("@openai/codex-win32-x64").join(CODEX),
        ]
    } else {
        vec![modules.join("@anthropic-ai/claude-code/bin/claude.exe")]
    }
}
const STREAM: [&str; 5] = [
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
];
/// Avoid resolving an executable relative to a project-controlled cwd or
/// invoking a shell or .cmd shim. PATH must come from the trusted launcher.
pub(super) fn resolve(name: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&paths).filter(|p| p.is_absolute()) {
        #[cfg(windows)]
        let places = {
            let mut places = vec![dir.join(format!("{name}.exe"))];
            places.extend(packaged(&dir, name));
            places
        };
        #[cfg(not(windows))]
        let places = [dir.join(name)];
        for p in places {
            let Ok(m) = std::fs::metadata(&p) else {
                continue;
            };
            if !m.is_file() {
                continue;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if m.permissions().mode() & 0o111 == 0 {
                    continue;
                }
            }
            if let Ok(p) = p.canonicalize() {
                return Some(p);
            }
        }
    }
    None
}
fn named(q: &ProviderRequest) -> &'static str {
    if q.provider == Provider::Codex {
        "codex"
    } else {
        "claude"
    }
}
pub(super) fn generate(
    q: &ProviderRequest,
    img: &[Image],
    c: &CancelToken,
    d: Instant,
) -> R<(Value, Usage)> {
    let program = resolve(named(q)).ok_or_else(|| {
        err(
            "CLI_MISSING",
            tr(
                "Installa la CLI ufficiale scelta e riprova.",
                "Install the official CLI you chose and try again.",
            ),
        )
    })?;
    #[cfg(windows)]
    if q.provider == Provider::Codex {
        let job = codex::Job {
            prompt: q.prompt.clone(),
            schema: Some(q.schema.clone()),
            images: img.iter().map(|x| (x.ext, x.bytes.clone())).collect(),
        };
        let token = c.clone();
        let r = codex::ask(
            &program,
            q.model.clone(),
            q.effort.clone(),
            job,
            d,
            move || token.is_cancelled(),
        )?;
        return Ok((
            serde_json::from_str(&r.text).map_err(|_| {
                err(
                    "OUTPUT_SCHEMA_INVALID",
                    tr("Testo finale non JSON.", "The final text is not JSON."),
                )
            })?,
            Usage {
                input_tokens: r.input_tokens,
                output_tokens: r.output_tokens,
                cost_known: false,
                model: Some(format!("{} {}", r.model, r.effort)),
            },
        ));
    }
    using(&program, q, img, c, d)
}
fn using(
    program: &Path,
    q: &ProviderRequest,
    img: &[Image],
    c: &CancelToken,
    d: Instant,
) -> R<(Value, Usage)> {
    // Private, ephemeral and outside the target checkout. No inherited project
    // hooks, MCP configuration, docs, or transcripts belong in a blind review.
    let temp = tempfile::Builder::new()
        .prefix("design-harness-role-")
        .tempdir()
        .map_err(|_| {
            err(
                "STAGING_FAILED",
                tr(
                    "Cartella temporanea non disponibile.",
                    "Temporary folder not available.",
                ),
            )
        })?;
    let cwd = temp.path();
    let mut args = vec![];
    let input;
    if q.provider == Provider::Codex {
        let schema = cwd.join("output.schema.json");
        std::fs::write(&schema, q.schema.to_string()).map_err(|_| {
            err(
                "STAGING_FAILED",
                tr(
                    "Impossibile scrivere lo schema temporaneo.",
                    "The temporary schema could not be written.",
                ),
            )
        })?;
        args.extend(strings(&[
            "exec",
            "--ignore-user-config",
            "--ignore-rules",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "--json",
            "-c",
            "forced_login_method=\"chatgpt\"",
            "-c",
            "approval_policy=\"never\"",
            "-c",
            "web_search=\"disabled\"",
            "-c",
            "features.shell_tool=false",
            "-c",
            "features.view_image=false",
            "-c",
            "features.skill_mcp_dependency_install=false",
            "-c",
            "mcp_servers={}",
            "--output-schema",
        ]));
        args.push(schema.into_os_string());
        for (i, x) in img.iter().enumerate() {
            let f = cwd.join(format!("evidence-{i}.{}", x.ext));
            std::fs::write(&f, &x.bytes).map_err(|_| {
                err(
                    "STAGING_FAILED",
                    tr(
                        "Impossibile preparare la prova visiva.",
                        "The visual evidence could not be prepared.",
                    ),
                )
            })?;
            args.push("-i".into());
            args.push(f.into_os_string())
        }
        if let Some(model) = &q.model {
            args.push("--model".into());
            args.push(model.into())
        }
        if let Some(effort) = &q.effort {
            args.push("-c".into());
            args.push(format!("model_reasoning_effort=\"{effort}\"").into());
        }
        args.push("-".into());
        input = q.prompt.as_bytes().to_vec();
    } else {
        signed_in(program, cwd, c, d)?;
        args.extend(strings(&CLAUDE_ALONE));
        args.extend(strings(&[
            "--no-session-persistence",
            "--max-turns",
            "2",
            "--json-schema",
        ]));
        args.push(q.schema.to_string().into());
        if let Some(model) = &q.model {
            args.push("--model".into());
            args.push(model.into())
        }
        if let Some(effort) = &q.effort {
            args.push("--effort".into());
            args.push(effort.into())
        }
        if img.is_empty() {
            args.extend(strings(&["--output-format", "json"]));
            input = q.prompt.as_bytes().to_vec()
        } else {
            args.extend(strings(&STREAM));
            let mut blocks = vec![json!({"type":"text","text":q.prompt})];
            for x in img {
                blocks.push(json!({"type":"image","source":{"type":"base64","media_type":x.mime,"data":STANDARD.encode(&x.bytes)}}))
            }
            input = format!(
                "{}\n",
                json!({"type":"user","message":{"role":"user","content":blocks}})
            )
            .into_bytes();
        }
    }
    let (rc, stdout, stderr) = run(program, &args, &input, cwd, c, d)?;
    if !rc.success() {
        return Err(if q.provider == Provider::Claude {
            claude_failure(&stderr, &stdout)
        } else {
            classify(&stderr, &stdout)
        });
    }
    if q.provider == Provider::Codex {
        codex_response(&stdout)
    } else {
        claude_response(&stdout, !img.is_empty())
    }
}
// Accept only the personal subscription sign-in: an API key bills differently.
fn signed_in(program: &Path, cwd: &Path, c: &CancelToken, d: Instant) -> R<()> {
    let status = run(program, &strings(&["auth", "status"]), &[], cwd, c, d)?;
    if !status.0.success() {
        return Err(err(
            "AUTH_REQUIRED",
            tr(
                "Accedi tu a Claude Code tramite la CLI ufficiale.",
                "Sign in to Claude Code yourself, through the official CLI.",
            ),
        ));
    }
    let signed: Value = serde_json::from_slice(&status.1).map_err(|_| {
        err(
            "AUTH_METHOD_UNVERIFIED",
            tr(
                "Questa CLI non dichiara il metodo di accesso; aggiornarla prima di procedere.",
                "This CLI does not state how it signed in; update it before going on.",
            ),
        )
    })?;
    if signed.get("loggedIn") == Some(&Value::Bool(false)) || signed["authMethod"] == "none" {
        return Err(err(
            "AUTH_REQUIRED",
            tr(
                "Accedi dalla CLI ufficiale.",
                "Sign in from the official CLI.",
            ),
        ));
    }
    if signed["authMethod"] != "claude.ai" {
        return Err(err(
            "AUTH_METHOD_UNVERIFIED",
            tr(
                "È richiesto l’accesso personale dall’app Claude Code; nessun passaggio automatico a crediti API.",
                "A personal sign-in from the Claude Code app is required; there is no automatic switch to API credits.",
            ),
        ));
    }
    Ok(())
}
/// Checks the sign-in, then asks the client itself which models and levels this
/// account has. No turn is started, and the account details stay out.
pub(super) fn claude_models(program: &Path, c: &CancelToken, d: Instant) -> R<Value> {
    let temp = tempfile::tempdir().map_err(|_| {
        err(
            "STAGING_FAILED",
            tr(
                "Cartella temporanea non disponibile.",
                "Temporary folder not available.",
            ),
        )
    })?;
    signed_in(program, temp.path(), c, d)?;
    let mut args = strings(&CLAUDE_ALONE);
    args.push("--no-session-persistence".into());
    args.extend(strings(&STREAM));
    let ask =
        json!({"type":"control_request","request_id":"models","request":{"subtype":"initialize"}});
    let (_, stdout, _) = run(
        program,
        &args,
        format!("{ask}\n").as_bytes(),
        temp.path(),
        c,
        d,
    )?;
    Ok(claude_offered(&stdout))
}
/// Empty when an older client does not know the question: the person can still
/// write a name.
fn claude_offered(stdout: &[u8]) -> Value {
    let reply = stdout
        .split(|&b| b == b'\n')
        .filter_map(|l| serde_json::from_slice::<Value>(l).ok())
        .find(|v| v["type"] == "control_response");
    let rows = reply
        .as_ref()
        .and_then(|v| v.pointer("/response/response/models")?.as_array())
        .map_or(&[][..], Vec::as_slice);
    // `default` is not a model: it says which of the others is used without a choice.
    let usual = rows
        .iter()
        .find(|m| m["value"] == "default")
        .map(|m| &m["resolvedModel"]);
    let mut seen = false;
    rows.iter()
        .filter(|m| m["value"].is_string() && m["value"] != "default")
        .map(|m| {
            let default = !seen && usual.is_some_and(|u| u.is_string() && *u == m["resolvedModel"]);
            seen |= default;
            json!({"model":m["value"],"name":m["displayName"],"default":default,"effort":null,
                "efforts":m["supportedEffortLevels"].as_array().cloned().unwrap_or_default()})
        })
        .collect()
}
fn strings(args: &[&str]) -> Vec<OsString> {
    args.iter().map(OsString::from).collect()
}
/// Read the client's own verdict. The rest of its output is full of random
/// identifiers, where `401` turns up by chance and once meant "sign in again".
fn claude_failure(stderr: &[u8], stdout: &[u8]) -> ProviderError {
    let result = stdout
        .split(|&b| b == b'\n')
        .filter_map(|l| serde_json::from_slice::<Value>(l).ok())
        .rfind(|v| v["type"] == "result");
    let Some(result) = result else {
        return classify(stderr, stdout);
    };
    match result["api_error_status"].as_u64() {
        Some(401) => classify(b"unauthorized", b""),
        Some(404) => err(
            "MODEL_UNAVAILABLE",
            tr(
                "Il modello scelto non esiste o non è disponibile per il tuo account.",
                "The chosen model does not exist or is not available to your account.",
            ),
        ),
        Some(429) => classify(b"rate limit", b""),
        Some(500..) => classify(b"temporarily unavailable", b""),
        _ => classify(
            stderr,
            format!("{} {}", result["result"], result["errors"]).as_bytes(),
        ),
    }
}
fn classify(stderr: &[u8], stdout: &[u8]) -> ProviderError {
    // Never return raw logs: they may hold prompts, emails, paths or account data.
    let s = format!(
        "{} {}",
        String::from_utf8_lossy(stderr),
        String::from_utf8_lossy(stdout)
    )
    .to_lowercase();
    // A status is a number on its own, not three digits inside an identifier.
    let status = |n: &str| {
        s.split(|c: char| !c.is_ascii_alphanumeric())
            .any(|w| w == n)
    };
    if status("429")
        || [
            "rate_limit",
            "rate limit",
            "quota",
            "usage limit",
            "insufficient credits",
        ]
        .iter()
        .any(|w| s.contains(w))
    {
        err(
            "QUOTA_EXHAUSTED",
            tr(
                "Limite del provider raggiunto: nessun fallback a pagamento.",
                "Provider limit reached: no paid fallback.",
            ),
        )
    } else if status("401")
        || [
            "unauthorized",
            "not logged in",
            "not authenticated",
            "login required",
            "sign in",
            "authentication",
        ]
        .iter()
        .any(|w| s.contains(w))
    {
        err(
            "AUTH_REQUIRED",
            tr(
                "Accedi dalla CLI ufficiale; non inviare credenziali a Design Harness.",
                "Sign in from the official CLI; never send credentials to Design Harness.",
            ),
        )
    } else if [
        "unknown option",
        "unexpected argument",
        "unknown argument",
        "unrecognized option",
    ]
    .iter()
    .any(|w| s.contains(w))
    {
        err(
            "CLI_INCOMPATIBLE",
            tr(
                "La versione installata non supporta i parametri richiesti.",
                "The installed version does not support the required parameters.",
            ),
        )
    } else if status("503")
        || ["temporarily unavailable", "connection reset"]
            .iter()
            .any(|w| s.contains(w))
    {
        err(
            "PROVIDER_TRANSIENT",
            tr(
                "Il servizio non è temporaneamente disponibile.",
                "The service is temporarily unavailable.",
            ),
        )
    } else {
        err(
            "PROVIDER_ERROR",
            tr(
                "Il provider ha rifiutato l’operazione.",
                "The provider refused the operation.",
            ),
        )
    }
}
fn bad() -> ProviderError {
    err(
        "PROTOCOL_ERROR",
        tr(
            "Risposta CLI incompleta o incompatibile.",
            "The CLI answer is incomplete or incompatible.",
        ),
    )
}
fn decode(bytes: &[u8]) -> R<Value> {
    serde_json::from_slice(bytes).map_err(|_| bad())
}
fn codex_response(bytes: &[u8]) -> R<(Value, Usage)> {
    let mut last = None;
    let mut completed = false;
    let mut usage = Usage::default();
    for line in bytes
        .split(|&b| b == b'\n')
        .filter(|l| !l.iter().all(u8::is_ascii_whitespace))
    {
        let event = decode(line)?;
        if completed {
            return Err(bad());
        }
        match event["type"].as_str() {
            Some("turn.failed" | "error") => return Err(classify(&[], line)),
            Some("item.completed")
                if event.pointer("/item/type") == Some(&json!("agent_message")) =>
            {
                last = Some(
                    event
                        .pointer("/item/text")
                        .and_then(Value::as_str)
                        .ok_or_else(bad)?
                        .to_owned(),
                );
            }
            Some("turn.completed") => {
                completed = true;
                usage.input_tokens = event.pointer("/usage/input_tokens").and_then(Value::as_u64);
                usage.output_tokens = event
                    .pointer("/usage/output_tokens")
                    .and_then(Value::as_u64);
            }
            Some(_) => {}
            None => return Err(bad()),
        }
    }
    if !completed {
        return Err(bad());
    }
    let text = last.ok_or_else(bad)?;
    Ok((
        serde_json::from_str(&text).map_err(|_| {
            err(
                "OUTPUT_SCHEMA_INVALID",
                tr("Testo finale non JSON.", "The final text is not JSON."),
            )
        })?,
        usage,
    ))
}
fn claude_response(bytes: &[u8], stream: bool) -> R<(Value, Usage)> {
    let v = if stream {
        let mut result = None;
        for line in bytes
            .split(|&b| b == b'\n')
            .filter(|l| !l.iter().all(u8::is_ascii_whitespace))
        {
            let v = decode(line)?;
            if v["type"] == "result" && result.replace(v).is_some() {
                return Err(bad());
            }
        }
        result.ok_or_else(bad)?
    } else {
        decode(bytes)?
    };
    if v["type"] != "result" {
        return Err(bad());
    }
    if v["is_error"] == true || v["subtype"] != "success" {
        return Err(claude_failure(&[], &v.to_string().into_bytes()));
    }
    let out = v
        .get("structured_output")
        .ok_or_else(|| {
            err(
                "OUTPUT_SCHEMA_INVALID",
                tr(
                    "Risposta strutturata mancante.",
                    "The structured answer is missing.",
                ),
            )
        })?
        .clone();
    Ok((
        out,
        Usage {
            input_tokens: v.pointer("/usage/input_tokens").and_then(Value::as_u64),
            output_tokens: v.pointer("/usage/output_tokens").and_then(Value::as_u64),
            cost_known: false,
            // The client names the model(s) that answered as keys of this map.
            model: v["modelUsage"]
                .as_object()
                .and_then(|m| m.keys().next().cloned()),
        },
    ))
}
fn drain(mut pipe: impl Read, flag: Arc<AtomicBool>) -> Vec<u8> {
    let mut out = vec![];
    let mut buf = [0; 8192];
    loop {
        match pipe.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if out.len() + n > CAP {
                    flag.store(true, Ordering::SeqCst);
                    break;
                }
                out.extend_from_slice(&buf[..n]);
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => {
                flag.store(true, Ordering::SeqCst);
                break;
            }
        }
    }
    out
}
#[cfg(unix)]
fn run(
    program: &Path,
    args: &[OsString],
    input: &[u8],
    cwd: &Path,
    c: &CancelToken,
    d: Instant,
) -> R<(std::process::ExitStatus, Vec<u8>, Vec<u8>)> {
    use std::os::unix::process::CommandExt;
    tick(c, d)?;
    let mut cmd = Command::new(program);
    cmd.args(args)
        .current_dir(cwd)
        .env_clear()
        .env("LC_ALL", "C")
        .env("NO_COLOR", "1");
    // Auth is intentionally retained only through official CLI-owned storage.
    // No API keys, base URLs, proxy settings, agent plugins, tokens or SSH agent
    // are copied. The CLI alone owns sign-in, tokens and token refresh.
    for k in [
        "PATH",
        "HOME",
        "TMPDIR",
        "XDG_RUNTIME_DIR",
        "DBUS_SESSION_BUS_ADDRESS",
        "SYSTEMROOT",
    ] {
        if let Some(v) = std::env::var_os(k) {
            cmd.env(k, v);
        }
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    // A freshly installed executable can briefly be ETXTBSY. No child was
    // created on this OS error, so a single start retry cannot duplicate a call.
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) if e.raw_os_error() == Some(libc::ETXTBSY) => {
            thread::sleep(Duration::from_millis(25));
            tick(c, d)?;
            cmd.spawn().map_err(|_| {
                err(
                    "CLI_START_FAILED",
                    tr(
                        "Avvio della CLI non riuscito.",
                        "The CLI could not be started.",
                    ),
                )
            })?
        }
        Err(_) => {
            return Err(err(
                "CLI_START_FAILED",
                tr(
                    "Avvio della CLI non riuscito.",
                    "The CLI could not be started.",
                ),
            ));
        }
    };
    let pid = child.id() as i32;
    let limit = Arc::new(AtomicBool::new(false));
    let o = child.stdout.take().unwrap();
    let e = child.stderr.take().unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let data = input.to_vec();
    thread::scope(|s| {
        let so = s.spawn(|| drain(o, limit.clone()));
        let se = s.spawn(|| drain(e, limit.clone()));
        let si = s.spawn(move || stdin.write_all(&data));
        let end = loop {
            if let Err(e) = tick(c, d) {
                break Err(e);
            }
            if limit.load(Ordering::SeqCst) {
                break Err(err(
                    "OUTPUT_LIMIT",
                    tr("Output CLI oltre il limite.", "CLI output over the limit."),
                ));
            }
            match child.try_wait() {
                Ok(Some(st)) => break Ok(st),
                Ok(None) => thread::sleep(Duration::from_millis(12)),
                Err(_) => break Err(bad()),
            }
        };
        // Kill any descendants that retained a pipe even if the parent exited.
        // SAFETY: this PID is the new process group explicitly requested above.
        unsafe {
            libc::kill(-pid, libc::SIGKILL);
        }
        let _ = child.wait();
        let write_ok = si.join().map_err(|_| bad())?;
        let stdout = so.join().map_err(|_| bad())?;
        let stderr = se.join().map_err(|_| bad())?;
        let status = end?;
        if limit.load(Ordering::SeqCst) {
            return Err(err(
                "OUTPUT_LIMIT",
                tr("Output CLI oltre il limite.", "CLI output over the limit."),
            ));
        }
        if status.success() && write_ok.is_err() {
            return Err(bad());
        }
        Ok((status, stdout, stderr))
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_random_identifier_is_not_an_error_code() {
        let result = |status: Value, text: &str| {
            format!(
                "{}\n{}\n",
                json!({"type":"system","session_id":"96c2e111-3346-4102-a2c3-3db40142f373","id":"1429ca24-c510-4ad4-9a41-400220000000"}),
                json!({"type":"result","subtype":"success","is_error":true,"api_error_status":status,"result":text})
            )
        };
        for (status, text, code) in [
            (
                json!(404),
                "There's an issue with the selected model",
                "MODEL_UNAVAILABLE",
            ),
            (json!(401), "x", "AUTH_REQUIRED"),
            (json!(429), "x", "QUOTA_EXHAUSTED"),
            (json!(529), "x", "PROVIDER_TRANSIENT"),
            (Value::Null, "Not logged in", "AUTH_REQUIRED"),
            (Value::Null, "x", "PROVIDER_ERROR"),
        ] {
            assert_eq!(
                claude_failure(b"", result(status, text).as_bytes()).code,
                code
            );
        }
        assert_eq!(classify(b"API Error: 401 x", b"").code, "AUTH_REQUIRED");
        assert_eq!(classify(b"4102-3db40142f373", b"").code, "PROVIDER_ERROR");
    }
    #[test]
    fn claude_names_its_own_models_and_levels() {
        let reply = json!({"type":"control_response","response":{"subtype":"success","response":{
            "account":{"email":"PRIVATE"},"models":[
            {"value":"default","resolvedModel":"claude-b","displayName":"Default"},
            {"value":"a","resolvedModel":"claude-a","displayName":"A","supportedEffortLevels":["low","max"]},
            {"value":"b","resolvedModel":"claude-b","displayName":"B"},
            {"value":"claude-b","resolvedModel":"claude-b","displayName":"B again"}]}}});
        let rows = claude_offered(format!("{{\"type\":\"system\"}}\n{reply}\n").as_bytes());
        assert_eq!(
            rows,
            json!([{"model":"a","name":"A","default":false,"effort":null,"efforts":["low","max"]},
                {"model":"b","name":"B","default":true,"effort":null,"efforts":[]},
                {"model":"claude-b","name":"B again","default":false,"effort":null,"efforts":[]}])
        );
        assert_eq!(claude_offered(b"unknown\n"), json!([]));
    }
    #[test]
    fn final_only() {
        let v=b"{\"type\":\"item.completed\",\"item\":{\"type\":\"agent_message\",\"text\":\"{\\\"ok\\\":true}\"}}\n{\"type\":\"turn.completed\",\"usage\":{\"output_tokens\":1}}\n";
        assert_eq!(codex_response(v).unwrap().0["ok"], true);
        assert!(codex_response(&v[..40]).is_err());
        assert!(codex_response(b"{\"type\":\"turn.failed\",\"error\":\"429\"}\n").is_err());
        assert!(
            claude_response(
                b"{\"type\":\"result\",\"subtype\":\"success\",\"result\":\"{}\"}",
                false
            )
            .is_err()
        );
    }
}

#[cfg(all(test, unix))]
mod executable_tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    fn fixture(src: &str) -> (tempfile::TempDir, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("official-client-fixture");
        std::fs::write(&p, format!("#!/bin/sh\nset -eu\n{src}\n")).unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o700)).unwrap();
        (d, p)
    }
    #[test]
    fn codex_contract_argv_and_stdin() {
        let (_d, p) = fixture(
            r#"test "$1" = exec
test -z "${OPENAI_API_KEY:-}"
test ! -e .git
case " $* " in *" --sandbox read-only "*) ;; *) exit 11;; esac
arg=; for val in "$@"; do if [ "$arg" = --output-schema ]; then test -f "$val"; grep -q required "$val"; fi; arg="$val"; done
p=$(cat); test "$p" = 'Titolo; $(not-a-command) "reale"'
printf '%s\n' '{"type":"item.completed","item":{"type":"agent_message","text":"{\"title\":\"Fatto\"}"}}' '{"type":"turn.completed","usage":{"input_tokens":8,"output_tokens":2}}'"#,
        );
        let q = ProviderRequest::new(
            Provider::Codex,
            r#"Titolo; $(not-a-command) "reale""#,
            json!({"type":"object","required":["title"]}),
        );
        let (v, u) = using(
            &p,
            &q,
            &[],
            &Default::default(),
            Instant::now() + Duration::from_secs(3),
        )
        .unwrap();
        assert_eq!(v["title"], "Fatto");
        assert_eq!(u.input_tokens, Some(8));
    }
    #[test]
    fn claude_subscription_result_not_intermediate_log() {
        let (_d, p) = fixture(
            r#"if [ "$1" = auth ]; then printf '%s\n' '{"loggedIn":true,"authMethod":"claude.ai"}'; exit; fi
test "$1" = -p; case " $* " in *" --no-session-persistence "*) ;; *) exit 22;; esac
test "$(cat)" = 'Test italiano'; printf '%s\n' '{"type":"result","subtype":"success","result":"DONOTUSE","structured_output":{"text":"ok"},"usage":{"output_tokens":4}}'"#,
        );
        let q = ProviderRequest::new(Provider::Claude, "Test italiano", json!({}));
        let (v, u) = using(
            &p,
            &q,
            &[],
            &Default::default(),
            Instant::now() + Duration::from_secs(2),
        )
        .unwrap();
        assert_eq!(v["text"], "ok");
        assert_eq!(u.output_tokens, Some(4));
    }
    #[test]
    fn refuse_cli_key_instead_of_switching_billing() {
        let (_d, p) = fixture(
            r#"if [ "$1" = auth ]; then echo '{"loggedIn":true,"authMethod":"api_key"}'; else exit 112; fi"#,
        );
        let q = ProviderRequest::new(Provider::Claude, "brief", json!({}));
        assert_eq!(
            using(
                &p,
                &q,
                &[],
                &Default::default(),
                Instant::now() + Duration::from_secs(1)
            )
            .unwrap_err()
            .code,
            "AUTH_METHOD_UNVERIFIED"
        );
    }
    #[test]
    fn classify_quota_and_hide_logs() {
        let (_d, p) = fixture("cat >/dev/null; echo '429 PRIVATE-CONTENT' >&2; exit 2");
        let q = ProviderRequest::new(Provider::Codex, "brief", json!({}));
        let e = using(
            &p,
            &q,
            &[],
            &Default::default(),
            Instant::now() + Duration::from_secs(1),
        )
        .unwrap_err();
        assert_eq!(e.code, "QUOTA_EXHAUSTED");
        assert!(!e.to_string().contains("PRIVATE"));
    }
    #[test]
    fn deadline_kills_process_tree_and_cancellation_returns() {
        let (_d, p) = fixture("sleep 20 & wait");
        let q = ProviderRequest::new(Provider::Codex, "brief", json!({}));
        let t = Instant::now();
        assert_eq!(
            using(
                &p,
                &q,
                &[],
                &Default::default(),
                t + Duration::from_millis(100)
            )
            .unwrap_err()
            .code,
            "PROVIDER_TIMEOUT"
        );
        assert!(t.elapsed() < Duration::from_secs(2));
        let c = CancelToken::default();
        let w = c.clone();
        let trigger = thread::spawn(move || {
            thread::sleep(Duration::from_millis(100));
            w.cancel();
        });
        assert_eq!(
            using(&p, &q, &[], &c, Instant::now() + Duration::from_secs(3))
                .unwrap_err()
                .code,
            "CANCELLED"
        );
        trigger.join().unwrap();
    }
    #[test]
    fn claude_blind_visual_input_reaches_stdin_not_tools() {
        let (_d, p) = fixture(
            r#"if [ "$1" = auth ]; then echo '{"loggedIn":true,"authMethod":"claude.ai"}'; exit; fi
p=$(cat); case "$p" in *'image/png'*'base64'*) ;; *'base64'*'image/png'*) ;; *) exit 88;; esac
printf '%s\n' '{"type":"system","subtype":"init"}' '{"type":"result","subtype":"success","structured_output":{"ok":true}}'"#,
        );
        let q = ProviderRequest::new(Provider::Claude, "Inspect", json!({}));
        let img = Image {
            mime: "image/png",
            ext: "png",
            bytes: vec![1, 2, 3],
        };
        assert_eq!(
            using(
                &p,
                &q,
                &[img],
                &Default::default(),
                Instant::now() + Duration::from_secs(2)
            )
            .unwrap()
            .0["ok"],
            true
        )
    }
}

// std's spawn passes on every inheritable handle in the process, including the
// one the supervisor's isolation test creates on purpose.
#[cfg(all(test, windows))]
static ORDINARY_SPAWN: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(all(test, windows))]
mod simulated_claude {
    use super::*;

    // A stand-in program compiled on the spot. It checks what the adapter sends
    // and answers in the documented result format; no account and no network.
    const SOURCE: &str = r##"
use std::io::Read;
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mode = std::fs::read_to_string(std::env::current_exe().unwrap().with_extension("mode")).unwrap();
    if args == ["auth", "status"] {
        let method = if mode == "key" { "api_key" } else { "claude.ai" };
        println!("{{\"loggedIn\":{},\"authMethod\":\"{method}\"}}", mode != "out");
        return;
    }
    let has = |flag: &str, value: &str| args.windows(2).any(|w| w[0] == flag && w[1] == value);
    assert!(args[0] == "-p" && has("--tools", "") && has("--setting-sources", "") && has("--effort", "medium"));
    assert!(std::env::var_os("ANTHROPIC_API_KEY").is_none());
    let mut input = String::new();
    std::io::stdin().read_to_string(&mut input).unwrap();
    assert!(input.contains("image/png") && input.contains("Guarda"));
    if mode == "quota" { eprintln!("usage limit PRIVATE"); std::process::exit(1); }
    println!("{{\"type\":\"system\"}}");
    println!("{{\"type\":\"result\",\"subtype\":\"success\",\"structured_output\":{{\"ok\":true}},\"usage\":{{\"input_tokens\":9,\"output_tokens\":2}},\"modelUsage\":{{\"claude-test\":{{}}}}}}");
}
"##;

    #[test]
    fn only_the_personal_sign_in_reaches_a_design_request() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("client.rs");
        let program = dir.path().join("client.exe");
        std::fs::write(&source, SOURCE).unwrap();
        let built = {
            let _alone = ORDINARY_SPAWN.lock().unwrap();
            Command::new("rustc")
                .arg(&source)
                .arg("-o")
                .arg(&program)
                .stderr(Stdio::inherit())
                .status()
                .unwrap()
        };
        assert!(built.success());
        let mut q = ProviderRequest::new(Provider::Claude, "Guarda", json!({}));
        q.effort = Some("medium".into());
        let ask = |mode: &str| {
            std::fs::write(program.with_extension("mode"), mode).unwrap();
            let img = Image {
                mime: "image/png",
                ext: "png",
                bytes: vec![1, 2, 3],
            };
            let until = Instant::now() + Duration::from_secs(20);
            using(&program, &q, &[img], &Default::default(), until)
        };
        let (value, usage) = ask("ok").unwrap();
        assert_eq!(value["ok"], true);
        assert_eq!(usage.model.as_deref(), Some("claude-test"));
        assert_eq!(ask("key").unwrap_err().code, "AUTH_METHOD_UNVERIFIED");
        assert_eq!(ask("out").unwrap_err().code, "AUTH_REQUIRED");
        let limited = ask("quota").unwrap_err();
        assert_eq!(limited.code, "QUOTA_EXHAUSTED");
        assert!(!limited.to_string().contains("PRIVATE"));
    }
}
