use crate::{Result, Signature, arr, digest, graph_signature, string};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::File,
    io::Read,
    path::{Component, Path, PathBuf},
};

const MAX_FILE: u64 = 12 * 1024 * 1024;
const MAX_ROWS: usize = 4096;
const FAMILIES: [&str; 6] = [
    "landing",
    "operate",
    "commerce",
    "service",
    "editorial",
    "redesign",
];
/// Immutable normalized library, built completely before a write coordinator may import it.
#[derive(Debug)]
pub struct Catalog {
    pub rows: Vec<Value>,
    pub pairs: Vec<Value>,
    pub counts: CatalogCounts,
    pub(crate) signals: BTreeMap<String, Signature>,
}
#[derive(Clone, Debug, Serialize, Default)]
pub struct CatalogCounts {
    pub families: usize,
    pub records: usize,
    pub external: usize,
    pub variants: usize,
    pub pairs: usize,
    pub screenshots: usize,
    pub graphs: usize,
}

fn local(root: &Path, rel: &str, ext: &str) -> Result<PathBuf> {
    let p = Path::new(rel);
    if rel.len() > 500
        || rel.contains('\\')
        || rel.contains(':')
        || !rel.starts_with("knowledge/")
        || !p.components().all(|c| matches!(c, Component::Normal(_)))
        || p.extension().and_then(|s| s.to_str()) != Some(ext)
    {
        return Err("LIBRARY_PATH_REJECTED".into());
    }
    let mut cur = root.to_owned();
    for c in p.components() {
        cur.push(c);
        if cur
            .symlink_metadata()
            .map_err(|_| format!("LIBRARY_MISSING: {rel}"))?
            .is_symlink()
        {
            return Err("LIBRARY_SYMLINK_REJECTED".into());
        }
    }
    if !cur.is_file() {
        return Err("LIBRARY_NONFILE".into());
    }
    Ok(cur)
}
fn read(root: &Path, p: &str, ext: &str) -> Result<Vec<u8>> {
    let file = File::open(local(root, p, ext)?).map_err(|_| format!("LIBRARY_UNREADABLE: {p}"))?;
    let mut bytes = Vec::new();
    file.take(MAX_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "LIBRARY_READ")?;
    if bytes.len() as u64 > MAX_FILE {
        return Err("LIBRARY_FILE_TOO_LARGE".into());
    }
    Ok(bytes)
}
fn json(bytes: &[u8]) -> Result<Value> {
    serde_json::from_slice(bytes).map_err(|e| format!("LIBRARY_JSON: {e}"))
}
fn jsonl(root: &Path, p: &str) -> Result<Vec<Value>> {
    let b = read(root, p, "jsonl")?;
    let s = std::str::from_utf8(&b).map_err(|_| "LIBRARY_ENCODING")?;
    let mut v = vec![];
    for l in s.lines() {
        if v.len() >= MAX_ROWS || l.len() > 256 * 1024 {
            return Err("LIBRARY_ROW_LIMIT".into());
        }
        v.push(json(l.as_bytes())?);
    }
    Ok(v)
}
fn hashed(root: &Path, p: &str, ext: &str, hash: &str) -> Result<Vec<u8>> {
    let b = read(root, p, ext)?;
    if digest(&b) != hash {
        return Err(format!("LIBRARY_HASH_MISMATCH: {p}"));
    }
    Ok(b)
}
fn valid_date(s: &str) -> bool {
    if s.len() != 10 || !s.is_ascii() {
        return false;
    }
    let raw = s.as_bytes();
    if !raw.iter().enumerate().all(|(i, c)| {
        if i == 4 || i == 7 {
            *c == b'-'
        } else {
            c.is_ascii_digit()
        }
    }) {
        return false;
    }
    let (Ok(y), Ok(m), Ok(d)) = (
        s[..4].parse::<u16>(),
        s[5..7].parse::<usize>(),
        s[8..].parse::<u8>(),
    ) else {
        return false;
    };
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    (1..=12).contains(&m)
        && d >= 1
        && d <= [
            31,
            if leap { 29 } else { 28 },
            31,
            30,
            31,
            30,
            31,
            31,
            30,
            31,
            30,
            31,
        ][m - 1]
}
fn valid_source_url(url: &str) -> bool {
    if url.len() > 2048
        || url
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
        || url.contains('@')
    {
        return false;
    }
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let mut parts = host.split('.');
    host.len() <= 253
        && parts.clone().count() >= 2
        && parts.all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}
pub fn validate_record(r: &Value, family: &str) -> Result<()> {
    let obj = r.as_object().ok_or("REFERENCE_FORMAT")?;
    let fields = [
        "id",
        "origin",
        "captured",
        "digest",
        "rights",
        "role",
        "task",
        "summary",
        "structure",
    ];
    if obj.len() != fields.len() || !fields.iter().all(|k| obj.contains_key(*k)) {
        return Err("REFERENCE_FIELDS".into());
    }
    let id = string(r, "id")?;
    let origin = string(r, "origin")?;
    let hash = string(r, "digest")?;
    if id.len() > 128
        || !id
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        || !(id.starts_with("ext-") || id.starts_with("local-"))
        || hash.len() != 64
        || !hash
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        || !valid_date(string(r, "captured")?)
    {
        return Err("REFERENCE_ID_DATE_HASH".into());
    }
    for k in ["task", "summary"] {
        string(r, k)?;
    }
    let s = &r["structure"];
    for k in [
        "title",
        "quality",
        "verification",
        "measurement",
        "digest_scope",
    ] {
        string(s, k)?;
    }
    if s["schema_version"] != 1 || string(s, "family")? != family || !FAMILIES.contains(&family) {
        return Err("REFERENCE_FAMILY_VERSION".into());
    }
    let tags = arr(s, "tags", 128)?;
    let mut tag_seen = BTreeSet::new();
    for t in tags {
        if !t
            .as_str()
            .is_some_and(|s| s.len() <= 256 && tag_seen.insert(s))
        {
            return Err("REFERENCE_TAGS".into());
        }
    }
    if !["direct", "cross_domain", "negative"].contains(&string(r, "role")?) {
        return Err("REFERENCE_ROLE".into());
    }
    if id.starts_with("ext-") {
        if !valid_source_url(origin)
            || r["rights"] != "metadata"
            || ![
                "case_study",
                "product_documentation",
                "pattern",
                "research",
                "standard",
            ]
            .contains(&string(s, "kind")?)
            || s["visual_status"] != "external_not_captured"
            || s["digest_scope"] != "authored_source_card_input_not_remote_content"
            || !s.get("observed_graph").is_some_and(Value::is_null)
            || !s.get("visual_features").is_some_and(Value::is_null)
            || s.get("captures").is_some()
            || s.get("html_path").is_some()
            || s.get("redistribute_source_assets") != Some(&Value::Bool(false))
        {
            return Err("EXTERNAL_METADATA_ONLY".into());
        }
    } else if !origin.starts_with("fixture:")
        || !["owned", "permitted"].contains(&string(r, "rights")?)
        || s["kind"] != "fixture"
        || s["visual_status"] != "captured_local"
        || s["digest_scope"] != "html_bytes"
    {
        return Err("FIXTURE_PROVENANCE".into());
    }
    Ok(())
}
pub(crate) fn features(v: &Value) -> Option<Vec<f64>> {
    if v["method"] != "grayscale-128-grid4-v1" || v["source"] != "full_page_screenshot" {
        return None;
    }
    let mut out = vec![];
    for key in ["luminance_proxy", "edge_mean"] {
        let a = v[key].as_array()?;
        if a.len() != 16 {
            return None;
        }
        for n in a {
            let x = n.as_f64()?;
            if !(0.0..=1.0).contains(&x) {
                return None;
            }
            out.push(x)
        }
    }
    Some(out)
}
impl Catalog {
    pub fn load(root: &Path) -> Result<Self> {
        let root = root.canonicalize().map_err(|_| "LIBRARY_ROOT")?;
        let manifest = json(&read(&root, "knowledge/manifest.json", "json")?)?;
        if manifest["library_version"] != "1.0.0" || manifest["root_relative_paths"] != true {
            return Err("LIBRARY_VERSION".into());
        }
        let mut counts = CatalogCounts::default();
        let mut rows = vec![];
        let mut pairs = vec![];
        let mut signals = BTreeMap::new();
        let mut seen = BTreeSet::new();
        let mut origins = BTreeSet::new();
        let mut families_seen = BTreeSet::new();
        for family in arr(&manifest, "families", 6)? {
            let fam = string(family, "id")?;
            if !FAMILIES.contains(&fam) || !families_seen.insert(fam) {
                return Err("LIBRARY_FAMILY".into());
            }
            let records = jsonl(&root, string(family, "catalog")?)?;
            let (mut ext, mut loc) = (0u64, 0u64);
            for mut r in records {
                validate_record(&r, fam)?;
                let id = string(&r, "id")?.to_owned();
                if !seen.insert(id.clone())
                    || !origins.insert((
                        string(&r, "origin")?.to_owned(),
                        string(&r, "digest")?.to_owned(),
                    ))
                {
                    return Err("DUPLICATE_REFERENCE".into());
                }
                let s = &r["structure"];
                if id.starts_with("ext-") {
                    ext += 1;
                } else {
                    loc += 1;
                    let html = string(s, "html_path")?;
                    hashed(&root, html, "html", string(&r, "digest")?)?;
                    let case = json(&read(&root, string(s, "case_path")?, "json")?)?;
                    let variant = if r["role"] == "negative" {
                        "bad"
                    } else {
                        "good"
                    };
                    let v = &case["capture"]["variants"][variant];
                    if case["task"] != r["task"]
                        || case["family"] != fam
                        || v["html"] != html
                        || v["html_sha256"] != r["digest"]
                        || v["captures"] != s["captures"]
                    {
                        return Err("FIXTURE_CASE_MISMATCH".into());
                    }
                    let mut matched = false;
                    let mut widths = BTreeSet::new();
                    for cap in arr(s, "captures", 32)? {
                        let w = cap["viewport"][0].as_u64().ok_or("FIXTURE_VIEWPORT")?;
                        if !widths.insert(w) {
                            return Err("DUPLICATE_CAPTURE".into());
                        }
                        if cap.get("screenshot").is_none() {
                            if cap.get("graph").is_some() {
                                return Err("MISSING_CAPTURE_IMAGE".into());
                            }
                            continue;
                        }
                        let gp = string(cap, "graph")?;
                        let data = hashed(
                            &root,
                            string(cap, "screenshot")?,
                            "png",
                            string(cap, "sha256")?,
                        )?;
                        if data.get(..8) != Some(b"\x89PNG\r\n\x1a\n")
                            || data.len() < 24
                            || u32::from_be_bytes(data[16..20].try_into().unwrap()) as u64
                                != cap["screenshot_size"][0].as_u64().unwrap_or(0)
                            || u32::from_be_bytes(data[20..24].try_into().unwrap()) as u64
                                != cap["screenshot_size"][1].as_u64().unwrap_or(0)
                        {
                            return Err("FIXTURE_PNG".into());
                        }
                        let gr = json(&hashed(&root, gp, "json", string(cap, "graph_sha256")?)?)?;
                        let g = graph_signature(&gr)?;
                        if gr["viewport"] != cap["viewport"]
                            || gr["document"] != cap["document"]
                            || arr(&gr, "nodes", 16384)?.len() as u64
                                != cap["node_count"].as_u64().unwrap_or(u64::MAX)
                        {
                            return Err("FIXTURE_GRAPH_BINDING".into());
                        }
                        if features(&cap["features"]).is_none() {
                            return Err("FIXTURE_FEATURES".into());
                        }
                        if s["observed_graph"] == gp && cap["features"] == s["visual_features"] {
                            matched = true;
                            signals.insert(id.clone(), g);
                        }
                        counts.screenshots += 1;
                        counts.graphs += 1;
                    }
                    if !matched || widths.len() < 2 {
                        return Err("FIXTURE_UNBOUND_SIGNAL".into());
                    }
                }
                r["structure"]["reference_id"] = Value::String(id);
                rows.push(r);
            }
            if family["external"] != ext || family["local"] != loc {
                return Err("LIBRARY_FAMILY_COUNT".into());
            }
            counts.external += ext as usize;
            counts.variants += loc as usize;
            for p in jsonl(&root, string(family, "critiques")?)? {
                if p["family"] != fam {
                    return Err("CRITIQUE_FAMILY".into());
                }
                pairs.push(p)
            }
        }
        let mut paired = BTreeSet::new();
        let by: BTreeMap<_, _> = rows
            .iter()
            .map(|r| (r["id"].as_str().unwrap(), r))
            .collect();
        for p in &pairs {
            let b = string(p, "before_id")?;
            let a = string(p, "after_id")?;
            let bad = by.get(b).ok_or("CRITIQUE_PAIR")?;
            let good = by.get(a).ok_or("CRITIQUE_PAIR")?;
            if !paired.insert(b)
                || !paired.insert(a)
                || bad["role"] != "negative"
                || good["role"] != "direct"
                || bad["structure"]["paired_id"] != a
                || good["structure"]["paired_id"] != b
                || bad["task"] != p["task"]
                || good["task"] != p["task"]
                || bad["structure"]["family"] != p["family"]
            {
                return Err("CRITIQUE_PAIR".into());
            }
        }
        counts.records = rows.len();
        counts.pairs = pairs.len();
        counts.families = families_seen.len();
        let s = &manifest["stats"];
        if counts.families != 6
            || counts.variants != paired.len()
            || s["reference_records"] != counts.records
            || s["critique_pairs"] != counts.pairs
            || s["fixture_variants"] != counts.variants
            || s["external_cards"] != counts.external
            || s["graphs"] != counts.graphs
            || s["screenshots"] != counts.screenshots
        {
            return Err("LIBRARY_INCOMPLETE".into());
        }
        Ok(Self {
            rows,
            pairs,
            counts,
            signals,
        })
    }
}
