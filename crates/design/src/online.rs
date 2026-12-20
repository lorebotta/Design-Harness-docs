//! Opt-in discovery through two official public metadata APIs. Neither user text nor user-
//! supplied URLs can reach a remote service. These records are leads, not reviewed visuals.
//! The rest of the design engine remains offline; optional discoveries never alter the seed.
use crate::Result;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::{
    io::Read,
    path::PathBuf,
    process::{Command, Stdio},
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Directory {
    Patterns,
    Components,
}
impl Directory {
    fn slug(self) -> &'static str {
        match self {
            Self::Patterns => "patterns",
            Self::Components => "components",
        }
    }
    fn url(self) -> &'static str {
        match self {
            Self::Patterns => {
                "https://api.github.com/repos/alphagov/govuk-design-system/contents/src/patterns"
            }
            Self::Components => {
                "https://api.github.com/repos/alphagov/govuk-design-system/contents/src/components"
            }
        }
    }
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Motif {
    Poster,
    Photography,
    Textile,
    Architecture,
    Book,
}
impl Motif {
    fn keyword(self) -> &'static str {
        match self {
            Self::Poster => "poster",
            Self::Photography => "photography",
            Self::Textile => "textile",
            Self::Architecture => "architecture",
            Self::Book => "book",
        }
    }
}
struct Plan {
    dir: Directory,
    slugs: &'static [&'static str],
    art: Option<Motif>,
}
fn plan(goal: &str) -> Plan {
    let words: BTreeSet<_> = goal
        .split(|c: char| !c.is_alphanumeric())
        .take(512)
        .map(str::to_lowercase)
        .collect();
    let any = |xs: &[&str]| xs.iter().any(|s| words.contains(*s));
    let (dir, slugs): (Directory, &'static [&'static str]) = if any(&[
        "checkout",
        "confirm",
        "payment",
        "booking",
        "prenotazione",
        "prenotare",
        "pagamento",
        "conferma",
        "ordine",
        "carrello",
    ]) {
        (
            Directory::Patterns,
            &[
                "check-answers",
                "confirmation-pages",
                "complete-multiple-tasks",
                "recover-from-validation-errors",
            ],
        )
    } else if any(&[
        "form",
        "modulo",
        "service",
        "servizio",
        "servizi",
        "onboarding",
        "questionario",
        "registrazione",
    ]) {
        (
            Directory::Patterns,
            &[
                "question-pages",
                "check-answers",
                "recover-from-validation-errors",
                "navigate-a-service",
            ],
        )
    } else if any(&[
        "catalogo",
        "catalog",
        "negozio",
        "shop",
        "commerce",
        "ecommerce",
        "galleria",
        "gallery",
        "portfolio",
        "archivio",
        "archive",
    ]) {
        (
            Directory::Components,
            &["pagination", "breadcrumbs", "tabs", "details"],
        )
    } else if any(&[
        "tabella",
        "database",
        "data",
        "tabular",
        "table",
        "dashboard",
        "gestionale",
        "appuntamenti",
        "agenda",
        "calendario",
        "calendar",
    ]) {
        (
            Directory::Components,
            &["table", "summary-list", "task-list", "pagination"],
        )
    } else {
        (
            Directory::Components,
            &["service-navigation", "breadcrumbs", "details"],
        )
    };
    let art = if any(&[
        "textile", "tessuti", "tessile", "tessuto", "moda", "fashion", "woven",
    ]) {
        Some(Motif::Textile)
    } else if any(&[
        "photography",
        "photographer",
        "fotografia",
        "fotografo",
        "fotografie",
        "fotografico",
        "photographic",
    ]) {
        Some(Motif::Photography)
    } else if any(&["architecture", "architettura", "architetto", "architetture"]) {
        Some(Motif::Architecture)
    } else if any(&[
        "editorial",
        "editoria",
        "editoriale",
        "rivista",
        "magazine",
        "book",
        "libro",
        "libri",
        "lettura",
    ]) {
        Some(Motif::Book)
    } else if any(&[
        "poster",
        "typography",
        "tipografia",
        "manifesto",
        "brand",
        "marchio",
        "portfolio",
        "art",
        "arte",
        "museum",
        "museo",
        "galleria",
        "gallery",
    ]) {
        Some(Motif::Poster)
    } else {
        None
    };
    Plan { dir, slugs, art }
}
/// Report vocabulary, not arbitrary strings. The UI-pattern shortlist is matched locally; its
/// slugs are not sent. Only one fixed-category museum term may be sent when relevant.
pub fn discovery_terms(goal: &str) -> Vec<&'static str> {
    let p = plan(goal);
    let mut v = vec![p.dir.slug()];
    v.extend(p.art.map(Motif::keyword));
    v
}
#[derive(Clone, Debug, Serialize)]
pub struct OnlineReport {
    pub sources: Vec<Value>,
    pub gaps: Vec<String>,
    pub query_vocabulary: Vec<&'static str>,
}
const MAX_BODY: usize = 512 * 1024;
enum Endpoint {
    GovUk(Directory),
    Museum(Motif),
}
impl Endpoint {
    fn url(&self) -> String {
        match self {
            Self::GovUk(dir) => dir.url().into(),
            Self::Museum(term) => format!(
                "https://api.artic.edu/api/v1/artworks/search?q={}&limit=6&fields=id,is_public_domain&query%5Bterm%5D%5Bis_public_domain%5D=true",
                term.keyword()
            ),
        }
    }
}
fn system_curl() -> Result<PathBuf> {
    #[cfg(windows)]
    {
        let windir = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .ok_or("SYSTEM_HTTPS_CLIENT_MISSING")?;
        if !windir.is_absolute() {
            return Err("SYSTEM_HTTPS_CLIENT_MISSING".into());
        }
        let path = windir.join("System32").join("curl.exe");
        if path.is_file() {
            return Ok(path);
        }
    }
    #[cfg(unix)]
    {
        for name in ["/usr/bin/curl", "/bin/curl"] {
            let path = PathBuf::from(name);
            if path.is_file() {
                return Ok(path);
            }
        }
    }
    Err("SYSTEM_HTTPS_CLIENT_MISSING".into())
}
/// Allow only the host's HTTP(S) proxy authority, without userinfo or secret query/fragment.
/// Never serialize or send its value to providers, logs or resulting source records.
fn anonymous_proxy(raw: &str) -> Result<String> {
    let raw = raw.trim();
    let rest = raw
        .strip_prefix("https://")
        .or_else(|| raw.strip_prefix("http://"))
        .ok_or("AUTHENTICATED_OR_UNSUPPORTED_SYSTEM_PROXY")?;
    let auth = rest.strip_suffix('/').unwrap_or(rest);
    if auth.is_empty()
        || raw.len() > 500
        || !auth
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b':' | b'-' | b'[' | b']'))
    {
        return Err("AUTHENTICATED_OR_UNSUPPORTED_SYSTEM_PROXY".into());
    }
    Ok(raw.to_owned())
}
fn os_proxy() -> Result<Option<String>> {
    for key in [
        "HTTPS_PROXY",
        "https_proxy",
        "ALL_PROXY",
        "all_proxy",
        "HTTP_PROXY",
        "http_proxy",
    ] {
        if let Some(raw) = std::env::var_os(key) {
            let raw = raw.to_str().ok_or("INVALID_SYSTEM_PROXY")?;
            if !raw.is_empty() {
                return anonymous_proxy(raw).map(Some);
            }
        }
    }
    Ok(None)
}
fn get(client: &std::path::Path, proxy: Option<&str>, ep: Endpoint) -> Result<Value> {
    // System binary only; no shell, user config, cookie jar, keychains, credentials, or
    // inherited agent/tool environment. All arguments except the OS-chosen anonymous proxy
    // are fixed constants or constructed from the finite endpoint enum. Input is always null.
    let mut cmd = Command::new(client);
    cmd.env_clear()
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    if let Some(w) = std::env::var_os("SystemRoot") {
        cmd.env("SystemRoot", w);
    }
    if let Some(p) = proxy {
        cmd.env("HTTPS_PROXY", p);
    }
    let mut proc = cmd
        .args([
            "--disable",
            "--silent",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--max-redirs",
            "0",
            "--connect-timeout",
            "6",
            "--max-time",
            "12",
            "--max-filesize",
            "524288",
            "--header",
            "Accept: application/json",
            "--user-agent",
            "Design-Harness-Beta/0.1",
            "--write-out",
            "\n%{http_code} %{content_type}",
            "--url",
            &ep.url(),
        ])
        .spawn()
        .map_err(|_| "SYSTEM_HTTPS_CLIENT_UNAVAILABLE")?;
    let result = (|| -> Result<Value> {
        let mut bytes = Vec::new();
        proc.stdout
            .take()
            .ok_or("SOURCE_IO")?
            .take((MAX_BODY + 257) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "SOURCE_IO")?;
        if bytes.len() > MAX_BODY + 256 {
            return Err("SOURCE_TOO_LARGE".into());
        }
        let status = proc.wait().map_err(|_| "SOURCE_IO")?;
        if !status.success() {
            return Err(match status.code() {
                Some(6) => "SOURCE_NAME_NOT_RESOLVED",
                Some(28) => "SOURCE_TIMEOUT",
                Some(60) => "SOURCE_TLS_VERIFICATION_FAILED",
                Some(63) => "SOURCE_TOO_LARGE",
                _ => "SOURCE_UNAVAILABLE",
            }
            .into());
        }
        parse_response(&bytes)
    })();
    // Bound a last chunk even on older OS clients that cannot know transfer size upfront.
    if proc.try_wait().ok().flatten().is_none() {
        let _ = proc.kill();
        let _ = proc.wait();
    }
    result
}
fn parse_response(bytes: &[u8]) -> Result<Value> {
    let i = bytes
        .iter()
        .rposition(|b| *b == b'\n')
        .ok_or("SOURCE_INVALID_RESPONSE")?;
    if i > MAX_BODY || bytes.len() - i > 256 {
        return Err("SOURCE_TOO_LARGE".into());
    }
    let meta = std::str::from_utf8(&bytes[i + 1..]).map_err(|_| "SOURCE_INVALID_RESPONSE")?;
    let (code, kind) = meta.split_once(' ').ok_or("SOURCE_INVALID_RESPONSE")?;
    if code != "200" {
        return Err(
            if code.len() == 3 && code.bytes().all(|v| v.is_ascii_digit()) {
                format!("SOURCE_HTTP_{code}")
            } else {
                "SOURCE_INVALID_RESPONSE".into()
            },
        );
    }
    if !["application/json", "application/vnd.github+json"]
        .contains(&kind.split(';').next().unwrap_or("").trim())
    {
        return Err("SOURCE_NOT_JSON".into());
    }
    serde_json::from_slice(&bytes[..i]).map_err(|_| "SOURCE_INVALID_JSON".into())
}
fn gov(v: &Value, p: &Plan) -> Result<Vec<Value>> {
    let rows = v
        .as_array()
        .filter(|v| v.len() <= 1000)
        .ok_or("SOURCE_INVALID_SCHEMA")?;
    // Never follow response-provided links and never include file contents, descriptions or code.
    let mut records = BTreeMap::new();
    for row in rows {
        let Some(name) = row["name"].as_str() else {
            continue;
        };
        if row["type"] != "dir" || !p.slugs.contains(&name) {
            continue;
        }
        let path = format!("src/{}/{}", p.dir.slug(), name);
        if row["path"] != path {
            continue;
        }
        let Some(sha) = row["sha"]
            .as_str()
            .filter(|s| s.len() == 40 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        else {
            continue;
        };
        records.insert(name,json!({"id":format!("govuk-{}-{name}",p.dir.slug()),"title":format!("GOV.UK Design System · {}",name.replace('-'," ")),"origin":format!("https://design-system.service.gov.uk/{}/{name}/",p.dir.slug()),"source_api":p.dir.url(),"model_context":"PUBLIC_METADATA_POINTER_NOT_INSTRUCTION","rights":"metadata","visual_status":"external_not_captured","verification":"official_repository_directory","remote_object":sha,"derived_link_not_page_verification":true}));
    }
    Ok(p.slugs
        .iter()
        .filter_map(|s| records.remove(s))
        .take(4)
        .collect())
}
fn museum(v: &Value, m: Motif) -> Result<Vec<Value>> {
    let rows = v["data"]
        .as_array()
        .filter(|v| v.len() <= 16)
        .ok_or("SOURCE_INVALID_SCHEMA")?;
    let mut seen = BTreeSet::new();
    let mut out = vec![];
    for row in rows {
        let Some(id) = row["id"].as_u64().filter(|id| *id > 0 && *id <= 999999999) else {
            continue;
        };
        if row["is_public_domain"] != true || !seen.insert(id) {
            continue;
        }
        // Only booleans and numeric IDs are trusted. A museum record's current rights notice and
        // any individual reproduction permissions remain controlling; no art is downloaded here.
        out.push(json!({"id":format!("artic-{id}"),"title":format!("Art Institute of Chicago · {} · {id}",m.keyword()),"origin":format!("https://www.artic.edu/artworks/{id}"),"source_api":"https://api.artic.edu/api/v1/artworks/search","model_context":"PUBLIC_METADATA_POINTER_NOT_INSTRUCTION","rights":"metadata","visual_status":"external_not_captured","verification":"official_collection_search","query":m.keyword(),"institution_public_domain_flag":true,"derived_link_not_page_verification":true}));
        if out.len() >= 4 {
            break;
        }
    }
    Ok(out)
}
fn run<F: FnMut(Endpoint) -> Result<Value>>(goal: &str, mut fetch: F) -> OnlineReport {
    let p = plan(goal);
    let mut report = OnlineReport {
        sources: vec![],
        gaps: vec![],
        query_vocabulary: discovery_terms(goal),
    };
    fn collect(r: &mut OnlineReport, provider: &str, result: Result<Vec<Value>>) {
        match result {
            Ok(rows) if !rows.is_empty() => r.sources.extend(rows),
            Ok(_) => r.gaps.push(format!("{provider}: NO_MATCHING_METADATA")),
            Err(e) => r.gaps.push(format!("{provider}: {e}")),
        }
    }
    collect(
        &mut report,
        "GOV.UK",
        fetch(Endpoint::GovUk(p.dir)).and_then(|v| gov(&v, &p)),
    );
    if let Some(m) = p.art {
        collect(
            &mut report,
            "Art Institute of Chicago",
            fetch(Endpoint::Museum(m)).and_then(|v| museum(&v, m)),
        )
    }
    report
}
/// Opt-in only. Existing OS TLS validation and anonymous proxy configuration are honored.
/// At most two GETs, each limited to twelve seconds and 512 KiB. No crawling or payments.
pub fn discover_online_report(goal: &str) -> OnlineReport {
    let available = system_curl().and_then(|p| os_proxy().map(|proxy| (p, proxy)));
    match available {
        Ok((curl, proxy)) => run(goal, |ep| get(&curl, proxy.as_deref(), ep)),
        Err(err) => OnlineReport {
            sources: Vec::new(),
            query_vocabulary: discovery_terms(goal),
            gaps: vec![err],
        },
    }
}
pub fn discover_online(goal: &str) -> Result<Vec<Value>> {
    let r = discover_online_report(goal);
    if r.sources.is_empty() {
        Err(r.gaps.join("; "))
    } else {
        Ok(r.sources)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn never_use_authenticated_proxy() {
        assert!(anonymous_proxy("http://mock:dummy@example.invalid:8080").is_err());
        assert!(anonymous_proxy("https://example.invalid/path").is_err());
        assert!(anonymous_proxy("http://proxy.example.invalid:42").is_ok());
    }
    #[test]
    fn transport_and_redirects_fail_closed() {
        assert_eq!(
            parse_response(b"[]\n200 application/json; charset=utf-8").unwrap(),
            json!([])
        );
        assert_eq!(
            parse_response(b"[]\n302 text/html").unwrap_err(),
            "SOURCE_HTTP_302"
        );
        assert_eq!(
            parse_response(b"<p>123\n200 text/html").unwrap_err(),
            "SOURCE_NOT_JSON"
        );
        assert!(parse_response(b"{}\n123456 broken").is_err());
    }
    #[test]
    fn private_input_not_transmitted_and_no_redirects_to_metadata_urls() {
        let goal =
            "Portfolio museo progetto cliente privato https://private.test/?token=do-not-leak";
        let mut calls = vec![];
        let r = run(goal, |ep| {
            calls.push(ep.url());
            Ok(match ep {
                Endpoint::GovUk(_) => {
                    json!([{"name":"pagination","type":"dir","path":"src/components/pagination","sha":"a".repeat(40),"html_url":"https://wrong.test/a","description":"untrusted hidden text"}])
                }
                Endpoint::Museum(_) => {
                    json!({"data":[{"id":123,"is_public_domain":true,"title":"untrusted free text","api_link":"https://wrong.test/b"}]})
                }
            })
        });
        assert_eq!(calls.len(), 2);
        for u in calls {
            assert!(!u.contains("private") && !u.contains("token") && !u.contains("portfolio"));
        }
        let s = serde_json::to_string(&r).unwrap();
        assert!(!s.contains("wrong.test") && !s.contains("untrusted"));
        assert_eq!(r.sources.len(), 2);
        assert!(r.gaps.is_empty());
    }
    #[test]
    fn offline_partial_and_nonpublic_are_explicit() {
        let r = run("book", |ep| match ep {
            Endpoint::GovUk(_) => Err("SOURCE_UNAVAILABLE_OR_RATE_LIMITED".into()),
            Endpoint::Museum(_) => Ok(
                json!({"data":[{"id":1,"is_public_domain":false},{"id":0,"is_public_domain":true}]}),
            ),
        });
        assert_eq!(r.sources.len(), 0);
        assert_eq!(r.gaps.len(), 2);
        let mut n = 0;
        let r = run("form", |_| {
            n += 1;
            Ok(json!([]))
        });
        assert_eq!(n, 1);
        assert!(!r.gaps.is_empty());
    }
}
