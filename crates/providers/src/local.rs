//! Ollama only on literal IPv4 loopback, without DNS, proxy, redirects, API
//! keys or implicit model download. HTTP/1.0 requests deliberately request
//! close-delimited or content-length responses; transfer-codings fail closed.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::json;
use std::{
    io::{ErrorKind, Read, Write},
    net::{SocketAddr, TcpStream},
    thread,
};
const ADDRESS: SocketAddr = SocketAddr::V4(std::net::SocketAddrV4::new(
    std::net::Ipv4Addr::LOCALHOST,
    11434,
));
const MAX: usize = 4 * 1024 * 1024;
#[cfg(test)]
thread_local! {
    static SMOKE_ADDRESS: std::cell::Cell<Option<SocketAddr>> = const { std::cell::Cell::new(None) };
}
pub(super) fn available() -> bool {
    let c = CancelToken::default();
    request(
        ADDRESS,
        "GET",
        "/api/version",
        None,
        &c,
        Instant::now() + Duration::from_millis(220),
    )
    .ok()
    .and_then(|v| v.get("version")?.as_str().map(|s| !s.is_empty()))
    .unwrap_or(false)
}
/// The models already on this computer. Those forwarded to a cloud are refused
/// later, so they are not offered.
pub(super) fn models(d: Instant) -> R<Value> {
    let c = CancelToken::default();
    Ok(offered(&request(ADDRESS, "GET", "/api/tags", None, &c, d)?))
}
fn offered(v: &Value) -> Value {
    v["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| {
            m["remote_model"].is_null()
                && m["remote_host"].is_null()
                && m["name"]
                    .as_str()
                    .is_some_and(|n| !n.to_ascii_lowercase().contains("cloud"))
        })
        .map(|m| json!({"model":m["name"],"name":m["name"],"default":false,"effort":null,"efforts":[]}))
        .collect()
}
pub(super) fn generate(
    q: &ProviderRequest,
    images: &[Image],
    c: &CancelToken,
    d: Instant,
) -> R<(Value, Usage)> {
    #[cfg(test)]
    let address = SMOKE_ADDRESS.with(|port| port.get().unwrap_or(ADDRESS));
    #[cfg(not(test))]
    let address = ADDRESS;
    generate_at(address, q, images, c, d)
}
fn generate_at(
    address: SocketAddr,
    q: &ProviderRequest,
    images: &[Image],
    c: &CancelToken,
    d: Instant,
) -> R<(Value, Usage)> {
    let model = q.model.as_deref().ok_or_else(|| {
        err(
            "LOCAL_MODEL_REQUIRED",
            tr(
                "Seleziona un modello già presente nel tuo server Ollama locale.",
                "Choose a model already present in your local Ollama server.",
            ),
        )
    })?;
    if model.to_ascii_lowercase().contains("cloud") {
        return Err(err(
            "LOCAL_MODEL_ONLY",
            tr(
                "I modelli inoltrati al cloud non sono consentiti in modalità locale.",
                "Models forwarded to the cloud are not allowed in local mode.",
            ),
        ));
    }
    let present = request(
        address,
        "POST",
        "/api/show",
        Some(json!({"model":model})),
        c,
        d,
    )?;
    if !present.is_object()
        || (!present["remote_model"].is_null() || !present["remote_host"].is_null())
        || !present["model_info"].is_object()
    {
        return Err(err(
            "LOCAL_MODEL_ONLY",
            tr(
                "Modello non attestato come locale dal servizio Ollama.",
                "Ollama does not confirm that this model is local.",
            ),
        ));
    }
    if !images.is_empty()
        && !present["capabilities"]
            .as_array()
            .is_some_and(|a| a.iter().any(|k| k == "vision"))
    {
        return Err(err(
            "VISION_UNAVAILABLE",
            tr(
                "Il modello locale non dichiara supporto visivo.",
                "The local model does not declare vision support.",
            ),
        ));
    }
    let mut msg = json!({"role":"user","content":q.prompt});
    if !images.is_empty() {
        msg["images"] = json!(
            images
                .iter()
                .map(|img| STANDARD.encode(&img.bytes))
                .collect::<Vec<_>>()
        )
    }
    let v = request(
        address,
        "POST",
        "/api/chat",
        Some(json!({"model":model,"stream":false,"messages":[msg],"format":q.schema})),
        c,
        d,
    )?;
    if v["done"] != true || v.pointer("/message/role").and_then(Value::as_str) != Some("assistant")
    {
        return Err(err(
            "PROTOCOL_ERROR",
            tr(
                "Risposta locale incompleta.",
                "The local answer is incomplete.",
            ),
        ));
    }
    let txt = v
        .pointer("/message/content")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            err(
                "PROTOCOL_ERROR",
                tr(
                    "Risposta locale senza contenuto.",
                    "The local answer has no content.",
                ),
            )
        })?;
    let out = serde_json::from_str(txt).map_err(|_| {
        err(
            "OUTPUT_SCHEMA_INVALID",
            tr(
                "Il modello non ha restituito JSON.",
                "The model did not return JSON.",
            ),
        )
    })?;
    Ok((
        out,
        Usage {
            input_tokens: v["prompt_eval_count"].as_u64(),
            output_tokens: v["eval_count"].as_u64(),
            cost_known: false,
            model: None,
        },
    ))
}
fn request(
    addr: SocketAddr,
    method: &str,
    path: &str,
    payload: Option<Value>,
    c: &CancelToken,
    d: Instant,
) -> R<Value> {
    if !addr.ip().is_loopback() {
        return Err(err(
            "LOCAL_ONLY",
            tr(
                "È autorizzato solo il server locale.",
                "Only the local server is allowed.",
            ),
        ));
    }
    tick(c, d)?;
    let mut net = TcpStream::connect_timeout(
        &addr,
        d.saturating_duration_since(Instant::now())
            .min(Duration::from_secs(2))
            .max(Duration::from_millis(1)),
    )
    .map_err(|_| {
        err(
            "LOCAL_SERVICE_UNAVAILABLE",
            tr(
                "Avvia Ollama in locale sulla porta 11434.",
                "Start Ollama locally on port 11434.",
            ),
        )
    })?;
    net.set_nonblocking(true).map_err(|_| {
        err(
            "PROTOCOL_ERROR",
            tr(
                "Impossibile configurare la connessione locale.",
                "The local connection could not be configured.",
            ),
        )
    })?;
    let body = payload.map(|v| v.to_string()).unwrap_or_default();
    let mut b=format!("{method} {path} HTTP/1.0\r\nHost: {addr}\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",body.len()).into_bytes();
    b.extend_from_slice(body.as_bytes());
    let mut written = 0;
    while written < b.len() {
        tick(c, d)?;
        match net.write(&b[written..]) {
            Ok(0) => {
                return Err(err(
                    "PROTOCOL_ERROR",
                    tr("Connessione interrotta.", "Connection interrupted."),
                ));
            }
            Ok(n) => written += n,
            Err(ref e) if e.kind() == ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(10))
            }
            Err(_) => {
                return Err(err(
                    "PROTOCOL_ERROR",
                    tr("Invio locale non riuscito.", "Local sending failed."),
                ));
            }
        }
    }
    let mut response = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        tick(c, d)?;
        match net.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if response.len() + n > MAX {
                    return Err(err(
                        "OUTPUT_LIMIT",
                        tr(
                            "Risposta locale troppo grande.",
                            "The local answer is too large.",
                        ),
                    ));
                }
                response.extend_from_slice(&buf[..n]);
            }
            Err(ref e) if e.kind() == ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(10))
            }
            Err(_) => {
                return Err(err(
                    "PROTOCOL_ERROR",
                    tr("Lettura locale non riuscita.", "Local reading failed."),
                ));
            }
        }
    }
    let i = response
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .filter(|i| *i < 16 * 1024)
        .ok_or_else(|| {
            err(
                "PROTOCOL_ERROR",
                tr(
                    "Header HTTP locale non valido.",
                    "Invalid local HTTP header.",
                ),
            )
        })?;
    let head = std::str::from_utf8(&response[..i]).map_err(|_| {
        err(
            "PROTOCOL_ERROR",
            tr("Header locale non valido.", "Invalid local header."),
        )
    })?;
    let mut lines = head.split("\r\n");
    let mut status = lines.next().unwrap_or("").split_ascii_whitespace();
    if !matches!(status.next(), Some("HTTP/1.0" | "HTTP/1.1")) {
        return Err(err(
            "PROTOCOL_ERROR",
            tr("Protocollo locale non valido.", "Invalid local protocol."),
        ));
    }
    match status.next() {
        Some("200") => {}
        Some("404") => {
            return Err(err(
                "LOCAL_MODEL_MISSING",
                tr(
                    "Il modello richiesto non è installato; nessun download automatico.",
                    "The requested model is not installed; nothing is downloaded automatically.",
                ),
            ));
        }
        _ => {
            return Err(err(
                "LOCAL_REQUEST_REJECTED",
                tr(
                    "Richiesta locale rifiutata; nessun inoltro o fallback.",
                    "Local request refused; no forwarding or fallback.",
                ),
            ));
        }
    }
    let body = &response[i + 4..];
    for line in lines {
        let (k, v) = line.split_once(':').ok_or_else(|| {
            err(
                "PROTOCOL_ERROR",
                tr("Header incompleto.", "Incomplete header."),
            )
        })?;
        if k.eq_ignore_ascii_case("transfer-encoding")
            || (k.eq_ignore_ascii_case("content-length")
                && v.trim().parse::<usize>().ok() != Some(body.len()))
        {
            return Err(err(
                "PROTOCOL_ERROR",
                tr(
                    "Trasferimento locale non supportato o incompleto.",
                    "Local transfer unsupported or incomplete.",
                ),
            ));
        }
    }
    serde_json::from_slice(body).map_err(|_| {
        err(
            "PROTOCOL_ERROR",
            tr("JSON locale non valido.", "Invalid local JSON."),
        )
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn only_models_on_this_computer_are_offered() {
        let rows = offered(&json!({"models":[{"name":"llava:13b"},{"name":"big:cloud"},
            {"name":"far","remote_host":"https://ollama.com"}]}));
        assert_eq!(rows.as_array().unwrap().len(), 1);
        assert_eq!(rows[0]["model"], "llava:13b");
    }

    #[test]
    #[ignore = "requires an explicitly provisioned, cloud-disabled Ollama and local weights"]
    fn smoke_real_cpu_inference() {
        // Test-only port override. Never call the default developer service or
        // accept a hostname/remote endpoint for this smoke.
        let port = std::env::var("DH_OLLAMA_SMOKE_PORT")
            .expect("configure the private smoke listener first")
            .parse::<u16>()
            .expect("the smoke listener needs a numeric port");
        assert!(port >= 1024 && port != ADDRESS.port());
        let address = SocketAddr::from(([127, 0, 0, 1], port));
        let expected_version = std::env::var("DH_OLLAMA_SMOKE_VERSION")
            .expect("pin the version of the genuine Ollama binary");
        assert!(!expected_version.is_empty());
        let c = CancelToken::default();
        let d = Instant::now() + Duration::from_secs(60);
        let server = request(address, "GET", "/api/version", None, &c, d).unwrap();
        assert_eq!(server["version"], expected_version);
        let mut q = ProviderRequest::new(
            Provider::Ollama,
            "What color is a ripe yellow banana? Use one lowercase English color word in the JSON field color.",
            json!({
                "type":"object",
                "properties":{"color":{"type":"string","enum":["blue","yellow","red"]}},
                "required":["color"],
                "additionalProperties":false
            }),
        );
        q.model = Some("smollm2:135m-instruct-q4_0".into());
        schema::check_schema(&q.schema).unwrap();
        let (output, usage) = generate_at(address, &q, &[], &c, d).unwrap();
        schema::validate(&q.schema, &output).unwrap();
        assert_eq!(output, json!({"color":"yellow"}));
        assert!(usage.input_tokens.is_some_and(|n| n > 0));
        assert!(usage.output_tokens.is_some_and(|n| n > 0));
        assert!(!usage.cost_known);
        eprintln!(
            "schema and expected value verified (input tokens: {}, output tokens: {})",
            usage.input_tokens.unwrap(),
            usage.output_tokens.unwrap()
        );
    }

    #[test]
    #[ignore = "requires explicitly provisioned, cloud-disabled Ollama and pinned vision weights"]
    fn smoke_real_cpu_vision_inference() {
        let port = std::env::var("DH_OLLAMA_SMOKE_PORT")
            .expect("configure the private smoke listener first")
            .parse::<u16>()
            .expect("the smoke listener needs a numeric port");
        assert!(port >= 1024 && port != ADDRESS.port());
        let address = SocketAddr::from(([127, 0, 0, 1], port));
        assert_eq!(
            request(
                address,
                "GET",
                "/api/version",
                None,
                &CancelToken::default(),
                Instant::now() + Duration::from_secs(5),
            )
            .unwrap()["version"],
            std::env::var("DH_OLLAMA_SMOKE_VERSION").expect("pin the official Ollama version")
        );
        SMOKE_ADDRESS.set(Some(address));
        struct ClearAddress;
        impl Drop for ClearAddress {
            fn drop(&mut self) {
                SMOKE_ADDRESS.set(None);
            }
        }
        let _reset = ClearAddress;
        let fixture = tempfile::tempdir().unwrap();
        // The files exposed to the adapter have neutral names and no metadata.
        let files = [
            (
                "a.png",
                include_bytes!("../tests/fixtures/vision-a.png").as_slice(),
            ),
            (
                "b.png",
                include_bytes!("../tests/fixtures/vision-b.png").as_slice(),
            ),
        ];
        for (name, image) in files {
            std::fs::write(fixture.path().join(name), image).unwrap();
        }
        let item = json!({
            "type":"object",
            "properties":{
                "color":{"type":"string","enum":["blue","green","red","yellow"]},
                "shape":{"type":"string","enum":["circle","square","star","triangle"]}
            },
            "required":["color","shape"],
            "additionalProperties":false
        });
        let mut q = ProviderRequest::new(
            Provider::Ollama,
            "Each of the two pictures has one colored shape on white. Identify the shape and its color in the first picture and then the second picture. Use the JSON keys first and second; each has color and shape, in lowercase.",
            json!({
                "type":"object",
                "properties":{"first":item.clone(),"second":item},
                "required":["first","second"],
                "additionalProperties":false
            }),
        );
        q.model = Some("dh-smolvlm-smoke:q8_0".into());
        q.image_root = Some(fixture.path().to_owned());
        q.timeout_ms = 90_000;
        let mut observations = Vec::new();
        for order in [["a.png", "b.png"], ["b.png", "a.png"]] {
            q.images = order.into_iter().map(PathBuf::from).collect();
            let r = inspect_images(&q, &CancelToken::default());
            match r {
                Ok(response) => {
                    assert!(!response.simulated);
                    assert!(response.usage.input_tokens.is_some_and(|n| n > 0));
                    assert!(response.usage.output_tokens.is_some_and(|n| n > 0));
                    eprintln!(
                        "{order:?}: {} (input tokens: {}, output tokens: {})",
                        response.output,
                        response.usage.input_tokens.unwrap(),
                        response.usage.output_tokens.unwrap()
                    );
                    observations.push(response.output);
                }
                Err(error) => {
                    eprintln!("{order:?}: {error}");
                    observations.push(Value::Null);
                }
            }
        }
        let a = json!({"color":"red","shape":"square"});
        let b = json!({"color":"blue","shape":"circle"});
        assert_eq!(
            observations,
            vec![
                json!({"first":a.clone(),"second":b.clone()}),
                json!({"first":b,"second":a})
            ]
        );
    }

    fn service(replies: Vec<Value>) -> (SocketAddr, std::thread::JoinHandle<Vec<String>>) {
        let s = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = s.local_addr().unwrap();
        let task = thread::spawn(move || {
            let mut calls = vec![];
            for reply in replies {
                let (mut socket, _) = s.accept().unwrap();
                let mut data = vec![];
                let mut b = [0; 512];
                loop {
                    let n = socket.read(&mut b).unwrap();
                    if n == 0 {
                        break;
                    }
                    data.extend_from_slice(&b[..n]);
                    if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                        let hdr = String::from_utf8_lossy(&data[..i]);
                        let len = hdr
                            .lines()
                            .find_map(|l| l.strip_prefix("Content-Length: "))
                            .unwrap()
                            .parse::<usize>()
                            .unwrap();
                        if data.len() >= i + 4 + len {
                            break;
                        }
                    }
                }
                calls.push(String::from_utf8(data).unwrap());
                let data = reply.to_string();
                write!(
                    socket,
                    "HTTP/1.0 200 OK\r\nContent-Length: {}\r\n\r\n{}",
                    data.len(),
                    data
                )
                .unwrap();
            }
            calls
        });
        (addr, task)
    }
    #[test]
    fn local_protocol_uses_show_and_never_pull() {
        let (addr, th) = service(vec![
            json!({"model_info":{"local":true}}),
            json!({"done":true,"message":{"role":"assistant","content":"{\"title\":\"Ciao\"}"},"eval_count":3}),
        ]);
        let mut q = ProviderRequest::new(Provider::Ollama, "brief", json!({"type":"object"}));
        q.model = Some("test-local:1".into());
        let (v, u) = generate_at(
            addr,
            &q,
            &[],
            &Default::default(),
            Instant::now() + Duration::from_secs(2),
        )
        .unwrap();
        assert_eq!(v["title"], "Ciao");
        assert_eq!(u.output_tokens, Some(3));
        let calls = th.join().unwrap();
        assert!(calls[0].starts_with("POST /api/show"));
        assert!(calls[1].starts_with("POST /api/chat"));
        assert!(calls[1].contains("\"format\":{\"type\":\"object\"}"));
    }
    #[test]
    fn remote_models_never_get_prompt() {
        let (addr, th) = service(vec![
            json!({"remote_host":"https://example.invalid","model_info":{}}),
        ]);
        let mut q = ProviderRequest::new(Provider::Ollama, "private", json!({}));
        q.model = Some("alias".into());
        assert_eq!(
            generate_at(
                addr,
                &q,
                &[],
                &Default::default(),
                Instant::now() + Duration::from_secs(2)
            )
            .unwrap_err()
            .code,
            "LOCAL_MODEL_ONLY"
        );
        assert!(!th.join().unwrap()[0].contains("private"));
    }
}
