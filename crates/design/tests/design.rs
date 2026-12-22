use design_harness_design::*;
use serde_json::{Value, json};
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
fn graph(across: bool, color: &str) -> Value {
    let (x, y) = if across { (10, 0) } else { (0, 10) };
    json!({"viewport":[390,844],"nodes":[{"id":"p","role":"main","box":[0,0,20,20],"color":color},{"id":"a","role":"item","box":[0,0,10,10]},{"id":"b","role":"item","box":[x,y,10,10]}],"edges":[{"from":"p","to":"a","type":"contains"},{"from":"p","to":"b","type":"contains"}]})
}
