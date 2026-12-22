//! Private design handoff derived from a coordinator-verified candidate. This module does
//! no reads, writes, or network activity and never decides whether applying or publishing is safe.
use crate::{Result, digest, good_id, graph_signature, memory_tokens};
use design_harness_core::tr;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const OBS: &str = "harnessObserved";
const EXT: &str = "org.design-harness.observation";
const VERSION: &str = "design-harness-memory/1";
const BEGIN: &str = "<!-- BEGIN DESIGN HARNESS MEMORY 1 -->";
const END: &str = "<!-- END DESIGN HARNESS MEMORY 1 -->";
#[derive(Clone, Debug, Serialize)]
pub struct DesignMemory {
    pub design_md: String,
    pub tokens: Value,
    pub provenance: Value,
    pub product_md: String,
    pub content_md: String,
    pub decisions_md: String,
}
impl DesignMemory {
    pub fn files(&self) -> BTreeMap<String, Vec<u8>> {
        let to_json = |v: &Value| {
            let mut out = serde_json::to_vec_pretty(v).expect("only valid JSON values");
            out.push(b'\n');
            out
        };
        BTreeMap::from([
            ("DESIGN.md".into(), self.design_md.as_bytes().to_vec()),
            ("design.tokens.json".into(), to_json(&self.tokens)),
            ("provenance.json".into(), to_json(&self.provenance)),
            ("PRODUCT.md".into(), self.product_md.as_bytes().to_vec()),
            ("content.md".into(), self.content_md.as_bytes().to_vec()),
            ("DECISIONS.md".into(), self.decisions_md.as_bytes().to_vec()),
            ("assets.json".into(), to_json(&self.provenance["assets"])),
        ])
    }
}
/// Validate the supported Design Tokens profile. All aliases are resolved locally and cycles
/// or unknown references are rejected. No imports, $extends, or remote JSON document resolution.
pub fn validate_design_tokens(v: &Value) -> Result<()> {
    memory_tokens::validate(v, false).map(|_| ())
}
fn str_opt<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 16384)
}
fn text<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    str_opt(v, k).ok_or_else(|| format!("MEMORY_FIELD_REQUIRED: {k}"))
}
fn id<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    let t = text(v, k)?;
    if !good_id(t) {
        return Err(format!("MEMORY_INVALID_ID: {k}"));
    }
    Ok(t)
}
fn hash(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
fn hash_at<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    let t = text(v, k)?;
    if !hash(t) {
        return Err(format!("MEMORY_INVALID_DIGEST: {k}"));
    }
    Ok(t)
}
fn sha(v: &Value) -> String {
    digest(&serde_json::to_vec(v).expect("Value is JSON"))
}
fn md(s: &str) -> String {
    let mut o = String::new();
    for ch in s.chars().take(2000) {
        match ch {
            '\r' | '\n' | '\t' => o.push(' '),
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '\\' | '*' | '_' | '[' | ']' | '(' | ')' | '|' | '#' | '`' | '!' | '~' => {
                o.push('\\');
                o.push(ch);
            }
            c if !c.is_control() => o.push(c),
            _ => {}
        }
    }
    o
}
fn named(out: &mut String, label: &str, v: &Value, k: &str) {
    if let Some(s) = str_opt(v, k) {
        out.push_str(&format!("- **{label}:** {}\n", md(s)))
    }
}
fn digest_ref(v: &Value) -> Option<Value> {
    if let Some(s) = v.as_str().filter(|s| good_id(s)) {
        return Some(json!(s));
    }
    let id = v.get("id").and_then(Value::as_str).filter(|s| good_id(s))?;
    let sha = v
        .get("sha256")
        .and_then(Value::as_str)
        .filter(|s| hash(s))?;
    Some(json!({"id":id,"sha256":sha}))
}
fn rgb(css: &str) -> Option<Value> {
    if css == "transparent" {
        return Some(json!({"colorSpace":"srgb","components":[0,0,0],"alpha":0}));
    }
    let v = css
        .strip_prefix("rgb(")
        .or_else(|| css.strip_prefix("rgba("))?
        .strip_suffix(')')?;
    let parts = v
        .split([',', ' ', '/'])
        .filter(|p| !p.is_empty())
        .collect::<Vec<_>>();
    if !(3..=4).contains(&parts.len()) {
        return None;
    }
    let channel = |s: &str| {
        let n = s.parse::<f64>().ok()?;
        (0.0..=255.0).contains(&n).then_some(n / 255.0)
    };
    let [r, g, b] = [channel(parts[0])?, channel(parts[1])?, channel(parts[2])?];
    let a = parts.get(3).map_or(Some(1.0), |s| s.parse::<f64>().ok())?;
    (0.0..=1.0)
        .contains(&a)
        .then(|| json!({"colorSpace":"srgb","components":[r,g,b],"alpha":a}))
}
fn px(s: &str) -> Option<Value> {
    let n = s.strip_suffix("px")?.parse::<f64>().ok()?;
    (0.0..=20_000.0)
        .contains(&n)
        .then(|| json!({"value":if n==0.0{0.0}else{n},"unit":"px"}))
}
fn font(s: &str) -> Option<Value> {
    // Chromium emits comma separated family names; avoid inventing a stack when CSS
    // escapes, quoted commas or unsupported constructs make a plain split ambiguous.
    if s.len() > 256
        || s.contains('\\')
        || s.chars()
            .any(|c| c.is_control() || matches!(c, '(' | ')' | ';' | '{' | '}'))
    {
        return None;
    }
    let mut family = Vec::new();
    for tok in s.split(',') {
        let v = tok.trim();
        let f = if v.starts_with('"') || v.starts_with('\'') {
            let q = v.chars().next()?;
            let body = v.strip_prefix(q)?.strip_suffix(q)?;
            if body.contains(['"', '\'']) {
                return None;
            }
            body
        } else if v.contains(['"', '\'']) {
            return None;
        } else {
            v
        };
        if f.is_empty() {
            return None;
        }
        family.push(f);
    }
    (!family.is_empty() && family.len() <= 16).then(|| {
        if family.len() == 1 {
            json!(family[0])
        } else {
            json!(family)
        }
    })
}
struct Observation {
    kind: &'static str,
    value: Value,
    total: usize,
    seen_surfaces: BTreeSet<usize>,
    examples: Vec<Value>,
}
fn observe(style: &Value, mut take: impl FnMut(&'static str, &'static str, Value)) {
    for (field, property) in [("color", "color"), ("background", "background-color")] {
        if let Some(v) = style[field].as_str().and_then(rgb) {
            take(property, "color", v)
        }
    }
    if let Some(v) = style["font"].as_str().and_then(font) {
        take("font-family", "fontFamily", v)
    }
    for (key, prop) in [("size", "font-size"), ("line", "line-height")] {
        if let Some(v) = style[key].as_str().and_then(px) {
            take(prop, "dimension", v)
        }
    }
    if let Some(w) = style["weight"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|n| (1.0..=1000.0).contains(n))
    {
        take("font-weight", "fontWeight", json!(w))
    }
    if let Some(s) = style["padding"].as_str() {
        let p = s
            .split_ascii_whitespace()
            .map(px)
            .collect::<Option<Vec<_>>>();
        if let Some(p) = p {
            let sides = match p.as_slice() {
                [a] => Some([a, a, a, a]),
                [a, b] => Some([a, b, a, b]),
                [a, b, c] => Some([a, b, c, b]),
                [a, b, c, d] => Some([a, b, c, d]),
                _ => None,
            };
            if let Some(side) = sides {
                for (prop, v) in [
                    "padding-top",
                    "padding-right",
                    "padding-bottom",
                    "padding-left",
                ]
                .into_iter()
                .zip(side)
                {
                    take(prop, "dimension", v.clone());
                }
            }
        }
    }
}
fn capture_rows(input: &Value, snapshot: &str) -> Result<(Value, Value, Vec<String>)> {
    let cs = input["captures"]
        .as_array()
        .filter(|v| !v.is_empty() && v.len() <= 64)
        .ok_or("MEMORY_CAPTURES_REQUIRED")?;
    let mut keyed = BTreeMap::new();
    let mut gaps = Vec::new();
    for c in cs {
        if c.get("snapshot").is_some_and(|s| s != snapshot) {
            return Err("MEMORY_STALE_CAPTURE".into());
        }
        let route = text(c, "route")?;
        let state = text(c, "state")?;
        if route.len() > 400
            || !route.starts_with('/')
            || route.starts_with("//")
            || state.len() > 100
        {
            return Err("MEMORY_INVALID_SURFACE".into());
        }
        let graph = c.get("graph").ok_or("MEMORY_GRAPH_REQUIRED")?;
        if graph["nodes"].as_array().is_none_or(|ns| ns.len() > 480) {
            return Err("MEMORY_GRAPH_NODES_LIMIT".into());
        }
        graph_signature(graph)?;
        let ss = hash_at(c, "screenshot_sha256")?;
        let vp = graph["metrics"]
            .get("viewport")
            .or_else(|| graph.get("viewport"))
            .and_then(Value::as_array)
            .filter(|v| v.len() == 2)
            .ok_or("MEMORY_VIEWPORT_REQUIRED")?;
        let size = |n: &Value| {
            n.as_u64()
                .filter(|s| (1..=16_384).contains(s))
                .ok_or("MEMORY_INVALID_VIEWPORT")
        };
        let (w, h) = (size(&vp[0])?, size(&vp[1])?);
        if keyed.insert((route, state, w, h), (c, graph, ss)).is_some() {
            return Err("MEMORY_DUPLICATE_SURFACE".into());
        }
    }
    let mut captures = vec![];
    let mut observations = BTreeMap::<(&str, String), Observation>::new();
    for (i, ((route, state, w, h), (c, g, ss))) in keyed.into_iter().enumerate() {
        let s_id = format!("surface-{}", i + 1);
        let truncated = g["truncated"] == true;
        let mut sampled = 0;
        if !truncated {
            for node in g["nodes"].as_array().ok_or("MEMORY_GRAPH_REQUIRED")? {
                if node["source"] != "dom" || node["visible"] != true {
                    continue;
                }
                let Some(nodeid) = node["id"].as_str().filter(|s| good_id(s)) else {
                    continue;
                };
                if !node["style"].is_object() {
                    continue;
                }
                sampled += 1;
                observe(&node["style"], |p, kind, value| {
                    let k = (p, serde_json::to_string(&value).expect("valid Value"));
                    let o = observations.entry(k).or_insert_with(|| Observation {
                        kind,
                        value,
                        total: 0,
                        seen_surfaces: BTreeSet::new(),
                        examples: vec![],
                    });
                    o.total += 1;
                    o.seen_surfaces.insert(i);
                    if o.examples.len() < 12 {
                        o.examples.push(json!({"surface":s_id,"node":nodeid,"offscreen":node["offscreen"].as_bool()}));
                    }
                });
            }
        }
        if sampled == 0 {
            gaps.push(format!(
                "{}: {}",
                s_id,
                if truncated {
                    "TRUNCATED_GRAPH_NOT_USED"
                } else {
                    "NO_VISIBLE_STYLED_DOM"
                }
            ));
        }
        let graph_ref = c
            .get("graph_artifact")
            .map(|v| digest_ref(v).ok_or("MEMORY_INVALID_GRAPH_ARTIFACT"))
            .transpose()?;
        captures.push(json!({"id":s_id,"route":route,"state":state,"viewport":[w,h],"graph_json_digest":sha(g),"graph_artifact":graph_ref,"screenshot_sha256":ss,"snapshot":snapshot,"captured_snapshot_field_present":c.get("snapshot").is_some(),"visible_styled_nodes_considered":sampled,"graph_truncated":truncated,
    "horizontal_overflow_px":g["metrics"]["horizontalOverflow"].as_u64(),"document_px":g["metrics"]["document"].as_array().filter(|a|a.len()==2&&a.iter().all(|v|v.as_u64().is_some()))}));
    }
    let mut groups = serde_json::Map::new();
    let mut rows = BTreeMap::<&str, Vec<Observation>>::new();
    for ((prop, _), v) in observations {
        rows.entry(prop).or_default().push(v)
    }
    for (p, mut os) in rows {
        os.sort_by(|a, b| {
            b.seen_surfaces
                .len()
                .cmp(&a.seen_surfaces.len())
                .then_with(|| b.total.cmp(&a.total))
                .then_with(|| a.value.to_string().cmp(&b.value.to_string()))
        });
        let skipped = os.len().saturating_sub(12);
        if skipped > 0 {
            gaps.push(format!(
                "{}: {} less frequent values not exported",
                p, skipped
            ));
        }
        let mut group = serde_json::Map::new();
        for (i, o) in os.into_iter().take(12).enumerate() {
            group.insert(format!("sample-{:02}",i+1),json!({"$type":o.kind,"$value":o.value,"$extensions":{(EXT):{"property":p,"samples":o.total,"surfaces":o.seen_surfaces.len(),"evidence":o.examples,"evidence_sampling":"first_at_most_12"}}}));
        }
        groups.insert(p.into(), Value::Object(group));
    }
    if groups.is_empty() {
        gaps.push("NO_SUPPORTED_STYLES_OBSERVED".into());
    }
    groups.insert(
        "$extensions".into(),
        json!({(EXT):{"version":VERSION,"snapshot":snapshot,"scope":"observed_css_not_normative"}}),
    );
    Ok((Value::Array(captures), Value::Object(groups), gaps))
}

fn managed(old: Option<&str>, block: &str, title: &str) -> Result<String> {
    let data = format!("{BEGIN}\n{block}\n{END}");
    if let Some(old) = old {
        if old.len() > 256 * 1024 {
            return Err("MEMORY_EXISTING_DESIGN_TOO_LARGE".into());
        }
        match (old.matches(BEGIN).count(), old.matches(END).count()) {
            (0, 0) => {
                return Ok(format!(
                    "{old}{}\n{data}\n",
                    if old.ends_with('\n') { "" } else { "\n" }
                ));
            }
            (1, 1) => {
                let a = old.find(BEGIN).unwrap();
                let b = old.find(END).unwrap();
                // Never edit YAML front matter or markers embedded in local lines.
                let starts_line = |i: usize| i == 0 || old.as_bytes()[i - 1] == b'\n';
                let ends_line =
                    |i: usize| i == old.len() || matches!(old.as_bytes()[i], b'\n' | b'\r');
                if b <= a
                    || !starts_line(a)
                    || !starts_line(b)
                    || !ends_line(a + BEGIN.len())
                    || !ends_line(b + END.len())
                {
                    return Err("MEMORY_EXISTING_MARKERS_AMBIGUOUS".into());
                }
                if old.lines().next() == Some("---") {
                    let yaml_end = old
                        .split_inclusive('\n')
                        .scan(0, |n, s| {
                            let i = *n;
                            *n += s.len();
                            Some((i, s))
                        })
                        .skip(1)
                        .find(|(_, s)| s.trim_end() == "---")
                        .map(|(i, _)| i)
                        .ok_or("MEMORY_EXISTING_FRONTMATTER_NOT_CLOSED")?;
                    if a < yaml_end {
                        return Err("MEMORY_EXISTING_MARKERS_IN_FRONTMATTER".into());
                    }
                }
                return Ok(format!("{}{data}{}", &old[..a], &old[b + END.len()..]));
            }
            _ => return Err("MEMORY_EXISTING_MARKERS_AMBIGUOUS".into()),
        }
    }
    // Google DESIGN.md alpha adapter emits metadata only: values remain in one DTCG source.
    let quoted = serde_json::to_string(
        &title
            .chars()
            .filter(|c| !c.is_control())
            .take(100)
            .collect::<String>(),
    )
    .expect("string serializable")
    .replace('<', "\\u003c")
    .replace('>', "\\u003e")
    .replace('&', "\\u0026");
    Ok(format!(
        "---\nversion: alpha\nname: {quoted}\ndescription: \"{}\"\n---\n\n# DESIGN\n\n{data}\n",
        tr(
            "Guida alla direzione selezionata e alle osservazioni verificabili",
            "Guide to the chosen direction and to what can be verified"
        )
    ))
}
fn selected(input: &Value, snapshot: &str) -> Result<(String, Option<String>)> {
    let by = text(input, "selected_by")?;
    match by {
        "system" => {
            if input.get("approval").is_some_and(|v| !v.is_null()) {
                return Err("MEMORY_UNEXPECTED_APPROVAL".into());
            }
            Ok((by.into(), None))
        }
        "user" => {
            let v = &input["approval"];
            if v["snapshot"] != snapshot {
                return Err("MEMORY_APPROVAL_NOT_BOUND".into());
            }
            let rid = id(v, "receipt_id")?;
            Ok((by.into(), Some(rid.into())))
        }
        _ => Err("MEMORY_INVALID_SELECTION_ORIGIN".into()),
    }
}
fn content(contract: &Value) -> String {
    let mut copy = tr(
        "# Contenuti\n\nTesto del contratto, non una raccolta di testi inventata dal renderer.\n\n",
        "# Content\n\nText from the contract, not a set of texts invented by the renderer.\n\n",
    )
    .to_string();
    let Some(value) = contract.get("content").or_else(|| contract.get("copy")) else {
        copy.push_str(tr(
            "Nessun inventario di copy esplicito nel contratto. Nessun testo del DOM esportato.\n",
            "No explicit list of texts in the contract. No text exported from the DOM.\n",
        ));
        return copy;
    };
    match value {
        Value::String(s) => copy.push_str(&format!("{}\n", md(s))),
        Value::Array(a) => {
            for item in a.iter().take(80) {
                if let Some(s) = item.as_str().or_else(|| str_opt(item, "text")) {
                    copy.push_str(&format!("- {}\n", md(s)))
                }
            }
        }
        Value::Object(o) => {
            for (k, v) in o.iter().take(80) {
                if let Some(s) = v.as_str() {
                    copy.push_str(&format!("- **{}:** {}\n", md(k), md(s)))
                }
            }
        }
        _ => copy.push_str(tr(
            "Nessun testo dichiarato in un formato leggibile.\n",
            "No text declared in a readable format.\n",
        )),
    }
    copy
}
fn checked_assets(input: &Value) -> Result<Value> {
    let Some(rows) = input.get("assets").filter(|v| !v.is_null()) else {
        return Ok(json!([]));
    };
    let rows = rows
        .as_array()
        .filter(|a| a.len() <= 256)
        .ok_or("MEMORY_INVALID_ASSETS")?;
    let mut ids = BTreeSet::new();
    let mut ret = vec![];
    for r in rows {
        let id = id(r, "id")?;
        if !ids.insert(id) {
            return Err("MEMORY_DUPLICATE_ASSET".into());
        }
        let source = str_opt(r, "origin");
        let rights = str_opt(r, "rights")
            .filter(|s| matches!(*s, "owned" | "permitted" | "metadata" | "restricted"))
            .unwrap_or("unknown");
        let checked = if r.get("sha256").is_some_and(|v| !v.is_null()) {
            Some(hash_at(r, "sha256")?)
        } else {
            None
        };
        let license = str_opt(r, "license");
        let credit = str_opt(r, "credit");
        let receipt = r.get("rights_receipt").and_then(digest_ref);
        ret.push(json!({"id":id,"rights_declared":rights,"origin":source,"sha256":checked,"license_declared":license,"credit":credit,"rights_receipt":receipt,
     "crop":str_opt(r,"crop"),"alternative":str_opt(r,"alternative"),"copied_or_redistributed":false,
     "status":if checked.is_some()&&receipt.is_some()&&matches!(rights,"owned"|"permitted"){"recorded_receipt_review_before_redistribution"}else{"rights_or_asset_not_verified_for_redistribution"}}));
    }
    Ok(json!(ret))
}
fn evaluation(v: Option<&Value>, candidate: &str, snapshot: &str) -> Result<Value> {
    let Some(v) = v.filter(|v| !v.is_null()) else {
        return Ok(json!({"status":"not_supplied","quality_certified":false}));
    };
    if v.get("snapshot").is_some_and(|s| s != snapshot)
        || v.get("winner")
            .is_some_and(|w| !w.is_null() && w != candidate)
    {
        return Err("MEMORY_COMPARISON_WRONG_CANDIDATE".into());
    }
    let proof = v["proof"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|p| {
            p.as_str()
                .filter(|id| good_id(id))
                .ok_or("MEMORY_INVALID_AB_PROOF")
        })
        .collect::<std::result::Result<BTreeSet<_>, _>>()?;
    if proof.len() > 256 {
        return Err("MEMORY_PROOF_LIMIT".into());
    }
    let rejected = v["rejected"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|s| good_id(s))
        .take(15)
        .collect::<Vec<_>>();
    Ok(
        json!({"status":if proof.is_empty(){"no_comparison_evidence_ids"}else{"comparison_evidence_linked_by_coordinator"},
 "snapshot":snapshot,"winner":v["winner"].as_str(),"reason":str_opt(v,"reason"),"ambiguous":v["ambiguous"].as_bool(),"proof":proof,"rejected":rejected,"document_digest":sha(v),"quality_certified":false}),
    )
}
fn add_sequence(out: &mut String, label: &str, v: &Value, k: &str) {
    if let Some(a) = v[k].as_array().filter(|a| !a.is_empty()) {
        out.push_str(&format!("\n### {label}\n\n"));
        for e in a.iter().take(64) {
            if let Some(s) = e
                .as_str()
                .or_else(|| str_opt(e, "fact"))
                .or_else(|| str_opt(e, "description"))
            {
                out.push_str(&format!("- {}\n", md(s)))
            }
        }
    }
}
fn evidence_label(proof: &Value) -> String {
    if let Some(p) = proof["proof"].as_array().filter(|p| !p.is_empty()) {
        p.iter()
            .filter_map(Value::as_str)
            .map(md)
            .collect::<Vec<_>>()
            .join(", ")
    } else {
        tr("non disponibile", "not available").into()
    }
}

/// Replacing a prior machine-generated group is safe only while it is recognizable as such.
fn clean_managed_group(v: &Value) -> bool {
    let Some(o) = v.as_object() else { return false };
    let keys = |o: &Value, known: &[&str]| {
        o.as_object()
            .is_some_and(|o| o.keys().all(|k| known.contains(&k.as_str())))
    };
    let e = &v["$extensions"];
    if !keys(e, &[EXT])
        || !keys(&e[EXT], &["version", "snapshot", "scope"])
        || e[EXT]["version"] != VERSION
    {
        return false;
    }
    for (property, g) in o {
        if property == "$extensions" {
            continue;
        }
        let Some(rows) = g.as_object() else {
            return false;
        };
        if ![
            "color",
            "background-color",
            "font-family",
            "font-size",
            "line-height",
            "font-weight",
            "padding-top",
            "padding-right",
            "padding-bottom",
            "padding-left",
        ]
        .contains(&property.as_str())
        {
            return false;
        }
        for (k, t) in rows {
            let e = &t["$extensions"];
            if !k.starts_with("sample-")
                || !keys(t, &["$type", "$value", "$extensions"])
                || !keys(e, &[EXT])
                || !keys(
                    &e[EXT],
                    &[
                        "property",
                        "samples",
                        "surfaces",
                        "evidence",
                        "evidence_sampling",
                    ],
                )
            {
                return false;
            }
            if !e[EXT]["evidence"]
                .as_array()
                .is_some_and(|a| a.iter().all(|s| keys(s, &["surface", "node", "offscreen"])))
            {
                return false;
            }
            let value = &t["$value"];
            match t["$type"].as_str() {
                Some("dimension") if keys(value, &["value", "unit"]) => {}
                Some("color") if keys(value, &["colorSpace", "components", "alpha"]) => {}
                Some("fontFamily" | "fontWeight") if !value.is_object() => {}
                _ => return false,
            }
        }
    }
    true
}
/// Build a private design handoff from the coordinator's already verified selected snapshot.
/// Output is never an independent screenshot, authorization or application decision.
pub fn build_design_memory(input: &Value) -> Result<DesignMemory> {
    let run = id(input, "run_id")?;
    let candidate = id(input, "candidate_id")?;
    let snapshot = hash_at(input, "snapshot")?;
    let (by, receipt) = selected(input, snapshot)?;
    let reason = text(input, "selection_reason")?;
    let direction = input
        .get("direction")
        .filter(|v| v.is_object())
        .ok_or("MEMORY_DIRECTION_REQUIRED")?;
    let contract = input
        .get("contract")
        .filter(|v| v.is_object())
        .ok_or("MEMORY_PRODUCT_CONTRACT_REQUIRED")?;
    let assets = checked_assets(input)?;
    let compared = evaluation(input.get("evaluation"), candidate, snapshot)?;
    let (surfaces, group, mut gaps) = capture_rows(input, snapshot)?;
    let mut tokens = match input.get("existing_tokens").filter(|v| !v.is_null()) {
        None => json!({}),
        Some(v) if v.is_object() => v.clone(),
        _ => return Err("MEMORY_INVALID_EXISTING_TOKENS".into()),
    };
    let original = tokens.get(OBS);
    if original.is_some_and(|g| !clean_managed_group(g)) {
        return Err("MEMORY_OBSERVATION_GROUP_RESERVED_BY_PROJECT".into());
    }
    tokens[OBS] = group;
    if memory_tokens::validate(&tokens, true)? {
        gaps.push("LOCAL_UNKNOWN_TOKEN_TYPES_PRESERVED_NOT_VALIDATED".into())
    }
    if compared["status"] != "comparison_evidence_linked_by_coordinator" {
        gaps.push("NO_BOUND_A_B_EVIDENCE".into())
    }
    if assets.as_array().is_none_or(|a| a.is_empty()) {
        gaps.push("ASSET_RIGHTS_INVENTORY_NOT_SUPPLIED".into())
    }
    let range = surfaces.as_array().map_or(0, Vec::len);
    let provenance = json!({"schema":VERSION,"adapter":"google-design-md/alpha+design-harness/1",
   "dtcg":"2025.10","run_id":run,"candidate_id":candidate,"snapshot_sha256":snapshot,"selected_by":by,
   "selection_reason":reason,"approval_receipt_id":receipt,"approved_by_user":receipt.is_some(),
   "direction_digest":sha(direction),"contract_digest":sha(contract),"tokens_digest":sha(&tokens),
   "captures":surfaces,"evaluation":compared,"assets":assets,"gaps":gaps,
   "limits":["CSS computed only for visible DOM nodes sampled from supported browser graphs; hidden or truncated surfaces omitted",
    "Font-family is the computed stack, not a loaded-font or font-license report",
    "Properties normalized from supported CSS values only; not components, semantic color intent, CSS source, brand rules or complete system",
    "Embedded ids and screenshot digests are receipts from the coordinator, not re-opened assets",
    "No statement of aesthetic quality, contrast compliance, release approval or permission to redistribute"]});
    let title = str_opt(direction, "title")
        .or_else(|| str_opt(direction, "id"))
        .unwrap_or("Design Harness");
    let mut design = format!(
        "## {}\n\n**{}**\n\n- Snapshot: '{snapshot}'\n- {}: '{candidate}'\n- {}: {}.\n- {}: {}\n",
        tr("Direzione selezionata", "Chosen direction"),
        md(title),
        tr("Candidato", "Candidate"),
        tr("Selezione", "Selection"),
        if receipt.is_some() {
            tr(
                "operatore, ricevuta riferita alla snapshot",
                "operator, receipt bound to the snapshot",
            )
        } else {
            tr(
                "automatica, non approvata dall’utente",
                "automatic, not approved by the user",
            )
        },
        tr("Motivo", "Reason"),
        md(reason)
    );
    for (label, k) in [
        (tr("Tesi", "Thesis"), "thesis"),
        (tr("Gerarchia", "Hierarchy"), "hierarchy"),
        (tr("Navigazione", "Navigation"), "navigation"),
        (tr("Composizione", "Composition"), "space"),
        (tr("Interazioni", "Interactions"), "interaction"),
        ("Responsive", "mobile"),
        (tr("Compromesso", "Trade-off"), "tradeoff"),
        (tr("Rischio", "Risk"), "risk"),
    ] {
        named(&mut design, label, direction, k)
    }
    add_sequence(
        &mut design,
        tr(
            "Stati richiesti dal contratto",
            "States required by the contract",
        ),
        contract,
        "states",
    );
    design.push_str(&format!(
        "\n## {}\n\n{range} {}\n\n",
        tr("Osservazioni nel browser", "Seen in the browser"),
        tr(
            "superfici ricevute. Le voci harnessObserved in [design.tokens.json](design.tokens.json) registrano colori sRGB, famiglie/dimensioni/pesi dei caratteri, interlinee o spaziature solo quando misurabili. Non sono un nuovo tema da applicare.",
            "surfaces received. The harnessObserved entries in [design.tokens.json](design.tokens.json) record sRGB colours, font families, sizes and weights, line heights or spacing only when they can be measured. They are not a new theme to apply."
        )
    ));
    if let Some(a) = provenance["captures"].as_array() {
        for s in a {
            design.push_str(&format!(
                "- {} · {} · {} × {} · {} {}{}\n",
                md(s["route"].as_str().unwrap_or("")),
                md(s["state"].as_str().unwrap_or("")),
                s["viewport"][0],
                s["viewport"][1],
                s["visible_styled_nodes_considered"],
                tr("nodi visibili campionati", "visible nodes sampled"),
                if s["graph_truncated"] == true {
                    tr(
                        " (grafo troncato: nessun token derivato)",
                        " (graph truncated: no token derived)",
                    )
                } else {
                    ""
                }
            ));
        }
    }
    design.push_str(&format!(
        "\n## {}\n\n- {}: {}.\n{}\n",
        tr("Evidenze e limiti", "Evidence and limits"),
        tr("Prove A/B", "A/B evidence"),
        evidence_label(&compared),
        tr(
            "- Dettagli: [provenance.json](provenance.json) e [assets.json](assets.json).\n- Le catture non attestano un intero design system, una valutazione umana o il riuso degli asset.",
            "- Details: [provenance.json](provenance.json) and [assets.json](assets.json).\n- The captures do not prove a whole design system, a human judgement or the right to reuse the assets."
        )
    ));
    let design_md = managed(
        input
            .get("existing_design_md")
            .filter(|v| !v.is_null())
            .map(|v| v.as_str().ok_or("MEMORY_INVALID_EXISTING_DESIGN"))
            .transpose()?,
        &design,
        title,
    )?;
    let mut product_md = String::from(tr("# Contratto prodotto\n\n", "# Product contract\n\n"));
    for (label, k) in [
        (tr("Obiettivo", "Goal"), "goal"),
        (tr("Pubblico", "Audience"), "audience"),
        (tr("Lingua", "Language"), "locale"),
        (tr("Percorso", "Path"), "primary_flow"),
        (tr("Route congelata", "Frozen route"), "route"),
        (tr("Stato di ingresso", "Entry state"), "state"),
    ] {
        named(&mut product_md, label, contract, k);
    }
    for (label, k) in [
        (tr("Flusso", "Flow"), "primary_flow"),
        (
            tr("Requisiti dichiarati", "Stated requirements"),
            "requirements",
        ),
        (
            tr("Vincoli da conservare", "Constraints to keep"),
            "invariants",
        ),
        (
            tr("Assunzioni esplicite", "Explicit assumptions"),
            "assumptions",
        ),
        (tr("Da verificare", "To verify"), "unknowns"),
    ] {
        add_sequence(&mut product_md, label, contract, k);
    }
    product_md.push_str(&format!(
        "\n{}: '{}'.\n",
        tr("Impronta del contratto", "Contract digest"),
        sha(contract)
    ));
    let mut decisions_md = format!(
        "# {}\n\n- {}: '{candidate}'\n- Snapshot: '{snapshot}'\n- {}: {}.\n- {}: {}\n",
        tr("Decisioni", "Decisions"),
        tr("Candidato", "Candidate"),
        tr("Origine della scelta", "Who chose"),
        if receipt.is_some() {
            tr("ricevuta dell’operatore", "operator's receipt")
        } else {
            tr(
                "automatica, non approvata dall’utente",
                "automatic, not approved by the user",
            )
        },
        tr("Motivazione", "Reason"),
        md(reason)
    );
    if let Some(s) = str_opt(&compared, "reason") {
        decisions_md.push_str(&format!(
            "- {}: {}\n",
            tr("Esito confronto registrato", "Recorded comparison result"),
            md(s)
        ))
    }
    if compared["ambiguous"] == true {
        decisions_md.push_str(tr(
            "- Il confronto è rimasto ambiguo.\n",
            "- The comparison stayed ambiguous.\n",
        ))
    }
    if let Some(rejected) = compared["rejected"].as_array().filter(|r| !r.is_empty()) {
        decisions_md.push_str(&format!(
            "- {}: {}\n",
            tr("Esclusi dal confronto", "Left out of the comparison"),
            rejected
                .iter()
                .filter_map(Value::as_str)
                .map(md)
                .collect::<Vec<_>>()
                .join(", ")
        ))
    }
    decisions_md.push_str(&format!(
        "- {}: {}.\n- {}\n",
        tr("Prove A/B", "A/B evidence"),
        evidence_label(&compared),
        tr(
            "Il pacchetto non applica, approva o pubblica modifiche.",
            "The package does not apply, approve or publish changes."
        )
    ));
    Ok(DesignMemory {
        design_md,
        tokens,
        provenance,
        product_md,
        content_md: content(contract),
        decisions_md,
    })
}
