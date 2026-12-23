//! Model suggestions are data, never actions or delivery verdicts.
//! The caller reserves one invocation per call (including any repair) and chooses
//! a provider explicitly. These adapters never pick another billing path.
mod client;
#[cfg(windows)]
pub use client::codex;
mod local;
mod schema;
use design_harness_core::tr;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    Codex,
    Claude,
    Ollama,
    Mock,
}
#[derive(Debug, Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);
impl CancelToken {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Probe {
    pub provider: Provider,
    pub available: bool,
    pub program: Option<PathBuf>,
    pub status: String,
    pub auth_verified: bool,
    pub live_verified: bool,
}
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Usage {
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cost_known: bool,
    /// As reported by the client, never the requested name.
    pub model: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderResponse {
    pub provider: Provider,
    pub output: Value,
    pub usage: Usage,
    pub simulated: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderError {
    pub code: String,
    pub message: String,
    pub retryable: bool,
}
impl std::fmt::Display for ProviderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}
impl std::error::Error for ProviderError {}
type R<T> = Result<T, ProviderError>;
fn err(code: &str, message: &str) -> ProviderError {
    ProviderError {
        code: code.into(),
        message: message.into(),
        retryable: code == "PROVIDER_TRANSIENT",
    }
}
fn tick(c: &CancelToken, d: Instant) -> R<()> {
    if c.is_cancelled() {
        Err(err(
            "CANCELLED",
            tr("Operazione annullata.", "Operation cancelled."),
        ))
    } else if Instant::now() >= d {
        Err(err(
            "PROVIDER_TIMEOUT",
            tr(
                "Tempo esaurito; nessun tentativo automatico.",
                "Time ran out; there is no automatic retry.",
            ),
        ))
    } else {
        Ok(())
    }
}
#[derive(Debug, Clone)]
pub struct ProviderRequest {
    pub provider: Provider,
    pub prompt: String,
    pub schema: Value,
    pub model: Option<String>,
    /// Reasoning level, in the vocabulary of the chosen client.
    pub effort: Option<String>,
    /// Trusted, explicit per-run authorization for a first-party remote CLI.
    pub allow_remote: bool,
    /// A remote hard money cap cannot be guaranteed by these adapters.
    pub hard_cost_limit: Option<u64>,
    pub timeout_ms: u64,
    /// Trusted artifact directory; images must be simple filenames inside it.
    pub image_root: Option<PathBuf>,
    pub images: Vec<PathBuf>,
    /// Only for explicit simulations. Never consulted by any live adapter.
    pub mock_output: Option<Value>,
}
impl ProviderRequest {
    pub fn new(provider: Provider, prompt: impl Into<String>, schema: Value) -> Self {
        Self {
            provider,
            prompt: prompt.into(),
            schema,
            model: None,
            effort: None,
            allow_remote: false,
            hard_cost_limit: None,
            timeout_ms: 90_000,
            image_root: None,
            images: vec![],
            mock_output: None,
        }
    }
}
pub fn probe(p: Provider) -> Probe {
    let program = match p {
        Provider::Codex => client::resolve("codex"),
        Provider::Claude => client::resolve("claude"),
        _ => None,
    };
    let (available, status) = match p {
        Provider::Mock => (true, "SIMULATION_ONLY"),
        Provider::Ollama => {
            if local::available() {
                (true, "LOCAL_SERVICE_RECEIVED_VERSION")
            } else {
                (false, "LOCAL_SERVICE_UNAVAILABLE")
            }
        }
        _ if program.is_some() => (true, "CLI_PRESENT_AUTH_UNVERIFIED"),
        _ => (false, "CLI_MISSING"),
    };
    Probe {
        provider: p,
        available,
        program,
        status: status.into(),
        auth_verified: false,
        live_verified: false,
    }
}
/// What the person's own client offers right now. Sends no design request and
/// returns no account identity.
pub fn status(p: Provider) -> R<Value> {
    let d = Instant::now() + Duration::from_secs(45);
    match p {
        #[cfg(windows)]
        Provider::Codex => client::codex::status(&installed("codex")?, d),
        #[cfg(not(windows))]
        Provider::Codex => Ok(json!({"ready":null,"models":[]})),
        Provider::Claude => {
            let models = client::claude_models(&installed("claude")?, &CancelToken::default(), d)?;
            Ok(json!({"ready":true,"models":models}))
        }
        Provider::Ollama => Ok(json!({"ready":true,"models":local::models(d)?})),
        Provider::Mock => Ok(json!({"ready":true,"models":[]})),
    }
}
/// What a person can do in the official program of their AI. This program never
/// sees the password or the account.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Visit {
    SignIn,
    Update,
}
pub fn visit(p: Provider, why: Visit) -> R<()> {
    let (name, args): (_, &[&str]) = match (p, why) {
        (Provider::Claude, Visit::SignIn) => ("claude", &["auth", "login", "--claudeai"]),
        (Provider::Codex, Visit::SignIn) => ("codex", &["login"]),
        (Provider::Claude, Visit::Update) => ("claude", &["update"]),
        (Provider::Codex, Visit::Update) => ("codex", &["update"]),
        _ => {
            return Err(err(
                "INVALID_PROVIDER",
                tr(
                    "Questa AI non ha un accesso da aprire.",
                    "This AI has no sign-in to open.",
                ),
            ));
        }
    };
    client::show(&installed(name)?, args)
}
fn installed(name: &str) -> R<PathBuf> {
    client::resolve(name).ok_or_else(|| {
        err(
            "CLI_MISSING",
            tr(
                "Installa la CLI ufficiale scelta e riprova.",
                "Install the official CLI you chose and try again.",
            ),
        )
    })
}
pub fn usage(r: &ProviderResponse) -> &Usage {
    &r.usage
}
pub fn inspect_images(q: &ProviderRequest, c: &CancelToken) -> R<ProviderResponse> {
    if q.images.is_empty() {
        return Err(err(
            "IMAGE_MISSING",
            tr("Nessuna immagine autorizzata.", "No authorised image."),
        ));
    }
    generate(q, c)
}
pub fn generate(q: &ProviderRequest, c: &CancelToken) -> R<ProviderResponse> {
    let d = Instant::now() + Duration::from_millis(q.timeout_ms.clamp(1, 2_400_000));
    tick(c, d)?;
    if q.prompt.is_empty() || q.prompt.len() > 256 * 1024 || q.schema.to_string().len() > 64 * 1024
    {
        return Err(err(
            "INPUT_LIMIT",
            tr(
                "Prompt o schema assente o troppo grande.",
                "Prompt or schema missing or too large.",
            ),
        ));
    }
    schema::check_schema(&q.schema)?;
    if q.model.as_ref().is_some_and(|s| {
        s.is_empty()
            || s.len() > 128
            || s.starts_with('-')
            || !s
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b".:_/-".contains(&c))
    }) {
        return Err(err(
            "INVALID_MODEL",
            tr("Nome modello non valido.", "Invalid model name."),
        ));
    }
    if q.effort
        .as_ref()
        .is_some_and(|s| !(1..=16).contains(&s.len()) || !s.bytes().all(|c| c.is_ascii_lowercase()))
    {
        return Err(err(
            "INVALID_EFFORT",
            tr(
                "Livello di ragionamento non valido.",
                "Invalid reasoning level.",
            ),
        ));
    }
    if matches!(q.provider, Provider::Codex | Provider::Claude) {
        if !q.allow_remote {
            return Err(err(
                "REMOTE_NOT_AUTHORIZED",
                tr(
                    "Consenti prima l’invio al provider scelto.",
                    "First allow sending to the provider you chose.",
                ),
            ));
        }
        if q.hard_cost_limit.is_some() {
            return Err(err(
                "HARD_BUDGET_UNAVAILABLE",
                tr(
                    "Il provider non garantisce un tetto monetario: nessuna chiamata effettuata.",
                    "The provider does not guarantee a spending cap: no request was made.",
                ),
            ));
        }
    }
    let images = read_images(q)?;
    let (output, usage) = match q.provider {
        Provider::Mock => (
            q.mock_output.clone().ok_or_else(|| {
                err(
                    "MOCK_FIXTURE_MISSING",
                    tr(
                        "Fornire un risultato simulato esplicito.",
                        "Provide an explicit simulated result.",
                    ),
                )
            })?,
            Usage::default(),
        ),
        Provider::Ollama => local::generate(q, &images, c, d)?,
        Provider::Codex | Provider::Claude => client::generate(q, &images, c, d)?,
    };
    tick(c, d)?;
    schema::validate(&q.schema, &output)?;
    Ok(ProviderResponse {
        provider: q.provider,
        output,
        usage,
        simulated: q.provider == Provider::Mock,
    })
}
struct Image {
    mime: &'static str,
    ext: &'static str,
    bytes: Vec<u8>,
}
fn read_images(q: &ProviderRequest) -> R<Vec<Image>> {
    if q.images.len() > 8 {
        return Err(err(
            "IMAGE_LIMIT",
            tr("Al massimo otto immagini.", "Eight images at most."),
        ));
    }
    if q.images.is_empty() {
        return Ok(vec![]);
    }
    let supplied = q.image_root.as_ref().ok_or_else(|| {
        err(
            "IMAGE_SCOPE",
            tr(
                "Cartella immagini autorizzata mancante.",
                "The authorised image folder is missing.",
            ),
        )
    })?;
    let root = supplied.canonicalize().map_err(|_| {
        err(
            "IMAGE_SCOPE",
            tr(
                "Cartella immagini assente.",
                "The image folder does not exist.",
            ),
        )
    })?;
    let mut imgs = Vec::new();
    let mut total = 0;
    for name in &q.images {
        if name.components().count() != 1
            || !matches!(
                name.components().next(),
                Some(std::path::Component::Normal(_))
            )
        {
            return Err(err(
                "IMAGE_SCOPE",
                tr(
                    "Fornire solo ID di artefatti nella cartella autorizzata.",
                    "Provide only artifact IDs in the authorised folder.",
                ),
            ));
        }
        let p = root.join(name);
        let meta = p.symlink_metadata().map_err(|_| {
            err(
                "IMAGE_MISSING",
                tr("Immagine non trovata.", "Image not found."),
            )
        })?;
        if !meta.is_file()
            || meta.len() > 5 * 1024 * 1024
            || p.canonicalize().ok().as_deref() != Some(p.as_path())
        {
            return Err(err(
                "IMAGE_SCOPE",
                tr(
                    "File speciale, link o immagine troppo grande.",
                    "Special file, link or image too large.",
                ),
            ));
        }
        use std::io::Read;
        let mut opts = std::fs::OpenOptions::new();
        opts.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        let file = opts.open(p).map_err(|_| {
            err(
                "IMAGE_SCOPE",
                tr("Immagine non accessibile.", "Image not accessible."),
            )
        })?;
        if !file.metadata().map(|m| m.is_file()).unwrap_or(false) {
            return Err(err(
                "IMAGE_SCOPE",
                tr(
                    "Il contenuto deve essere un file regolare.",
                    "The content must be a regular file.",
                ),
            ));
        }
        let mut bytes = Vec::new();
        file.take(5 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| {
                err(
                    "IMAGE_SCOPE",
                    tr(
                        "Lettura immagine non riuscita.",
                        "The image could not be read.",
                    ),
                )
            })?;
        total += bytes.len();
        if bytes.len() > 5 * 1024 * 1024 || total > 16 * 1024 * 1024 {
            return Err(err(
                "IMAGE_LIMIT",
                tr("Immagini troppo grandi.", "The images are too large."),
            ));
        }
        let (mime, ext) = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            ("image/png", "png")
        } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
            ("image/jpeg", "jpg")
        } else {
            return Err(err(
                "IMAGE_TYPE",
                tr(
                    "Solo PNG e JPEG sono supportati.",
                    "Only PNG and JPEG are supported.",
                ),
            ));
        };
        imgs.push(Image { mime, ext, bytes });
    }
    Ok(imgs)
}
