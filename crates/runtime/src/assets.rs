//! Closed, bounded static preview. No project process, directory crawl, dynamic URL execution,
//! third-party fetch, or automatic handoff to a model. Only candidate index.html can change.
use super::{Project, R, fail, scope::Scope};
use cssparser::{ParseError, Parser, ParserInput, Token};
use design_harness_store::{Snapshot, Store};
use scraper::{Html, Selector};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    fs,
    io::{Read, Write},
    path::Path,
};
const MAX_FILES: usize = 128;
const MAX_FILE: usize = 8 * 1024 * 1024;
const MAX_TOTAL: usize = 32 * 1024 * 1024;
const MAX_TEXT: usize = 2 * 1024 * 1024;
const MAX_GRAPH_EDGES: usize = 4096;
const TYPES: &[&str] = &[
    "html", "css", "js", "mjs", "json", "png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "ico",
    "woff2", "woff", "ttf", "otf",
];
fn reject<T>(reason: &str) -> R<T> {
    fail(&format!("STATIC_PREVIEW_OPEN: {reason}"))
}
fn ext(p: &str) -> &str {
    p.rsplit_once('.').map(|x| x.1).unwrap_or("")
}
pub(super) fn decode_path(raw: &str) -> R<String> {
    fn hex(c: u8) -> Option<u8> {
        (c as char).to_digit(16).map(|x| x as u8)
    }
    let mut b = Vec::new();
    let mut it = raw.as_bytes().iter().copied();
    while let Some(c) = it.next() {
        if c != b'%' {
            b.push(c);
            continue;
        }
        let a = it.next().and_then(hex).ok_or("BAD_URL_ESCAPE")?;
        let d = it.next().and_then(hex).ok_or("BAD_URL_ESCAPE")?;
        let v = a * 16 + d;
        if matches!(v, b'/' | b'\\' | b'%' | b':' | b'?' | b'#') || v < 32 {
            return reject("ambiguous path escape");
        }
        b.push(v)
    }
    Ok(String::from_utf8(b)?)
}
#[cfg(test)]
fn selected_path(base: &str, raw: &str, nav: bool) -> R<Option<String>> {
    resolved_path(base, raw, nav, None)
}
fn resolved_path(base: &str, raw: &str, nav: bool, scope: Option<&Scope>) -> R<Option<String>> {
    let raw = raw.trim();
    if raw.len() > 4096 || raw.chars().any(|c| c.is_control()) {
        return reject("invalid resource URL");
    }
    if raw.starts_with('#') || raw.starts_with('?') || raw.is_empty() {
        return Ok(None);
    }
    let lc = raw.to_ascii_lowercase();
    if nav && (lc.starts_with("tel:") || lc.starts_with("mailto:")) {
        return Ok(None);
    }
    if lc.starts_with("data:image/") && !nav {
        return Ok(None);
    }
    if raw.starts_with("//")
        || raw.contains('\\')
        || raw
            .split(['?', '#', '/'])
            .next()
            .is_some_and(|s| s.contains(':'))
    {
        return reject("external or unsupported resource; no request made");
    }
    let decoded = decode_path(raw.split(['?', '#']).next().unwrap_or(""))?;
    let absolute = decoded.starts_with('/');
    let path = match scope {
        Some(scope) => scope.relative_ref(raw, &decoded)?,
        None => decoded.as_str(),
    };
    let mut components: Vec<_> = if absolute {
        vec![]
    } else {
        base.split('/')
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .skip(1)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect()
    };
    for part in path.split('/') {
        match part {
            "" | "." => (),
            ".." => {
                if components.pop().is_none() {
                    return reject("path escapes scope");
                }
            }
            p => {
                let lower = p.to_ascii_lowercase();
                if p.starts_with('.')
                    || p.ends_with(['.', ' '])
                    || p.contains(['\\', ':', '%'])
                    || lower.chars().any(|c| c.is_control())
                    || [
                        "node_modules",
                        "target",
                        "vendor",
                        "secrets",
                        "secret",
                        "credentials",
                        "passwd",
                        "private",
                        "tokens",
                        "keychain",
                    ]
                    .contains(&lower.as_str())
                    || [
                        "credentials.",
                        "secrets.",
                        "secret.",
                        "api-key.",
                        "api_key.",
                        "auth-token.",
                        "password.",
                    ]
                    .iter()
                    .any(|x| lower.starts_with(x))
                {
                    return reject("protected or unsafe asset path");
                }
                components.push(p)
            }
        }
    }
    let mut p = components.join("/");
    if path.ends_with('/')
        || p.is_empty()
        || (nav && p.rsplit('/').next().is_none_or(|s| !s.contains('.')))
    {
        if !p.is_empty() {
            p.push('/')
        }
        p.push_str("index.html")
    }
    if p.len() > 1024 || !TYPES.contains(&ext(&p).to_ascii_lowercase().as_str()) {
        return reject("unsupported static resource type");
    }
    Ok(Some(p))
}
#[derive(Default)]
struct Links {
    items: Vec<(String, bool)>,
    unresolved: bool,
}
impl Links {
    fn add(&mut self, s: &str, n: bool) -> R<()> {
        if self.items.len() >= MAX_GRAPH_EDGES {
            return reject("too many resource declarations");
        }
        self.items.push((s.into(), n));
        Ok(())
    }
    fn css(&mut self, text: &str) -> R<()> {
        fn visit<'i>(
            p: &mut Parser<'i, '_>,
            out: &mut Links,
            depth: u8,
            imgset: bool,
            steps: &mut u32,
        ) -> Result<(), ParseError<'i, ()>> {
            if depth > 40 {
                return Err(p.new_custom_error(()));
            }
            while !p.is_exhausted() {
                *steps += 1;
                if *steps > 150000 || out.items.len() >= MAX_GRAPH_EDGES {
                    return Err(p.new_custom_error(()));
                }
                let tok = p.next_including_whitespace_and_comments()?.clone();
                match tok {
                    Token::BadString(_)
                    | Token::BadUrl(_)
                    | Token::CloseCurlyBracket
                    | Token::CloseSquareBracket
                    | Token::CloseParenthesis => return Err(p.new_custom_error(())),
                    Token::UnquotedUrl(v) => out.items.push((v.to_string(), false)),
                    Token::QuotedString(v) if imgset => out.items.push((v.to_string(), false)),
                    Token::AtKeyword(v) if v.eq_ignore_ascii_case("import") => out
                        .items
                        .push((p.expect_url_or_string()?.to_string(), false)),
                    Token::Function(v) if v.eq_ignore_ascii_case("url") => {
                        let u =
                            p.parse_nested_block(|q| Ok(q.expect_string_cloned()?.to_string()))?;
                        out.items.push((u, false))
                    }
                    Token::Function(v) => {
                        let nested = v.eq_ignore_ascii_case("image-set")
                            || v.eq_ignore_ascii_case("-webkit-image-set");
                        p.parse_nested_block(|q| visit(q, out, depth + 1, nested, steps))?;
                    }
                    Token::ParenthesisBlock
                    | Token::SquareBracketBlock
                    | Token::CurlyBracketBlock => {
                        p.parse_nested_block(|q| visit(q, out, depth + 1, false, steps))?
                    }
                    _ => {}
                }
            }
            Ok(())
        }
        let mut i = ParserInput::new(text);
        visit(&mut Parser::new(&mut i), self, 0, false, &mut 0)
            .map_err(|_| "STATIC_PREVIEW_OPEN: unresolved CSS resource syntax".into())
    }
    fn html(&mut self, text: &str) -> R<()> {
        let doc = Html::parse_document(text);
        let all = Selector::parse("*").unwrap();
        for (i, e) in doc.select(&all).enumerate() {
            if i > 30000 {
                return reject("document limit");
            }
            let name = e.value().name();
            if matches!(name, "base" | "iframe" | "frame" | "object" | "embed") {
                return reject("nested documents / base URL not supported in isolated preview");
            }
            if name == "meta"
                && e.attr("http-equiv")
                    .is_some_and(|s| s.eq_ignore_ascii_case("refresh"))
            {
                return reject("automatic refresh requires a controlled route");
            }
            if let Some(css) = e.attr("style") {
                self.css(css)?
            }
            for (k, v) in e.value().attrs() {
                if k.starts_with("on") {
                    self.js(v)?
                }
            }
            if name == "style" {
                self.css(&e.text().collect::<String>())?
            }
            if name == "script" {
                match e
                    .attr("type")
                    .unwrap_or("")
                    .trim()
                    .to_ascii_lowercase()
                    .as_str()
                {
                    "" | "module" | "text/javascript" | "application/javascript" => {
                        if let Some(src) = e.attr("src") {
                            self.add(src, false)?
                        } else {
                            self.js(&e.text().collect::<String>())?
                        }
                    }
                    "application/json" | "application/ld+json" => {}
                    _ => return reject("unsupported script type; no project execution"),
                }
            }
            if matches!(name, "img" | "source" | "image" | "use") {
                for k in ["src", "href", "xlink:href"] {
                    if let Some(v) = e.attr(k) {
                        self.add(v, false)?
                    }
                }
                if let Some(set) = e.attr("srcset") {
                    if set.contains("data:") {
                        return reject("inline srcset requires conversion to local assets");
                    }
                    for cand in set.split(',') {
                        let mut words = cand.split_whitespace();
                        let v = words.next().ok_or("INVALID_SRCSET")?;
                        if words.count() > 1 {
                            return reject("unsupported srcset");
                        }
                        self.add(v, false)?
                    }
                }
            }
            if name == "link"
                && let Some(h) = e.attr("href")
            {
                let rel = e.attr("rel").unwrap_or("").to_ascii_lowercase();
                if rel.split_whitespace().any(|x| {
                    matches!(
                        x,
                        "stylesheet" | "icon" | "preload" | "modulepreload" | "apple-touch-icon"
                    )
                }) {
                    self.add(h, false)?
                } else if rel
                    .split_whitespace()
                    .any(|x| matches!(x, "preconnect" | "dns-prefetch" | "prefetch" | "manifest"))
                {
                    return reject("unavailable resource policy");
                }
            }
            if matches!(name, "a" | "area")
                && let Some(h) = e.attr("href")
            {
                self.add(h, true)?
            }
            if matches!(name, "video" | "audio" | "track") {
                return reject("media disabled by preview policy");
            }
            if matches!(name, "form" | "button" | "input") {
                for k in ["action", "formaction", "src"] {
                    if let Some(v) = e.attr(k)
                        && !v.is_empty()
                    {
                        self.add(v, true)?
                    }
                }
            }
        }
        Ok(())
    }
    // A conservative literal extractor, not a JS interpreter. Expressions affecting I/O
    // require an explicit snapshot manifest; any undeclared request is still blocked by
    // the real browser worker during verification. Arbitrary strings are never harvested.
    fn js(&mut self, text: &str) -> R<()> {
        #[derive(Clone, Copy)]
        enum Tok<'a> {
            Word(&'a str),
            Str(&'a str),
            Sym(u8),
            Dynamic,
        }
        let b = text.as_bytes();
        let mut t = Vec::new();
        let mut i = 0;
        while i < b.len() {
            if t.len() > 120000 {
                return reject("script size limit");
            }
            match b[i] {
                x if x.is_ascii_whitespace() => i += 1,
                b'/' if b.get(i + 1) == Some(&b'/') => {
                    i += 2;
                    while i < b.len() && b[i] != b'\n' {
                        i += 1
                    }
                }
                b'/' if b.get(i + 1) == Some(&b'*') => {
                    i += 2;
                    while i + 1 < b.len() && &b[i..i + 2] != b"*/" {
                        i += 1
                    }
                    if i + 1 >= b.len() {
                        return reject("unterminated script comment");
                    }
                    i += 2
                }
                q @ (b'\'' | b'"' | b'`') => {
                    let from = i + 1;
                    i = from;
                    let mut literal = q != b'`';
                    while i < b.len() && b[i] != q {
                        if b[i] == b'\\' {
                            literal = false;
                            i += 1
                        }
                        i += 1
                    }
                    if i >= b.len() {
                        return reject("unresolved script literal");
                    }
                    t.push(if literal {
                        Tok::Str(&text[from..i])
                    } else {
                        Tok::Dynamic
                    });
                    i += 1
                }
                x if x.is_ascii_alphabetic() || x == b'_' || x == b'$' => {
                    let from = i;
                    i += 1;
                    while i < b.len()
                        && (b[i].is_ascii_alphanumeric() || matches!(b[i], b'_' | b'$'))
                    {
                        i += 1
                    }
                    t.push(Tok::Word(&text[from..i]))
                }
                x => {
                    t.push(Tok::Sym(x));
                    i += 1
                }
            }
        }
        for (i, tok) in t.iter().enumerate() {
            let Tok::Word(w) = tok else { continue };
            let next = t.get(i + 1);
            let arg = t.get(i + 2);
            let prev = i.checked_sub(1).and_then(|n| t.get(n));
            let (v, nav) = match *w {
                "fetch" | "URL" if matches!(next, Some(Tok::Sym(b'('))) => (arg, false),
                "import" if matches!(next, Some(Tok::Sym(b'('))) => (arg, false),
                "import" | "from" if matches!(next, Some(Tok::Str(_))) => (next, false),
                "src" | "href"
                    if matches!(prev, Some(Tok::Sym(b'.')))
                        && matches!(next, Some(Tok::Sym(b'='))) =>
                {
                    (arg, *w == "href")
                }
                "XMLHttpRequest" | "WebSocket" | "EventSource" | "Worker" | "SharedWorker"
                | "importScripts" => {
                    self.unresolved = true;
                    continue;
                }
                _ => continue,
            };
            let pos =
                if matches!(*w, "from") || (*w == "import" && matches!(next, Some(Tok::Str(_)))) {
                    i + 1
                } else {
                    i + 2
                };
            if let Some(Tok::Str(v)) = v {
                if matches!(t.get(pos + 1), Some(Tok::Sym(b'+'))) {
                    self.unresolved = true
                } else {
                    self.add(v, nav)?
                }
            } else {
                self.unresolved = true
            }
        }
        Ok(())
    }
}
fn extract(path: &str, bytes: &[u8]) -> R<Links> {
    let mut out = Links::default();
    let e = ext(path).to_ascii_lowercase();
    if matches!(e.as_str(), "html" | "css" | "js" | "mjs" | "svg") {
        if bytes.len() > MAX_TEXT {
            return reject("text asset too large");
        }
        let s = std::str::from_utf8(bytes)?;
        match e.as_str() {
            "html" | "svg" => out.html(s)?,
            "css" => out.css(s)?,
            "js" | "mjs" => out.js(s)?,
            _ => {}
        }
    }
    Ok(out)
}
fn manifest_paths(v: Option<&Value>, scope: Option<&Scope>) -> R<Option<BTreeSet<String>>> {
    let Some(v) = v.filter(|v| !v.is_null()) else {
        return Ok(None);
    };
    let arr = v.as_array().ok_or("STATIC_MANIFEST_MUST_BE_AN_ARRAY")?;
    if arr.len() >= MAX_FILES {
        return reject("manifest too large");
    }
    let mut out = BTreeSet::from(["index.html".into()]);
    for x in arr {
        let p = resolved_path(
            "index.html",
            x.as_str().ok_or("NON_PATH_IN_STATIC_MANIFEST")?,
            true,
            scope,
        )?
        .ok_or("INVALID_STATIC_MANIFEST_ENTRY")?;
        out.insert(p);
    }
    Ok(Some(out))
}
#[cfg(test)]
fn collect_files(s: &Store, manifest: Option<&Value>) -> R<BTreeMap<String, Option<Vec<u8>>>> {
    collect_scoped_files(s, manifest, None)
}
fn collect_scoped_files(
    s: &Store,
    manifest: Option<&Value>,
    scope: Option<&Scope>,
) -> R<BTreeMap<String, Option<Vec<u8>>>> {
    let explicit = manifest_paths(manifest, scope)?;
    let mut queue: VecDeque<_> = explicit
        .clone()
        .unwrap_or_else(|| BTreeSet::from(["index.html".into()]))
        .into_iter()
        .collect();
    let mut files = BTreeMap::new();
    let mut queued: BTreeSet<_> = queue.iter().cloned().collect();
    let mut total = 0usize;
    while let Some(path) = queue.pop_front() {
        if let Some(scope) = scope {
            scope.check_source_file(s.project_root(), &path)?;
        }
        let bytes = s.read_source_file(&path)?;
        if let Some(bytes) = &bytes {
            total = total
                .checked_add(bytes.len())
                .ok_or("STATIC_SIZE_OVERFLOW")?;
            if total > MAX_TOTAL || bytes.len() > MAX_FILE {
                return reject("static asset budget exceeded");
            }
            let links = extract(&path, bytes)?;
            if links.unresolved && explicit.is_none() {
                return reject("dynamic resource URL requires an explicit local asset manifest");
            }
            for (raw, nav) in links.items {
                let Some(dep) = resolved_path(&path, &raw, nav, scope)? else {
                    continue;
                };
                if explicit.as_ref().is_some_and(|set| !set.contains(&dep)) {
                    return reject("dependency not authorized in explicit asset manifest");
                }
                if queued.insert(dep.clone()) {
                    if queued.len() > MAX_FILES {
                        return reject("too many dependencies");
                    }
                    queue.push_back(dep)
                }
            }
        } else if path != "index.html" || explicit.as_ref().is_some_and(|s| s.len() > 1) {
            return reject("declared static resource is missing");
        }
        files.insert(path, bytes);
    }
    Ok(files)
}
pub(super) const STUDIO_STYLESHEET: &str = "styles.css";

pub(super) fn portable_studio_dependencies(
    html: &str,
    styles: Option<&str>,
) -> R<BTreeSet<String>> {
    // The exported document must reopen with a different origin and root.
    for (name, body) in [("index.html", Some(html)), (STUDIO_STYLESHEET, styles)] {
        let Some(body) = body else {
            continue;
        };
        for (reference, _) in extract(name, body.as_bytes())?.items {
            let raw = reference.trim();
            if raw.starts_with('/') || raw.contains(':') || raw.contains('%') {
                return fail("STUDIO_EXPORT_REFERENCE_NOT_PORTABLE");
            }
        }
    }
    studio_dependencies(html, styles, None)
}

/// Parse only supplied bytes. No file in the user's source tree supplies a dependency.
pub(super) fn studio_dependencies(
    html: &str,
    styles: Option<&str>,
    scope: Option<&Scope>,
) -> R<BTreeSet<String>> {
    fn resolved(base: &str, bytes: &[u8], scope: Option<&Scope>) -> R<BTreeSet<String>> {
        let links = extract(base, bytes)?;
        if links.unresolved {
            return reject("dynamic asset in studio implementation");
        }
        // A visitor may follow a link to another site; the preview never does.
        // Forms, scripts and resources stay local.
        let page = Html::parse_document(std::str::from_utf8(bytes)?);
        let (out, posts) = (
            scraper::Selector::parse("a[href],area[href]").expect("static selector"),
            scraper::Selector::parse("[action],[formaction]").expect("static selector"),
        );
        let outward: BTreeSet<&str> = page
            .select(&out)
            .filter_map(|e| e.attr("href"))
            .filter(|h| h.trim().to_ascii_lowercase().starts_with("https://"))
            .collect();
        let posted = |raw: &str| {
            page.select(&posts)
                .any(|e| [e.attr("action"), e.attr("formaction")].contains(&Some(raw)))
        };
        let mut files = BTreeSet::new();
        for (raw, nav) in links.items {
            if nav && outward.contains(raw.as_str()) && !posted(&raw) {
                continue;
            }
            if raw.trim().to_ascii_lowercase().starts_with("data:") {
                return fail("INLINE_ASSET_NOT_AUTHORIZED");
            }
            if let Some(name) = resolved_path(base, &raw, nav, scope)? {
                files.insert(name);
            }
        }
        Ok(files)
    }
    let mut files = resolved("index.html", html.as_bytes(), scope)?;
    files.remove("index.html");
    if let Some(css) = styles {
        if !(1..=48_000).contains(&css.len()) || css.trim().is_empty() {
            return fail("INVALID_STUDIO_STYLESHEET");
        }
        let doc = Html::parse_document(html);
        let resources =
            scraper::Selector::parse("link[href],script[src]").expect("static selector");
        let mut linked = false;
        for node in doc.select(&resources) {
            let item = node.value();
            if item.name() == "script" {
                return fail("STUDIO_SCRIPT_MUST_BE_INLINE");
            }
            linked |= item.attr("href") == Some(STUDIO_STYLESHEET)
                && item.attr("rel").is_some_and(|r| {
                    r.split_ascii_whitespace()
                        .any(|token| token.eq_ignore_ascii_case("stylesheet"))
                });
        }
        if !linked || !files.remove(STUDIO_STYLESHEET) {
            return fail("STUDIO_STYLESHEET_LINK_REQUIRED");
        }
        let nested = resolved(STUDIO_STYLESHEET, css.as_bytes(), scope)?;
        if nested.contains(STUDIO_STYLESHEET) || nested.contains("index.html") {
            return fail("INVALID_STUDIO_STYLESHEET_REFERENCE");
        }
        files.extend(nested);
    } else if files.contains(STUDIO_STYLESHEET) {
        return fail("STUDIO_STYLESHEET_REQUIRED");
    }
    if files.len() > MAX_FILES - 1 - usize::from(styles.is_some()) {
        return reject("too many studio dependencies");
    }
    Ok(files)
}

pub(super) fn baseline(
    p: &Project,
    run: &str,
    artifact: &str,
    manifest: Option<&Value>,
) -> R<Snapshot> {
    let mut store = p.store()?;
    let scoped = super::scope::from_config(&p.root, &store.run(run)?.config)?;
    let files = collect_scoped_files(&store, manifest, scoped.as_ref())?;
    if scoped.is_some() && files.get("index.html").is_none_or(Option::is_none) {
        return super::scope::open("index.html non è disponibile nella cartella autorizzata");
    }
    Ok(store.proposed_snapshot(run, artifact, &files)?)
}
pub(super) fn clone_snapshot(
    p: &Project,
    old_run: &str,
    old_id: &str,
    new_run: &str,
    new_id: &str,
) -> R<Snapshot> {
    Ok(p.store()?.copy_snapshot(old_run, old_id, new_run, new_id)?)
}
pub(super) fn proposal(
    p: &Project,
    run: &str,
    id: &str,
    baseline_id: &str,
    html: &[u8],
) -> R<Snapshot> {
    let mut store = p.store()?;
    let old = store.snapshot(run, baseline_id)?;
    let scoped = super::scope::from_config(&p.root, &store.run(run)?.config)?;
    let links = extract("index.html", html)?;
    if scoped.is_some() && links.unresolved {
        return super::scope::open(
            "la proposta ha riferimenti dinamici non verificabili; usa risorse esplicite",
        );
    }
    for (raw, nav) in links.items {
        if let Some(dep) = resolved_path("index.html", &raw, nav, scoped.as_ref())?
            && dep != "index.html"
            && old.files.get(&dep).is_none_or(Option::is_none)
        {
            return reject("proposal requires a resource outside the frozen static snapshot");
        }
    }
    Ok(store.replace_entry(run, baseline_id, id, html)?)
}
/// The other baseline files must still match the tested capture when applying. Only the entry may be written.
pub(super) fn allowed(p: &Project, run: &str) -> R<BTreeSet<String>> {
    let store = p.store()?;
    let scoped = super::scope::from_config(&p.root, &store.run(run)?.config)?;
    let bound = store.snapshot(run, "baseline")?;
    if let Some(scope) = &scoped {
        for name in bound.files.keys() {
            scope.check_source_file(&p.root, name)?;
        }
    }
    if !bound.files.contains_key("index.html") {
        return reject("baseline is not an entry snapshot");
    }
    Ok(BTreeSet::from(["index.html".into()]))
}
fn undotted_components(p: &Path) -> R<()> {
    if !p
        .components()
        .all(|c| matches!(c, std::path::Component::Normal(_)))
    {
        return reject("invalid preview subdirectory");
    }
    if p.components().any(|c| {
        c.as_os_str()
            .to_str()
            .is_none_or(|v| v.starts_with('.') || v.contains('\\'))
    }) {
        return reject("invalid preview path");
    }
    Ok(())
}
fn ensure_private(root: &Path, rel: &Path) -> R<()> {
    undotted_components(rel)?;
    let mut d = root.to_path_buf();
    for c in rel {
        d.push(c);
        match fs::symlink_metadata(&d) {
            Ok(m) if m.is_dir() => {}
            Ok(_) => return reject("non-directory in private staging path"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                fs::create_dir(&d)?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    fs::set_permissions(&d, fs::Permissions::from_mode(0o700))?;
                }
            }
            Err(e) => return Err(e.into()),
        }
    }
    Ok(())
}
fn audit_tree(dir: &Path, base: &Path, snap: &Snapshot, n: &mut usize) -> R<()> {
    for entry in fs::read_dir(dir)? {
        let e = entry?;
        *n += 1;
        if *n > MAX_FILES * 16 {
            return reject("unrecognized contents in private preview");
        }
        let p = e.path();
        let rel = p
            .strip_prefix(base)?
            .to_str()
            .ok_or("INVALID_STAGING_ENTRY")?
            .replace('\\', "/");
        let ty = e.file_type()?;
        if ty.is_dir() {
            let key = format!("{rel}/");
            if !snap.files.keys().any(|k| k.starts_with(&key)) {
                return reject("untracked staging directory");
            }
            audit_tree(&p, base, snap, n)?
        } else if ty.is_file() {
            let expected = snap
                .files
                .get(&rel)
                .and_then(Option::as_ref)
                .ok_or("UNTRACKED_STAGING_FILE")?;
            let mut v = vec![];
            fs::File::open(&p)?
                .take(MAX_FILE as u64 + 1)
                .read_to_end(&mut v)?;
            if &design_harness_core::digest(&v) != expected {
                return reject("staging content mismatches frozen snapshot");
            }
        } else {
            return reject("symbolic or special staging file");
        }
    }
    Ok(())
}
pub(super) fn stage(s: &Store, snap: &Snapshot, job: &Path, dest: &Path) -> R<()> {
    if dest == job || dest.starts_with(s.project_root()) || job.canonicalize()? != job {
        return reject("preview must remain inside private job");
    }
    let rel = dest.strip_prefix(job)?;
    undotted_components(rel)?;
    ensure_private(job, rel)?;
    audit_tree(dest, dest, snap, &mut 0)?;
    for (rel, h) in &snap.files {
        let Some(h) = h else { continue };
        let path = Path::new(rel);
        undotted_components(path)?;
        if let Some(d) = path.parent() {
            ensure_private(dest, d)?
        }
        let target = dest.join(rel);
        if fs::symlink_metadata(&target).is_ok() {
            continue;
        }
        let bytes = s.read_blob(h)?;
        if bytes.len() > MAX_FILE {
            return reject("preview file too large");
        }
        let mut temp = tempfile::NamedTempFile::new_in(target.parent().ok_or("NO_DEST_PARENT")?)?;
        temp.write_all(&bytes)?;
        temp.as_file().sync_all()?;
        temp.persist_noclobber(target)?;
    }
    audit_tree(dest, dest, snap, &mut 0)?;
    Ok(())
}
pub(super) fn materialize(p: &Project, run: &str, snapshot_id: &str, dest: &Path) -> R<()> {
    let s = p.store()?;
    let snapshot = s.snapshot(run, snapshot_id)?;
    stage(&s, &snapshot, &p.job(run)?, dest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use design_harness_core::{Mode, Profile, digest};
    struct Demo {
        _tmp: tempfile::TempDir,
        project: std::path::PathBuf,
        job: std::path::PathBuf,
        store: Store,
        run: String,
    }
    impl Demo {
        fn new() -> Self {
            let tmp = tempfile::tempdir().unwrap();
            let project = tmp.path().join("site");
            let job = tmp.path().join("private-job");
            fs::create_dir(&project).unwrap();
            fs::create_dir(&job).unwrap();
            let mut store = Store::open(&tmp.path().join("data"), &project).unwrap();
            let sid = store.add_session("asset test").unwrap();
            let run = store
                .create_run(
                    &sid,
                    Mode::Redesign,
                    Profile::Fast,
                    &digest(b"goal"),
                    &serde_json::json!({}),
                )
                .unwrap();
            Self {
                _tmp: tmp,
                project,
                job: job.canonicalize().unwrap(),
                store,
                run,
            }
        }
        fn write(&self, name: &str, b: &[u8]) {
            let p = self.project.join(name);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, b).unwrap();
        }
    }
    #[test]
    fn html_css_js_routes_and_nested_assets_are_exact_and_private() {
        let mut d = Demo::new();
        d.write("index.html",br##"<link href="theme/base.css" rel="stylesheet"><script type=module src="scripts/start.js"></script><a href="/detail/?id=A#title">Open</a><a href="mailto:test@example.invalid">Contact</a>"##);
        d.write("detail/index.html", b"<p>Detail</p>");
        d.write(
            "theme/base.css",
            br#"@import "./fonts.css";.cover{background-image:url('../media/cover.svg')}"#,
        );
        d.write(
            "theme/fonts.css",
            br#"@font-face{font-family: example;src:url(../fonts/example.woff2)}"#,
        );
        d.write(
            "media/cover.svg",
            b"<svg viewBox='0 0 2 2'><path d='M0 0h1v1z'/></svg>",
        );
        d.write(
            "fonts/example.woff2",
            b"fixture font bytes; no rendering claim",
        );
        d.write(
            "scripts/start.js",
            br#"import {get} from './module.mjs'; fetch('/data/jobs.json');"#,
        );
        d.write("scripts/module.mjs", b"export const get=1;");
        d.write("data/jobs.json", b"{\"jobs\":[]}");
        d.write("unrelated-client-file.json", b"DO NOT READ");
        let files = collect_files(&d.store, None).unwrap();
        assert_eq!(files.len(), 9);
        let snap = d
            .store
            .proposed_snapshot(&d.run, "baseline", &files)
            .unwrap();
        let target = d.job.join("view/site");
        stage(&d.store, &snap, &d.job, &target).unwrap();
        stage(&d.store, &snap, &d.job, &target).unwrap();
        assert_eq!(
            fs::read(target.join("data/jobs.json")).unwrap(),
            files["data/jobs.json"].clone().unwrap()
        );
        assert!(!target.join("unrelated-client-file.json").exists());
        let next = d
            .store
            .replace_entry(&d.run, "baseline", "winner", b"<html>Updated</html>")
            .unwrap();
        assert_eq!(next.files["theme/fonts.css"], snap.files["theme/fonts.css"]);
        assert_ne!(next.files["index.html"], snap.files["index.html"]);
        assert_eq!(
            fs::read(d.project.join("index.html")).unwrap(),
            files["index.html"].clone().unwrap()
        );
        assert!(
            stage(&d.store, &next, &d.job, &target).is_err(),
            "an old private site cannot be used for a changed snapshot"
        );
        assert!(stage(&d.store, &next, &d.job, &d.project).is_err());
    }
    #[test]
    fn external_assets_missing_paths_and_escape_fail_closed() {
        let d = Demo::new();
        for html in [
            "<a href='https://outside.example/review'>Review</a>",
            "<img src=//outside.example/p.png>",
            "<link rel=stylesheet href='missing.css'>",
            "<img src='%2e%2e/private.png'>",
            "<script src='credentials.json'></script>",
            "<iframe srcdoc='x'></iframe>",
            "<link rel=stylesheet href='style.css'>",
        ] {
            d.write("index.html", html.as_bytes());
            d.write(
                "style.css",
                br#"body{background:url(https://outside.example/asset.png)}"#,
            );
            assert!(collect_files(&d.store, None).is_err(), "{html}");
        }
        #[cfg(unix)]
        {
            d.write("index.html", b"<img src='linked/p.png'>");
            std::os::unix::fs::symlink(&d.job, d.project.join("linked")).unwrap();
            fs::write(d.job.join("p.png"), b"private").unwrap();
            assert!(collect_files(&d.store, None).is_err());
        }
    }
    #[test]
    fn explicit_asset_manifest_bounds_dynamic_resources() {
        let d = Demo::new();
        d.write(
            "index.html",
            b"<script>const filename='jobs.json';fetch(filename)</script>",
        );
        d.write("jobs.json", b"[]");
        d.write("unrelated.json", b"outside");
        assert!(collect_files(&d.store, None).is_err());
        let files = collect_files(&d.store, Some(&serde_json::json!(["jobs.json"]))).unwrap();
        assert_eq!(files.len(), 2);
        assert!(!files.contains_key("unrelated.json"));
        d.write("index.html", b"<script src='app.js'></script>");
        d.write("app.js", b"void 0");
        assert!(collect_files(&d.store, Some(&serde_json::json!(["jobs.json"]))).is_err());
        assert!(collect_files(&d.store, Some(&serde_json::json!({"assets":["app.js"]}))).is_err());
        assert!(
            collect_files(
                &d.store,
                Some(&serde_json::json!(["https://example.test/a.js"]))
            )
            .is_err()
        );
    }
    #[test]
    fn only_unpopulated_create_can_lack_the_entry() {
        let d = Demo::new();
        let files = collect_files(&d.store, None).unwrap();
        assert_eq!(files, BTreeMap::from([("index.html".into(), None)]));
        assert!(collect_files(&d.store, Some(&serde_json::json!(["about/"]))).is_err());
    }
    #[test]
    fn selected_paths_normalize_only_inside_the_root() {
        assert_eq!(
            selected_path("theme/one.css", "./../fonts/Mio%20font.woff2?rev=1", false).unwrap(),
            Some("fonts/Mio font.woff2".into())
        );
        assert!(selected_path("theme/one.css", "../../escape.png", false).is_err());
        assert!(selected_path("x.html", "/dir%2fother.png", false).is_err());
        assert!(selected_path("x.html", "/.git/config", false).is_err());
        assert_eq!(selected_path("x.html", "#local", true).unwrap(), None);
        assert_eq!(
            selected_path("x.html", "/gallery", true).unwrap(),
            Some("gallery/index.html".into())
        );
    }
}
