use design_harness_design::*;
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::OnceLock;

fn root() -> PathBuf {
    std::env::var_os("DH_TEST_DIST")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
}
fn cat() -> &'static Catalog {
    static C: OnceLock<Catalog> = OnceLock::new();
    C.get_or_init(|| Catalog::load(&root()).unwrap())
}
#[test]
fn imports_all_hash_bound_evidence() {
    let c = cat();
    assert_eq!(
        (
            c.counts.records,
            c.counts.external,
            c.counts.variants,
            c.counts.pairs,
            c.counts.screenshots,
            c.counts.graphs,
            c.counts.families
        ),
        (90, 54, 36, 18, 72, 72, 6)
    );
    for r in &c.rows {
        assert_eq!(r["id"], r["structure"]["reference_id"])
    }
}
#[test]
fn positive_and_negative_never_mix() {
    let r = cat().research(
        "Trova il prossimo appuntamento nel calendario fotografico",
        5,
    );
    assert!(!r.positive.is_empty());
    assert!(!r.counterexamples.is_empty());
    assert!(
        r.positive
            .iter()
            .all(|x| !x.id.ends_with("-bad") && x.role != "negative")
    );
    assert!(r.counterexamples.iter().all(|x| x.role == "negative"));
    assert!(r.positive.iter().any(|x| x.id == "local-photo-agenda-good"));
    let r2 = cat().research(
        "Trova il prossimo appuntamento nel calendario fotografico",
        5,
    );
    assert_eq!(
        serde_json::to_value(r).unwrap(),
        serde_json::to_value(r2).unwrap()
    );
}
#[test]
fn tie_coverage_and_no_signal() {
    for k in 0..=8 {
        let r = cat().research(
            "Trova il prossimo appuntamento nel calendario fotografico",
            k,
        );
        assert!(r.positive.len() + r.counterexamples.len() <= k.min(6));
    }
    assert!(cat().research("la the and", 6).positive.is_empty());
    assert!(cat().research("qiqixiuzzz", 6).positive.is_empty());
    let r = cat().research("checkout cart", 6);
    assert!(r.positive.len() + r.counterexamples.len() <= 6);
    assert!(!r.professional_evidence);
    for hit in r.positive {
        assert!(!hit.channels.contains_key("structure"));
        assert!(!hit.channels.contains_key("appearance"));
        if hit.rights == "metadata" {
            assert!(hit.screenshot.is_none() && hit.graph.is_none())
        }
    }
}
#[test]
fn role_and_language_filters() {
    let mut q = Query::new("tabella", 4);
    q.family = Some("operate");
    q.language = Some("en");
    let p = vec!["ext-carbon-table".to_owned()];
    let r = cat().research_with_ranks(q, Some(&p), Some(&[]));
    assert!(r.positive.iter().any(|h| h.id == "ext-carbon-table"));
    assert!(r.positive.iter().all(|h| h.family == "operate"));
    assert_eq!(r.text_channel, "fts5");
}
#[test]
fn metadata_cannot_claim_pixels() {
    let mut v = cat()
        .rows
        .iter()
        .find(|r| r["rights"] == "metadata")
        .unwrap()
        .clone();
    let f = v["structure"]["family"].as_str().unwrap().to_string();
    v["structure"]["visual_features"] = json!({"quality":1});
    assert_eq!(
        validate_record(&v, &f),
        Err("EXTERNAL_METADATA_ONLY".into())
    );
}
fn graph(across: bool, color: &str) -> Value {
    let (x, y) = if across { (10, 0) } else { (0, 10) };
    json!({"viewport":[390,844],"nodes":[{"id":"p","role":"main","box":[0,0,20,20],"color":color},{"id":"a","role":"item","box":[0,0,10,10]},{"id":"b","role":"item","box":[x,y,10,10]}],"edges":[{"from":"p","to":"a","type":"contains"},{"from":"p","to":"b","type":"contains"}]})
}
#[test]
fn color_does_not_change_structure_layout_does() {
    let a = graph_signature(&graph(true, "red")).unwrap();
    let b = graph_signature(&graph(true, "green")).unwrap();
    let c = graph_signature(&graph(false, "red")).unwrap();
    assert_eq!(structural_similarity(&a, &b), Some(1.));
    assert!(structural_similarity(&a, &c).unwrap() < 1.);
    assert_eq!(
        structural_similarity(&Default::default(), &Default::default()),
        None
    );
}
#[test]
fn cycles_dangling_invalid_bounds_rejected() {
    let mut a = graph(true, "red");
    a["edges"][1] = json!({"from":"a","to":"p","type":"contains"});
    assert!(validate_graph(&a).unwrap_err().contains("CYCLE"));
    a["edges"][1]["to"] = json!("ghost");
    assert!(validate_graph(&a).unwrap_err().contains("DANGLING"));
    a["nodes"][0]["box"] = json!([0, 2, -1, 3]);
    assert!(validate_graph(&a).is_err());
}
fn sample(id: &str, x: u8) -> Entrant {
    let snapshot = format!("snap-{id}");
    Entrant {
        id: id.into(),
        snapshot: snapshot.clone(),
        evidence: vec![Exhib {
            id: format!("private-{id}"),
            snapshot,
            kind: "screenshot".into(),
            sha256: format!("{x:064x}"),
            viewport: [390, 844],
            state: "ready".into(),
            route: "/".into(),
        }],
        checked_primary: 1,
        risks: 0,
        complexity: 1,
        blockers: 0,
    }
}
fn vote(p: &Pair, c: Choice) -> Vote {
    Vote {
        pair: p.public.pair.clone(),
        choice: c,
        criterion: "Task access visible".into(),
        risk: "Screen layout, not test of interaction".into(),
        proof: vec!["left-0".into(), "right-0".into()],
        confidence: "medium".into(),
    }
}
#[test]
fn anonymizes_fresh_reverse_and_reconciles() {
    let (a, b) = (sample("secret-a", 1), sample("secret-b", 2));
    let nonce = "random-run-secret-1234";
    let p = blind_pair(&a, &b, nonce, false).unwrap();
    let rev = blind_pair(&a, &b, nonce, true).unwrap();
    assert_eq!(p.left, rev.right);
    let serialized = serde_json::to_string(&p.public).unwrap();
    assert!(!serialized.contains("secret"));
    assert!(!serialized.contains("private"));
    let mut seen = BTreeSet::new();
    let res = select(&[a, b], nonce, |pair| {
        assert!(seen.insert(pair.public.pair.clone()));
        let choice = if pair.left == "secret-a" {
            Choice::Left
        } else {
            Choice::Right
        };
        Ok((format!("session-{}", seen.len()), vote(pair, choice)))
    })
    .unwrap();
    assert_eq!(res.winner.as_deref(), Some("secret-a"));
    assert!(!res.ambiguous);
    assert_eq!(seen.len(), 2);
}
#[test]
fn color_only_variants_duplicate_screens_and_stale_evidence_block() {
    let (a, mut b) = (sample("a", 1), sample("b", 1));
    let nonce = "0123456789abcdef";
    assert_eq!(
        blind_pair(&a, &b, nonce, false).unwrap_err(),
        "DUPLICATE_RENDER"
    );
    b.evidence[0].snapshot = "stale".into();
    assert_eq!(
        blind_pair(&a, &b, nonce, false).unwrap_err(),
        "EVIDENCE_UNBOUND"
    );
}
#[test]
fn no_vote_without_paired_proof_or_fresh_session() {
    let (a, b) = (sample("a", 1), sample("b", 2));
    let nonce = "0123456789abcdef";
    let p = blind_pair(&a, &b, nonce, false).unwrap();
    let mut v = vote(&p, Choice::Left);
    v.proof = vec!["left-0".into()];
    assert!(p.validate_vote(v).is_err());
    assert!(
        select(&[a, b], nonce, |pair| Ok((
            "same".into(),
            vote(pair, Choice::Left)
        )))
        .unwrap_err()
        .contains("REVIEW_CONTEXT_REUSED")
    );
}
#[test]
fn position_bias_tiebreaks_on_confirmed_task() {
    let (mut a, b) = (sample("a", 1), sample("b", 2));
    a.checked_primary = 2;
    let mut seq = 0;
    let r = select(&[a, b], "0123456789abcdef", |p| {
        seq += 1;
        Ok((format!("s-{seq}"), vote(p, Choice::Left)))
    })
    .unwrap();
    assert!(r.ambiguous);
    assert_eq!(r.winner.as_deref(), Some("a"));
}
#[test]
fn neither_rejects_both() {
    let (a, b) = (sample("a", 1), sample("b", 2));
    let mut seq = 0;
    let r = select(&[a, b], "0123456789abcdef", |p| {
        seq += 1;
        Ok((format!("s-{seq}"), vote(p, Choice::Neither)))
    })
    .unwrap();
    assert!(r.winner.is_none());
    assert_eq!(r.rejected.len(), 2);
}
#[test]
fn round_robin_and_knockout_have_proof() {
    for n in [3usize, 4] {
        let es = (0..n)
            .map(|i| sample(&format!("v{i}"), i as u8))
            .collect::<Vec<_>>();
        let mut seq = 0;
        let r = select(&es, "0123456789abcdef", |p| {
            seq += 1;
            Ok((
                format!("s-{seq}"),
                vote(
                    p,
                    if p.left < p.right {
                        Choice::Left
                    } else {
                        Choice::Right
                    },
                ),
            ))
        })
        .unwrap();
        assert_eq!(r.winner.as_deref(), Some("v0"));
        assert_eq!(seq, 4);
        assert_eq!(r.proof.len(), n);
    }
}
#[test]
fn references_must_be_authorized_pixels() {
    assert_eq!(
        reference_coverage(Some("s1"), None, true, true, true).status,
        "OPEN"
    );
    assert_eq!(
        reference_coverage(Some("s1"), Some("s2"), true, false, true).coverage,
        "fixture_only"
    );
    assert_eq!(
        reference_coverage(Some("s1"), Some("s2"), false, true, true).status,
        "OPEN"
    );
    assert_eq!(
        reference_coverage(Some("s1"), Some("s2"), true, true, true).coverage,
        "professional"
    );
}
#[test]
fn measured_gate_blocks_identical_and_recolors() {
    let cap = |g: Value, n: u8| json!({"route":"/","state":"ready","graph":g,"screenshot_sha256":format!("{n:064x}")});
    let a = [cap(graph(true, "red"), 1)];
    let b = [cap(graph(true, "blue"), 2)];
    let c = [cap(graph(false, "blue"), 3)];
    assert!(compare_renders(&a, &a).unwrap().equivalent_pixels);
    assert!(compare_renders(&a, &b).unwrap().equivalent_structure);
    assert!(!compare_renders(&a, &c).unwrap().equivalent_structure);
}
#[test]
fn validates_provider_direction_dimensions() {
    let a = json!({"title":"Schedule","thesis":"Next job first","hierarchy":"time first","navigation":"by date","space":"list","interaction":"open detail","html":"<article>1</article>"});
    let mut b = a.clone();
    b["html"] = json!("<article class=blue>1</article>");
    assert!(validate_proposal_dimensions(&[a.clone(), b.clone()]).is_err());
    b["space"] = json!("two panes");
    b["navigation"] = json!("by person");
    assert!(validate_proposal_dimensions(&[a, b]).is_ok())
}
fn concept() -> Concept {
    serde_json::from_value(json!({"id":"first","title":"<script>","thesis":"Prioritize next job","primary_task":"Open the job","mobile":"Read in order","layout":"sequence","navigation":"anchors","presentation":"list","interaction":"details","risk":"Options extend below fold","omissions":[],"references":[],"sections":[{"id":"list","title":"Oggi","entries":[{"id":"event","title":"Cliente <x>","body":"</details><script>alert()</script>","meta":"12:30"}]}]})).unwrap()
}
#[test]
fn editable_handoff_escapes_all_untrusted_text_and_has_working_native_controls() {
    let a = concept();
    let r = render_candidate(&a).unwrap();
    assert!(!r.html.contains("<script"));
    assert!(
        r.html
            .contains("<details><summary>Cliente &lt;x&gt;</summary>")
    );
    assert!(r.html.contains("href=\"#s-list\""));
    assert!(r.html.contains("id=\"s-list\""));
    assert_eq!(r.tokens["space"]["base"]["$value"]["value"], 16);
}
#[test]
fn same_content_fair_comparison_and_palette_only_rejection() {
    let a = concept();
    let mut b = concept();
    b.id = "second".into();
    b.tokens.accent = "#ff0000".into();
    assert!(Concept::validate_set(&[a.clone(), b.clone()]).is_err());
    b.layout = Layout::Split;
    b.presentation = Presentation::Table;
    assert!(Concept::validate_set(&[a.clone(), b.clone()]).is_ok());
    b.sections[0].entries[0].title = "Invented claim".into();
    assert!(Concept::validate_set(&[a, b]).is_err());
}

#[test]
fn mobile_reflow_preference_must_cite_the_decisive_aligned_different_images() {
    // All candidate screenshots differ on desktop; neither differs on mobile.
    let mut a = sample("a", 1);
    let mut b = sample("b", 1);
    for (e, x) in [(&mut a, 2u8), (&mut b, 3u8)] {
        let mut desktop = e.evidence[0].clone();
        desktop.id.push_str("-wide");
        desktop.viewport = [1440, 900];
        desktop.sha256 = format!("{x:064x}");
        e.evidence.push(desktop);
        let mut trace = e.evidence[0].clone();
        trace.id.push_str("-trace");
        trace.kind = "interaction_trace".into();
        e.evidence.push(trace);
    }
    let p = blind_pair(&a, &b, "0123456789abcdef", false).unwrap();
    // Stable ordering is by kind/state/route/viewport; do not assume alias numbers in tests.
    let pick = |xs: &[ExhibitAlias], w, kind: &str| {
        xs.iter()
            .find(|e| e.viewport[0] == w && e.kind == kind)
            .unwrap()
            .alias
            .clone()
    };
    let mobile = vec![
        pick(&p.public.left, 390, "screenshot"),
        pick(&p.public.right, 390, "screenshot"),
    ];
    let wide = vec![
        pick(&p.public.left, 1440, "screenshot"),
        pick(&p.public.right, 1440, "screenshot"),
    ];
    let traces = vec![
        pick(&p.public.left, 390, "interaction_trace"),
        pick(&p.public.right, 390, "interaction_trace"),
    ];
    let mut v = vote(&p, Choice::Left);
    v.criterion = "Mobile reflow makes the next item visible".into();
    v.proof = mobile.clone();
    assert_eq!(
        p.validate_vote(v.clone()).unwrap_err(),
        "VISUAL_PREFERENCE_IDENTICAL_IMAGES"
    );
    v.proof.extend(wide.clone());
    assert_eq!(
        p.validate_vote(v.clone()).unwrap_err(),
        "VISUAL_PREFERENCE_IDENTICAL_IMAGES"
    );
    v.proof = vec![wide[0].clone(), mobile[1].clone()];
    assert_eq!(
        p.validate_vote(v.clone()).unwrap_err(),
        "VISUAL_PREFERENCE_MISALIGNED_IMAGES"
    );
    v.proof = traces;
    assert_eq!(
        p.validate_vote(v.clone()).unwrap_err(),
        "VISUAL_PREFERENCE_NO_IMAGE_PAIR"
    );
    v.proof = wide;
    v.criterion = "Wide desktop contains distinct navigation landmarks".into();
    assert!(p.validate_vote(v).is_ok());
}

#[test]
fn invisible_nodes_and_nonsemantic_wrappers_do_not_count_as_diversity() {
    let a = json!({"viewport":[390,844],"nodes":[{"id":"root","role":"main","box":[0,0,390,844],"visible":true},
   {"id":"button","role":"button","box":[12,12,100,24],"visible":true}],"edges":[{"from":"root","to":"button","type":"contains"}]});
    let b = json!({"viewport":[390,844],"nodes":[a["nodes"][0],{"id":"wrap","role":"presentation","box":[0,0,100,100],"visible":true},
   a["nodes"][1],{"id":"fake","role":"navigation","box":[0,0,0,0],"visible":false}],
   "edges":[{"from":"root","to":"wrap","type":"contains"},{"from":"wrap","to":"button","type":"contains"},{"from":"root","to":"fake","type":"contains"}]});
    let cap = |graph: Value, n: &str| json!({"state":"ready","route":"/","screenshot_sha256":n.repeat(64),"graph":graph});
    let x = compare_renders(&[cap(a, "1")], &[cap(b, "2")]).unwrap();
    assert!(x.equivalent_structure);
    assert!(!x.equivalent_pixels);
    assert_eq!(x.structural_differences, 0);
}
#[test]
fn reorder_two_distinct_similar_role_controls_but_dont_mistake_changed_copy_for_order() {
    let desk = |first: &str, second: &str| {
        json!({"viewport":[1440,900],
    "nodes":[{"id":"root","role":"main","box":[0,0,1440,900]},
              {"id":"c1","role":"button","semanticKey":first.repeat(20),"box":[5,5,50,20]},
              {"id":"c2","role":"button","semanticKey":second.repeat(20),"box":[5,29,50,20]}],
    "edges":[{"from":"root","to":"c1","type":"contains"},{"from":"root","to":"c2","type":"contains"}]})
    };
    let cap = |graph: Value, n: &str| json!({"state":"ready","route":"/","screenshot_sha256":n.repeat(64),"graph":graph});
    let a = [cap(desk("a", "b"), "1")];
    let b = [cap(desk("b", "a"), "2")];
    let c = [cap(desk("d", "c"), "3")];
    let distinct = compare_renders(&a, &b).unwrap();
    assert!(!distinct.equivalent_structure);
    assert_eq!(distinct.structural_differences, 0);
    assert_eq!(distinct.common_control_reading_order_differences, 1);
    assert!(compare_renders(&a, &c).unwrap().equivalent_structure);
}
