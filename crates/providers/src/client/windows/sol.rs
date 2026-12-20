//! Test-only Codex App Server transport. No exec, API keys, command shims or fallback.
use super::*;

pub const MODEL: &str = "gpt-6.2-sol";
pub const EFFORT: &str = "high";

use std::io::{BufRead, BufReader, PipeReader, PipeWriter};

// A live trial is limited to the included individual plan with no extra credits.
// Unknown permissions, additional quota pools and exhausted windows fail closed.
fn available(v: &Value) -> bool {
    let pools = &v["rateLimitsByLimitId"];
    let pool = &pools["codex"];
    let open = |window: &Value| window["usedPercent"].as_u64().is_some_and(|x| x < 100);
    v["ordinaryUsageAllowed"] == true
        && pools.as_object().is_some_and(|p| p.len() == 1)
        && pool["limitId"] == "codex"
        && matches!(
            pool["planType"].as_str(),
            Some("plus" | "pro" | "prolite" | "go" | "free")
        )
        && pool["credits"]["hasCredits"] == false
        && pool["credits"]["unlimited"] == false
        && pool["spendControlReached"] == false
        && pool["rateLimitReachedType"].is_null()
        && open(&pool["primary"])
        && (pool["secondary"].is_null() || open(&pool["secondary"]))
}

fn valid_thread(v: &Value) -> bool {
    let global =
        std::env::var_os("USERPROFILE").map(|root| PathBuf::from(root).join(".codex/AGENTS.md"));
    v["model"] == MODEL
        && v["reasoningEffort"] == EFFORT
        && v["modelProvider"] == "openai"
        && v["thread"]["ephemeral"] == true
        && v["serviceTier"] == "default"
        && v["sandbox"]["type"] == "readOnly"
        && v["sandbox"]["networkAccess"] == false
        && v["approvalPolicy"] == "never"
        && v["instructionSources"].as_array().is_some_and(|files| {
            files.iter().all(|f| {
                f.as_str()
                    .is_some_and(|file| Some(Path::new(file)) == global.as_deref())
            })
        })
}

fn guard(ok: bool, code: &str) -> R<()> {
    if ok {
        Ok(())
    } else {
        Err(err(
            code,
            "Prova Codex interrotta. Nessun altro modello o canale.",
        ))
    }
}

struct Connection<'a> {
    writer: PipeWriter,
    reader: BufReader<std::io::Take<PipeReader>>,
    stopped: &'a dyn Fn() -> bool,
}
impl Connection<'_> {
    fn send(&mut self, message: &Value) -> R<()> {
        // Includes initialization, the turn itself and the final quota read.
        // A revocation does not wait for the supervisor's next polling cycle.
        guard(!(self.stopped)(), "CODEX_CANCELLED")?;
        serde_json::to_writer(&mut self.writer, message).map_err(|_| bad())?;
        self.writer.write_all(b"\n").map_err(|_| bad())
    }

    fn next(&mut self) -> R<Value> {
        let mut line = Vec::new();
        self.reader
            .read_until(b'\n', &mut line)
            .map_err(|_| bad())?;
        guard(line.last() == Some(&b'\n'), "CODEX_INCOMPLETE")?;
        let event = decode(&line)?;
        guard(
            event["error"].is_null() && (event["method"].is_null() || event["id"].is_null()),
            "CODEX_PROTOCOL",
        )?;
        match event["method"].as_str() {
            Some("model/rerouted") => guard(false, "CODEX_MODEL_CHANGED")?,
            Some("error") => guard(false, "CODEX_TURN_ERROR")?,
            Some("item/started" | "item/completed") => {
                guard(
                    matches!(
                        event["params"]["item"]["type"].as_str(),
                        Some("userMessage" | "reasoning" | "agentMessage")
                    ),
                    "CODEX_UNEXPECTED_ACTION",
                )?;
            }
            _ => {}
        }
        Ok(event)
    }
    fn request(&mut self, id: u64, method: &str, params: Value) -> R<Value> {
        let mut message = json!({"id":id,"method":method});
        if !params.is_null() {
            message["params"] = params;
        }
        self.send(&message)?;
        loop {
            let mut event = self.next()?;
            if !event["id"].is_null() {
                guard(
                    event["id"] == id && event["result"].is_object(),
                    "CODEX_PROTOCOL",
                )?;
                return Ok(event["result"].take());
            }
        }
    }

    fn open(&mut self, cwd: &Path) -> R<String> {
        self.request(1,"initialize",json!({"clientInfo":{"name":"design_harness_trial","title":"Design Harness","version":"0.1.0"}}))?;
        self.send(&json!({"method":"initialized"}))?;
        let auth = self.request(2, "account/read", json!({"refreshToken":false}))?;
        guard(
            auth["account"]["type"] == "chatgpt",
            "CODEX_CHATGPT_REQUIRED",
        )?;
        let catalog = self.request(
            3,
            "model/list",
            json!({"limit":100,"includeHidden":false,"modelProvider":"openai"}),
        )?;
        guard(
            catalog["data"].as_array().is_some_and(|list| {
                list.iter().any(|m| {
                    m["model"] == MODEL
                        && m["inputModalities"].as_array().is_some_and(|k| {
                            k.contains(&json!("image")) && k.contains(&json!("text"))
                        })
                        && m["supportedReasoningEfforts"]
                            .as_array()
                            .is_some_and(|e| e.iter().any(|r| r["reasoningEffort"] == EFFORT))
                })
            }),
            "CODEX_MODEL_UNAVAILABLE",
        )?;
        let thread=self.request(4,"thread/start",json!({
            "model":MODEL,"modelProvider":"openai","ephemeral":true,"cwd":cwd,
            "sandbox":"read-only","approvalPolicy":"never","serviceTier":"default",
            "baseInstructions":"You are the visual design engine for one synthetic Design Harness test. No tools, external actions, files or other sources. Return only the requested JSON object.",
            "config":{"model_reasoning_effort":EFFORT,"project_doc_max_bytes":0}
        }))?;
        guard(valid_thread(&thread), "CODEX_THREAD_CONFIGURATION")?;
        self.quota(5)?;
        Ok(thread["thread"]["id"].as_str().ok_or_else(bad)?.to_owned())
    }
    fn quota(&mut self, id: u64) -> R<()> {
        let limits = self.request(id, "account/rateLimits/read", Value::Null)?;
        guard(available(&limits), "CODEX_PLAN_UNAVAILABLE")
    }
    fn exchange(&mut self, cwd: &Path, job: Option<Value>) -> R<Value> {
        let id = self.open(cwd)?;
        let Some(job) = job else {
            return Ok(json!({"model":MODEL,"effort":EFFORT,"ready":true}));
        };
        let images = job["images"].as_array().ok_or_else(bad)?;
        let mut input = vec![json!({"type":"text","text":job["prompt"]})];
        for (i, png) in images.iter().enumerate() {
            let bytes = STANDARD
                .decode(png.as_str().ok_or_else(bad)?)
                .map_err(|_| bad())?;
            guard(bytes.starts_with(b"\x89PNG\r\n\x1a\n"), "INVALID_IMAGE")?;
            let path = cwd.join(format!("evidence-{i}.png"));
            std::fs::write(&path, bytes).map_err(|_| start_failed())?;
            input.push(json!({"type":"localImage","path":path}));
        }
        let started = self.request(
            6,
            "turn/start",
            json!({"threadId":id,"model":MODEL,"effort":EFFORT,"input":input}),
        )?;
        let turn = started["turn"]["id"].as_str().ok_or_else(bad)?;
        let mut answer = None;
        let mut usage = None;
        loop {
            let event = self.next()?;
            let p = &event["params"];
            match event["method"].as_str() {
                Some("thread/tokenUsage/updated") if p["threadId"] == id && p["turnId"] == turn => {
                    usage = Some(p["tokenUsage"]["total"].clone());
                }
                Some("item/completed")
                    if p["threadId"] == id
                        && p["turnId"] == turn
                        && p["item"]["type"] == "agentMessage"
                        && p["item"]["phase"] != "commentary" =>
                {
                    guard(answer.is_none(), "CODEX_MULTIPLE_ANSWERS")?;
                    answer = Some(p["item"]["text"].as_str().ok_or_else(bad)?.to_owned());
                }
                Some("turn/completed") => {
                    guard(
                        p["threadId"] == id
                            && p["turn"]["id"] == turn
                            && p["turn"]["status"] == "completed",
                        "CODEX_INCOMPLETE",
                    )?;
                    break;
                }
                _ => {}
            }
        }
        let text = answer.ok_or_else(bad)?;
        let tokens = usage.ok_or_else(bad)?;
        let still_available = match self.quota(7) {
            Ok(()) => true,
            Err(error) if error.code == "CODEX_CANCELLED" => return Err(error),
            Err(_) => false,
        };
        Ok(
            json!({"model":MODEL,"effort":EFFORT,"images":images.len(),"text":text,
            "input_tokens":tokens["inputTokens"],"output_tokens":tokens["outputTokens"],
            "ordinary_usage_after":still_available}),
        )
    }
}

/// Test builds only. The caller must pass the verified Windows Store client.
/// No access token or API key enters the harness.
pub fn trial(
    job: Option<Value>,
    deadline: Instant,
    cancel: impl Fn() -> bool + Send + Sync + 'static,
) -> R<Value> {
    guard(
        std::env::var("DESIGN_HARNESS_CODEX_TRIAL").as_deref() == Ok("gpt-6.2-sol:high"),
        "CODEX_TRIAL_DISABLED",
    )?;
    let program =
        PathBuf::from(std::env::var_os("DESIGN_HARNESS_CODEX_CLIENT").ok_or_else(start_failed)?);
    let package = program
        .strip_prefix(r"C:\Program Files\WindowsApps")
        .map_err(|_| start_failed())?;
    let name = package
        .components()
        .next()
        .ok_or_else(start_failed)?
        .as_os_str()
        .to_string_lossy();
    guard(
        name.starts_with("OpenAI.Codex_")
            && name.ends_with("__2p2nqsd0c76g0")
            && package.components().count() == 4
            && package.ends_with("app/resources/codex.exe"),
        "CODEX_CLIENT_REQUIRED",
    )?;
    let work = tempfile::tempdir().map_err(|_| start_failed())?;
    let cwd = work.path().to_path_buf();
    let mut args = strings(&[
        "app-server",
        "--listen",
        "stdio://",
        "-c",
        "forced_login_method=\"chatgpt\"",
        "-c",
        "model_provider=\"openai\"",
        "-c",
        "mcp_servers={}",
        "-c",
        "model_reasoning_effort=\"high\"",
        "-c",
        "web_search=\"disabled\"",
        "-c",
        "project_doc_max_bytes=0",
    ]);
    for key in [
        "shell_tool",
        "apps",
        "plugins",
        "hooks",
        "multi_agent",
        "skill_mcp_dependency_install",
        "shell_snapshot",
        "memories",
        "image_generation",
    ] {
        args.push("-c".into());
        args.push(format!("features.{key}=false").into());
    }
    let revoked = AtomicBool::new(false);
    let stopped = Arc::new(move || {
        if revoked.load(Ordering::SeqCst) {
            return true;
        }
        if cancel() || Instant::now() >= deadline {
            revoked.store(true, Ordering::SeqCst);
        }
        revoked.load(Ordering::SeqCst)
    });
    guard(!stopped(), "CODEX_CANCELLED")?;
    let (group, child) = start(&program, &args, &cwd)?;
    let spawn::Suspended {
        process,
        primary,
        stdin,
        stdout,
        stderr,
    } = child;
    let overflow = Arc::new(AtomicBool::new(false));
    let err_limit = overflow.clone();
    let errors = thread::Builder::new()
        .spawn(move || drop(drain(stderr, err_limit)))
        .map_err(|_| start_failed())?;
    let stop_exchange = stopped.clone();
    let exchange = thread::Builder::new()
        .spawn(move || {
            let mut rpc = Connection {
                writer: stdin,
                reader: BufReader::new(stdout.take(16 * 1024 * 1024)),
                stopped: &*stop_exchange,
            };
            rpc.exchange(&cwd, job)
        })
        .map_err(|_| start_failed())?;
    // SAFETY: this is our suspended child. Its private job already owns the
    // process and all future descendants. Only a single suspension is valid.
    if stopped() || unsafe { ResumeThread(primary.as_raw_handle()) } != 1 {
        return Err(start_failed());
    }
    while !exchange.is_finished() && !stopped() && !overflow.load(Ordering::SeqCst) {
        thread::sleep(Duration::from_millis(20));
    }
    let interrupted = stopped();
    // SAFETY: group is the private job of this one turn only.
    if unsafe { TerminateJobObject(group.as_raw_handle(), 1) } == 0 {
        return Err(cleanup_failed());
    }
    let until = Instant::now() + Duration::from_secs(2);
    while !is_empty(&group)? || !exchange.is_finished() || !errors.is_finished() {
        if Instant::now() >= until {
            return Err(cleanup_failed());
        }
        thread::sleep(Duration::from_millis(10));
    }
    drop(process);
    errors.join().map_err(|_| bad())?;
    guard(!interrupted, "CODEX_CANCELLED")?;
    guard(!overflow.load(Ordering::SeqCst), "OUTPUT_LIMIT")?;
    exchange.join().map_err(|_| bad())?
}
#[cfg(test)]
mod tests {
    use super::*;
    fn plan() -> Value {
        json!({"ordinaryUsageAllowed":true,"rateLimitsByLimitId":{"codex":{
            "limitId":"codex","primary":{"usedPercent":35},"secondary":null,"planType":"prolite",
            "credits":{"hasCredits":false,"unlimited":false},"rateLimitReachedType":null,"spendControlReached":false}}})
    }

    #[test]
    fn only_ordinary_plan_with_no_additional_balance() {
        let good = plan();
        assert!(available(&good));
        for (path, value) in [
            ("/ordinaryUsageAllowed", Value::Null),
            ("/ordinaryUsageAllowed", json!(false)),
            ("/rateLimitsByLimitId/codex/credits/hasCredits", json!(true)),
            ("/rateLimitsByLimitId/codex/credits", Value::Null),
            (
                "/rateLimitsByLimitId/codex/spendControlReached",
                json!(true),
            ),
            ("/rateLimitsByLimitId/codex/planType", json!("enterprise")),
            ("/rateLimitsByLimitId/codex/primary/usedPercent", json!(100)),
            (
                "/rateLimitsByLimitId/codex/secondary",
                json!({"usedPercent":100}),
            ),
        ] {
            let mut denied = good.clone();
            *denied.pointer_mut(path).unwrap() = value;
            assert!(!available(&denied), "{path}");
        }
    }

    fn configuration() -> Value {
        json!({"thread":{"id":"a","ephemeral":true},"serviceTier":"default","model":MODEL,
            "modelProvider":"openai","reasoningEffort":"high","approvalPolicy":"never","instructionSources":[],
            "sandbox":{"type":"readOnly","networkAccess":false}})
    }

    #[test]
    fn exact_private_trial_thread() {
        let good = configuration();
        assert!(valid_thread(&good));
        for (key, value) in [
            ("model", json!("another")),
            ("reasoningEffort", json!("medium")),
            ("modelProvider", json!("local")),
            ("serviceTier", json!("fast")),
            ("approvalPolicy", json!("on-request")),
            ("instructionSources", json!(["project/AGENTS.md"])),
            ("sandbox", json!({"type":"readOnly","networkAccess":true})),
            ("thread", json!({"id":"a","ephemeral":false})),
        ] {
            let mut denied = good.clone();
            denied[key] = value;
            assert!(!valid_thread(&denied), "{key}");
        }
    }

    // The test client supplies a complete valid conversation. Count outgoing
    // requests on the pipe even when the cancellation was acknowledged.
    fn fake_turn(authorized_writes: usize) -> (R<Value>, String) {
        let (mut requests, writer) = std::io::pipe().unwrap();
        let (reader, mut replies) = std::io::pipe().unwrap();
        let catalog = json!({"data":[{"model":MODEL,"inputModalities":["text","image"],
            "supportedReasoningEfforts":[{"reasoningEffort":EFFORT}]}]});
        for (i, result) in [
            json!({}),
            json!({"account":{"type":"chatgpt"}}),
            catalog,
            configuration(),
            plan(),
            json!({"turn":{"id":"b"}}),
        ]
        .into_iter()
        .enumerate()
        {
            writeln!(replies, "{}", json!({"id":i+1,"result":result})).unwrap();
        }
        for event in [
            json!({"method":"thread/tokenUsage/updated","params":{"threadId":"a","turnId":"b","tokenUsage":{"total":{"inputTokens":12,"outputTokens":3}}}}),
            json!({"method":"item/completed","params":{"threadId":"a","turnId":"b","item":{"type":"agentMessage","text":"{}"}}}),
            json!({"method":"turn/completed","params":{"threadId":"a","turn":{"id":"b","status":"completed"}}}),
            json!({"id":7,"result":plan()}),
        ] {
            writeln!(replies, "{event}").unwrap();
        }
        drop(replies);
        let writes = std::cell::Cell::new(0);
        let stopped = || {
            let n = writes.get();
            writes.set(n + 1);
            n >= authorized_writes
        };
        let mut rpc = Connection {
            writer,
            reader: BufReader::new(reader.take(16384)),
            stopped: &stopped,
        };
        let temp = tempfile::tempdir().unwrap();
        let data = json!({"prompt":"PRIVATE_MARKER","images":[]});
        let result = rpc.exchange(temp.path(), Some(data));
        drop(rpc);
        let mut sent = String::new();
        requests.read_to_string(&mut sent).unwrap();
        (result, sent)
    }

    #[test]
    fn revoked_after_handshake_does_not_send_turn() {
        let (result, sent) = fake_turn(6);
        assert_eq!(result.unwrap_err().code, "CODEX_CANCELLED");
        assert!(sent.contains("account/rateLimits/read"));
        assert!(!sent.contains("turn/start") && !sent.contains("PRIVATE_MARKER"));
    }

    #[test]
    fn revoked_during_turn_does_not_send_followup() {
        let (result, sent) = fake_turn(7);
        assert!(sent.contains("turn/start"));
        assert_eq!(sent.matches("account/rateLimits/read").count(), 1);
        assert_eq!(result.unwrap_err().code, "CODEX_CANCELLED");
    }

    #[test]
    fn consent_checked_for_each_outgoing_request() {
        for n in 0..6 {
            let (result, sent) = fake_turn(n);
            assert_eq!(sent.lines().count(), n);
            assert_eq!(result.unwrap_err().code, "CODEX_CANCELLED");
        }
        let (result, sent) = fake_turn(8);
        assert_eq!(result.unwrap()["ordinary_usage_after"], true);
        assert_eq!(sent.lines().count(), 8);
    }

    #[test]
    #[ignore = "explicit signed client and included ChatGPT quota check only"]
    fn check_client() {
        let reply = trial(None, Instant::now() + Duration::from_secs(45), || false).unwrap();
        assert_eq!(reply["ready"], true);
        eprintln!("{reply}");
    }
}
