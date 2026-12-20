use crate::{Result, arr, string};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, VecDeque};

pub type Signature = BTreeMap<String, usize>;
/// Semantic edges, old/new role order, and coarse relative placement; colors and names never identify structure.
/// Validate even if no structural retrieval channel was requested. Bound work and reject cycles linearly.
pub fn graph_signature(g: &Value) -> Result<Signature> {
    let nodes = arr(g, "nodes", 16384)?;
    let edges = arr(g, "edges", 131072)?;
    if nodes.is_empty() {
        return Err("GRAPH_EMPTY".into());
    }
    let mut map = BTreeMap::new();
    let mut indegree = vec![0usize; nodes.len()];
    let mut tree = vec![Vec::new(); nodes.len()];
    let mut sig = Signature::new();
    for (i, n) in nodes.iter().enumerate() {
        let id = string(n, "id")?;
        let role = string(n, "role")?;
        if map.insert(id, (i, role)).is_some() {
            return Err("GRAPH_DUPLICATE_ID".into());
        }
        let b = arr(n, "box", 4)?;
        if b.len() != 4
            || b.iter().any(|v| !v.as_f64().is_some_and(f64::is_finite))
            || b[2].as_f64().unwrap() < 0.
            || b[3].as_f64().unwrap() < 0.
        {
            return Err("GRAPH_BOUNDS".into());
        }
        *sig.entry(format!("node:{role}")).or_default() += 1;
    }
    let mut seen = BTreeSet::new();
    for e in edges {
        let a = string(e, "from")?;
        let b = string(e, "to")?;
        let kind = string(e, "type")?;
        let &(i, ar) = map.get(a).ok_or("GRAPH_DANGLING_EDGE")?;
        let &(j, br) = map.get(b).ok_or("GRAPH_DANGLING_EDGE")?;
        if !seen.insert((a, b, kind)) {
            return Err("GRAPH_DUPLICATE_EDGE".into());
        }
        if kind == "contains" {
            tree[i].push(j);
            indegree[j] += 1;
        }
        *sig.entry(format!("edge:{ar}:{kind}:{br}")).or_default() += 1;
    }
    let mut queue = indegree
        .iter()
        .enumerate()
        .filter(|(_, v)| **v == 0)
        .map(|(i, _)| i)
        .collect::<VecDeque<_>>();
    let mut visited = 0;
    while let Some(i) = queue.pop_front() {
        visited += 1;
        for &j in &tree[i] {
            indegree[j] -= 1;
            if indegree[j] == 0 {
                queue.push_back(j)
            }
        }
    }
    if visited != nodes.len() {
        return Err("GRAPH_CONTAINMENT_CYCLE".into());
    }
    // Neighbour placement between consecutive DOM siblings distinguishes e.g. row grids from lists.
    for children in tree {
        for w in children.windows(2) {
            let a = &nodes[w[0]];
            let b = &nodes[w[1]];
            let ab = &a["box"];
            let bb = &b["box"];
            let dx = bb[0].as_f64().unwrap() - ab[0].as_f64().unwrap();
            let dy = bb[1].as_f64().unwrap() - ab[1].as_f64().unwrap();
            let relation = if dy.abs() <= 2. && dx.abs() > 2. {
                "across"
            } else if dx.abs() <= 2. && dy.abs() > 2. {
                "down"
            } else {
                "offset"
            };
            *sig.entry(format!(
                "next:{}:{relation}:{}",
                a["role"].as_str().unwrap(),
                b["role"].as_str().unwrap()
            ))
            .or_default() += 1;
        }
    }
    Ok(sig)
}
pub fn validate_graph(g: &Value) -> Result<()> {
    graph_signature(g).map(|_| ())
}
pub fn structural_similarity(a: &Signature, b: &Signature) -> Option<f64> {
    let mut numerator = 0usize;
    let mut denominator = 0usize;
    for k in a.keys().chain(b.keys()).collect::<BTreeSet<_>>() {
        let x = a.get(k).copied().unwrap_or_default();
        let y = b.get(k).copied().unwrap_or_default();
        let w = if k.starts_with("node:") { 1 } else { 2 };
        numerator += x.min(y) * w;
        denominator += x.max(y) * w;
    }
    (denominator > 0).then(|| numerator as f64 / denominator as f64)
}
