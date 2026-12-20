use crate::{Result, digest, good_id, graph_signature, string, structural_similarity};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

/// Early rejection on declared dimensions. This is not sufficient to certify actual distinctness.
pub fn validate_proposal_dimensions(proposals: &[Value]) -> Result<()> {
    if !(2..=8).contains(&proposals.len()) {
        return Err("NEED_2_TO_8_CONCEPTS".into());
    }
    let norm = |s: &str| {
        s.split_whitespace()
            .map(str::to_lowercase)
            .collect::<Vec<_>>()
            .join(" ")
    };
    let mut earlier = vec![];
    let mut html_hashes = BTreeSet::new();
    for p in proposals {
        for k in ["title", "thesis"] {
            if string(p, k)?.len() > 1200 {
                return Err("CONCEPT_TEXT_LIMIT".into());
            }
        }
        let mut d = Vec::new();
        for k in ["hierarchy", "navigation", "space", "interaction"] {
            let n = norm(string(p, k)?);
            if n.len() < 3 || n.len() > 1200 {
                return Err(format!("MISSING_DIMENSION: {k}"));
            }
            d.push(n);
        }
        let html = p["html"]
            .as_str()
            .filter(|s| !s.trim().is_empty() && s.len() <= 1024 * 1024)
            .ok_or("INVALID_PROTOTYPE_HTML")?;
        if !html_hashes.insert(digest(html.trim().as_bytes())) {
            return Err("DUPLICATE_PROTOTYPE".into());
        }
        for prev in &earlier {
            if d.iter().zip(prev).filter(|(a, b)| a != b).count() < 2 {
                return Err("INSUFFICIENT_STRUCTURAL_DIVERSITY".into());
            }
        }
        earlier.push(d);
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize)]
pub struct MeasuredDiversity {
    pub equivalent_structure: bool,
    pub equivalent_pixels: bool,
    pub checked_surfaces: usize,
    pub structural_differences: usize,
    pub common_control_reading_order_differences: usize,
    pub message: String,
}
// Compare the visible rendered hierarchy, not hidden DOM or accessibility-neutral wrappers.
// The original worker graph is independently validated before projecting any edges.
fn visible_projection(g: &Value) -> Result<Value> {
    graph_signature(g)?;
    let ns = g["nodes"].as_array().ok_or("GRAPH_EMPTY")?;
    let es = g["edges"].as_array().ok_or("GRAPH_EMPTY")?;
    let show = |v: &Value| {
        v["visible"] != false
            && !matches!(
                v["role"].as_str(),
                Some("none" | "presentation" | "generic" | "div" | "span")
            )
    };
    let nodes = ns.iter().filter(|v| show(v)).collect::<Vec<_>>();
    if nodes.is_empty() {
        return Err("MISSING_VISIBLE_GRAPH".into());
    }
    let included = nodes
        .iter()
        .filter_map(|v| v["id"].as_str())
        .collect::<BTreeSet<_>>();
    let mut parent = BTreeMap::new();
    for e in es {
        if e["type"] == "contains" {
            parent
                .entry(e["to"].as_str().unwrap())
                .or_insert(e["from"].as_str().unwrap());
        }
    }
    let mut edges = Vec::new();
    let mut prior = None;
    for n in &nodes {
        let id = n["id"].as_str().unwrap();
        let mut next = parent.get(id).copied();
        let mut hops = 0;
        while let Some(p) = next {
            if included.contains(p) {
                edges.push(json!({"from":p,"to":id,"type":"contains"}));
                break;
            }
            hops += 1;
            if hops > 96 {
                return Err("GRAPH_WRAPPER_DEPTH_LIMIT".into());
            }
            next = parent.get(p).copied();
        }
        if let Some(from) = prior {
            edges.push(json!({"from":from,"to":id,"type":"dom-order"}));
        }
        prior = Some(id);
    }
    for e in es {
        if e["type"] != "contains"
            && e["type"] != "dom-order"
            && included.contains(e["from"].as_str().unwrap())
            && included.contains(e["to"].as_str().unwrap())
        {
            edges.push(e.clone());
        }
    }
    Ok(json!({"nodes":nodes,"edges":edges}))
}
// Stable keys only for controls that exist with unique labels on both sides. A mere
// copy change contributes no order signal. Data comes from the certified worker DOM
// inspector; candidate-declared landmarks would be meaningless here.
fn common_control_order(a: &Value, b: &Value) -> bool {
    fn ordered(v: &Value) -> Vec<(&str, &str)> {
        let nodes = v["nodes"].as_array().unwrap();
        let mut saw = BTreeSet::new();
        let mut duplicates = BTreeSet::new();
        let mut order = Vec::new();
        for n in nodes {
            let Some(role) = n["role"].as_str().filter(|s| {
                matches!(
                    *s,
                    "link"
                        | "button"
                        | "textbox"
                        | "combobox"
                        | "input"
                        | "checkbox"
                        | "radio"
                        | "switch"
                        | "tab"
                        | "menuitem"
                        | "summary"
                )
            }) else {
                continue;
            };
            let Some(key) = n["semanticKey"]
                .as_str()
                .filter(|s| s.len() == 20 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            else {
                continue;
            };
            let key = (role, key);
            if n["ambiguous"] == true || !saw.insert(key) {
                duplicates.insert(key);
            }
            order.push(key);
        }
        order.retain(|k| !duplicates.contains(k));
        order
    }
    let (x, y) = (ordered(a), ordered(b));
    let xs = x.iter().copied().collect::<BTreeSet<_>>();
    let ys = y.iter().copied().collect::<BTreeSet<_>>();
    if xs.intersection(&ys).take(2).count() < 2 {
        return false;
    }
    x.into_iter()
        .filter(|k| ys.contains(k))
        .ne(y.into_iter().filter(|k| xs.contains(k)))
}
/// Check aligned empirical captures after rendering. Unlabeled graph or missing pixels means
/// unknown, not "different". Graphs intentionally exclude colors, fonts and provider identity.
pub fn compare_renders(left: &[Value], right: &[Value]) -> Result<MeasuredDiversity> {
    type Surfaces<'a> = BTreeMap<(String, String, u64, u64), (&'a Value, &'a str)>;
    fn indexed(v: &[Value]) -> Result<Surfaces<'_>> {
        if v.is_empty() || v.len() > 64 {
            return Err("MISSING_RENDER".into());
        }
        let mut m = BTreeMap::new();
        for c in v {
            let sha = string(c, "screenshot_sha256")?;
            if sha.len() != 64 || !sha.bytes().all(|n| n.is_ascii_hexdigit()) {
                return Err("INVALID_SCREENSHOT_DIGEST".into());
            }
            let g = c.get("graph").ok_or("MISSING_GRAPH")?;
            let v = g
                .get("viewport")
                .or_else(|| g["metrics"].get("viewport"))
                .ok_or("INVALID_GRAPH_VIEWPORT")?;
            if g["truncated"] == true {
                return Err("TRUNCATED_GRAPH_NOT_COMPARABLE".into());
            }
            let w = v[0].as_u64().ok_or("INVALID_GRAPH_VIEWPORT")?;
            let h = v[1].as_u64().ok_or("INVALID_GRAPH_VIEWPORT")?;
            if w == 0
                || h == 0
                || m.insert(
                    (
                        string(c, "route")?.to_owned(),
                        string(c, "state")?.to_owned(),
                        w,
                        h,
                    ),
                    (g, sha),
                )
                .is_some()
            {
                return Err("DUPLICATE_OR_INVALID_CAPTURE".into());
            }
        }
        Ok(m)
    }
    let (l, r) = (indexed(left)?, indexed(right)?);
    if l.keys().ne(r.keys()) {
        return Err("INCOMPARABLE_VIEWPORT_OR_STATE".into());
    }
    let mut structure = true;
    let mut pixels = true;
    let mut structural_differences = 0;
    let mut common_control_reading_order_differences = 0;
    for (key, (a, sha)) in &l {
        let (b, other) = r[key];
        pixels &= *sha == other;
        let (a, b) = (visible_projection(a)?, visible_projection(b)?);
        let (sa, sb) = (graph_signature(&a)?, graph_signature(&b)?);
        let orders_differ = common_control_order(&a, &b);
        let structural_change = structural_similarity(&sa, &sb) != Some(1.);
        structure &= !structural_change && !orders_differ;
        structural_differences += usize::from(structural_change);
        common_control_reading_order_differences += usize::from(orders_differ);
    }
    Ok(MeasuredDiversity {
        equivalent_structure: structure,
        equivalent_pixels: pixels,
        checked_surfaces: l.len(),
        structural_differences,
        common_control_reading_order_differences,
        message: if pixels {
            "DUPLICATE_RENDER"
        } else if structure {
            "NO_MEASURED_STRUCTURAL_DIFFERENCE"
        } else {
            "DISTINCT_STRUCTURAL_SIGNATURE_NOT_A_TASTE_SCORE"
        }
        .into(),
    })
}
#[derive(Clone, Debug, Serialize)]
pub struct AnchorComparison {
    pub coverage: String,
    pub finalist_capture: Option<String>,
    pub reference_capture: Option<String>,
    pub status: String,
    pub reason: String,
}
/// Both image IDs must resolve to verified pixels. A metadata card, DOM graph or URL is not visual evidence.
pub fn reference_coverage(
    finalist: Option<&str>,
    reference: Option<&str>,
    authorized: bool,
    professional: bool,
    required: bool,
) -> AnchorComparison {
    let valid = finalist
        .zip(reference)
        .filter(|(a, b)| authorized && good_id(a) && good_id(b) && a != b);
    let coverage = match (valid, professional) {
        (Some(_), true) => "professional",
        (Some(_), false) => "fixture_only",
        _ => "unavailable",
    };
    AnchorComparison {
        coverage: coverage.into(),
        finalist_capture: valid.map(|(a, _)| a.into()),
        reference_capture: valid.map(|(_, b)| b.into()),
        status: if required && coverage != "professional" {
            "OPEN"
        } else {
            "INFO"
        }
        .into(),
        reason: match coverage {
            "professional" => "AUTHORIZED_IMAGES_REQUIRE_QUALITATIVE_REVIEW",
            "fixture_only" => "TEACHING_FIXTURE_NOT_PROFESSIONAL_PARITY",
            _ => "NO_AUTHORIZED_PAIRED_CAPTURES",
        }
        .into(),
    }
}
