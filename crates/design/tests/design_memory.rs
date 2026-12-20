use design_harness_design::{build_design_memory, validate_design_tokens};
use serde_json::{Value, json};
fn scenario() -> Value {
    let style = json!({"color":"rgb(32, 64, 128)","font":"\"My Font\", system-ui","size":"22px","line":"31.25px","weight":"600","background":"rgba(240, 240, 240, 0.5)","padding":"4px 8px 12px"});
    let dom = json!({"source":"dom","id":"n0","role":"heading","box":[0,0,320,44],"visible":true,"offscreen":false,"style":style});
    let hidden = json!({"source":"dom","id":"n1","role":"region","box":[0,0,0,0],"visible":false,"style":{"color":"rgb(0, 0, 255)"}, "name":"HIDDEN_DATA_MUST_NOT_LEAVE_GRAPH"});
    let fixture = json!({"source":"model","id":"n2","role":"region","box":[0,0,40,4],"visible":true,"style":{"color":"rgb(255, 0, 0)"}});
    let graph = json!({"nodes":[dom,hidden,fixture],"edges":[],"truncated":false,"metrics":{"viewport":[390,844],"horizontalOverflow":0,"document":[390,844]}});
    let mut wide = graph.clone();
    wide["metrics"]["viewport"] = json!([1440, 900]);
    wide["nodes"][0]["style"]["size"] = json!("44px");
    json!({"run_id":"run-2","candidate_id":"candidate-a","snapshot":"1".repeat(64),"selected_by":"system",
 "selection_reason":"Compito primario verificato","direction":{"title":"Palette <img src=bad>","thesis":"Offrire una gerarchia per tempo","space":"Due colonne a schermo grande","interaction":"Filtri nativi","mobile":"Elenco a una colonna"},"contract":{"goal":"Trovare il prossimo impegno","copy":["Controlla appuntamento"],"invariants":["Conservare il fuso orario"]},
 "captures":[{"route":"/index.html","state":"empty","graph":wide,"screenshot_sha256":"a".repeat(64),"snapshot":"1".repeat(64)},
 {"route":"/index.html","state":"empty","graph":graph,"graph_artifact":{"id":"g-mobile","sha256":"c".repeat(64)}, "screenshot_sha256":"b".repeat(64),"snapshot":"1".repeat(64)}],
 "evaluation":{"winner":"candidate-a","reason":"independent_reverse_agreement","proof":["e-left","e-right"],"ambiguous":false,"rejected":["candidate-other"]},
 "assets":[{"id":"logo","rights":"owned","sha256":"a".repeat(64),"origin":"asset:logo","license":"License recorded","credit":"Owner"},{"id":"inspiration","origin":"https://example.test/a","rights":"metadata"}]})
}
#[test]
fn observed_tokens_facts_and_decisions_are_separate_and_deterministic() {
    let i = scenario();
    let a = build_design_memory(&i).unwrap();
    let obs = &a.tokens["harnessObserved"];
    assert_eq!(a.provenance["schema"], "design-harness-memory/1");
    assert_eq!(a.provenance["approved_by_user"], false);
    assert_eq!(
        a.provenance["evaluation"]["proof"],
        json!(["e-left", "e-right"])
    );
    assert_eq!(a.provenance["evaluation"]["quality_certified"], false);
    assert_eq!(obs["font-family"]["sample-01"]["$type"], "fontFamily");
    assert_eq!(
        obs["font-family"]["sample-01"]["$value"],
        json!(["My Font", "system-ui"])
    );
    assert_eq!(
        obs["font-weight"]["sample-01"]["$value"].as_f64(),
        Some(600.0)
    );
    assert_eq!(obs["font-size"].as_object().unwrap().len(), 2);
    assert_eq!(
        obs["padding-bottom"]["sample-01"]["$value"]["value"].as_f64(),
        Some(12.0)
    );
    assert_eq!(
        obs["padding-left"]["sample-01"]["$value"]["value"].as_f64(),
        Some(8.0)
    );
    assert_eq!(obs["background-color"]["sample-01"]["$value"]["alpha"], 0.5);
    assert_eq!(
        obs["color"]["sample-01"]["$extensions"]["org.design-harness.observation"]["samples"],
        2
    );
    assert_eq!(obs["color"].as_object().unwrap().len(), 1);
    assert!(
        !a.provenance
            .to_string()
            .contains("HIDDEN_DATA_MUST_NOT_LEAVE_GRAPH")
    );
    assert_eq!(a.provenance["captures"][0]["viewport"], json!([390, 844]));
    assert_eq!(
        a.provenance["captures"][0]["graph_artifact"]["id"],
        "g-mobile"
    );
    assert_eq!(
        a.provenance["assets"][0]["status"],
        "rights_or_asset_not_verified_for_redistribution"
    );
    assert_eq!(a.provenance["assets"][1]["copied_or_redistributed"], false);
    assert!(a.design_md.contains("non approvata dall’utente"));
    assert!(!a.design_md.contains("<img"));
    assert!(a.design_md.contains("&lt;img"));
    assert!(a.product_md.contains("Conservare il fuso orario"));
    assert!(a.content_md.contains("Controlla appuntamento"));
    let mut reordered = i.clone();
    reordered["captures"].as_array_mut().unwrap().reverse();
    assert_eq!(a.files(), build_design_memory(&reordered).unwrap().files());
    assert_eq!(a.files().len(), 7);
    validate_design_tokens(&a.tokens).unwrap();
}
#[test]
fn new_revision_cannot_reuse_old_evidence_or_claim_user_approval() {
    let mut i = scenario();
    i["captures"][0]["snapshot"] = json!("2".repeat(64));
    assert_eq!(build_design_memory(&i).unwrap_err(), "MEMORY_STALE_CAPTURE");
    let mut i = scenario();
    i["evaluation"]["winner"] = json!("stale-candidate");
    assert_eq!(
        build_design_memory(&i).unwrap_err(),
        "MEMORY_COMPARISON_WRONG_CANDIDATE"
    );
    let mut i = scenario();
    i["selected_by"] = json!("user");
    assert_eq!(
        build_design_memory(&i).unwrap_err(),
        "MEMORY_APPROVAL_NOT_BOUND"
    );
    i["approval"] = json!({"snapshot":"1".repeat(64),"receipt_id":"record-1"});
    assert_eq!(
        build_design_memory(&i).unwrap().provenance["approved_by_user"],
        true
    );
    i["selected_by"] = json!("system");
    assert_eq!(
        build_design_memory(&i).unwrap_err(),
        "MEMORY_UNEXPECTED_APPROVAL"
    );
}
#[test]
fn does_not_overwrite_unknown_fields_or_local_notes() {
    let mut i = scenario();
    let old = "---\nversion: alpha\nname: Existing\ncustom-field: keep exactly\n---\n\n# Existing Design\n\nLocal prose.\n";
    i["existing_design_md"] = json!(old);
    let local = json!({"color":{"$type":"color","accent":{"$value":{"colorSpace":"srgb","components":[0,0,0.5]},"$extensions":{"project.owner":{"unknown":"Keep me"}}}},"custom":{"value":{"$type":"local-style","$value":"owner metadata"}}});
    i["existing_tokens"] = local.clone();
    let first = build_design_memory(&i).unwrap();
    assert!(first.design_md.starts_with(old));
    assert_eq!(first.tokens["color"], local["color"]);
    assert_eq!(first.tokens["custom"], local["custom"]);
    assert!(
        first.provenance["gaps"]
            .as_array()
            .unwrap()
            .contains(&json!("LOCAL_UNKNOWN_TOKEN_TYPES_PRESERVED_NOT_VALIDATED"))
    );
    i["existing_design_md"] = json!(format!("{}\nLocal footer.\n", first.design_md));
    i["existing_tokens"] = first.tokens;
    i["selection_reason"] = json!("Scelta aggiornata");
    let second = build_design_memory(&i).unwrap();
    assert!(second.design_md.starts_with(old));
    assert!(second.design_md.ends_with("Local footer.\n"));
    assert_eq!(
        second
            .design_md
            .matches("BEGIN DESIGN HARNESS MEMORY 1")
            .count(),
        1
    );
    assert!(!second.design_md.contains("Compito primario verificato"));
    i["existing_tokens"] = json!({"harnessObserved":{"local":{"$type":"number","$value":2}}});
    assert_eq!(
        build_design_memory(&i).unwrap_err(),
        "MEMORY_OBSERVATION_GROUP_RESERVED_BY_PROJECT"
    );
}
#[test]
fn truncated_graph_unknown_units_and_missing_proof_are_open_not_fabricated() {
    let mut i = scenario();
    i["captures"].as_array_mut().unwrap().pop();
    i["captures"][0]["graph"]["truncated"] = json!(true);
    i["evaluation"] = Value::Null;
    let m = build_design_memory(&i).unwrap();
    assert_eq!(m.tokens["harnessObserved"].as_object().unwrap().len(), 1);
    assert_eq!(
        m.provenance["captures"][0]["visible_styled_nodes_considered"],
        0
    );
    assert_eq!(m.provenance["evaluation"]["status"], "not_supplied");
    assert!(
        m.provenance["gaps"]
            .as_array()
            .unwrap()
            .contains(&json!("NO_SUPPORTED_STYLES_OBSERVED"))
    );
}
#[test]
fn dtcg_inheritance_aliases_root_and_json_pointer_components() {
    let m = json!({
     "space":{"$type":"dimension","base":{"$value":{"value":8,"unit":"px"}},"large":{"$value":"{space.base}"},"base-wrap":{"$root":{"$value":{"value":1,"unit":"rem"}}},"from-root":{"$value":"{space.base-wrap.$root}"}},
     "numeric":{"$type":"number","value":{"$ref":"#/space/base/$value/value"}},
     "color":{"$type":"color","a/b":{"$value":{"colorSpace":"srgb","components":[0.5,0.5,0.5],"alpha":1}},
      "alias":{"$value":{"colorSpace":"srgb","components":[0,{"$ref":"#/color/a~1b/$value/components/1"},0.5]}}},
     "inferred":{"$value":"{space.large}"}
    });
    validate_design_tokens(&m).unwrap();
}
#[test]
fn dtcg_dangling_cycles_bad_type_and_remote_references_rejected() {
    let cases = [
        (
            json!({"a":{"$type":"number","$value":"{missing}"}}),
            "TOKEN_REFERENCE_NOT_FOUND",
        ),
        (
            json!({"a":{"$type":"number","$value":"{b}"},"b":{"$type":"number","$ref":"#/a/$value"}}),
            "TOKEN_CYCLE",
        ),
        (
            json!({"a":{"$type":"dimension","$value":"{color}"},"color":{"$type":"color","$value":{"colorSpace":"srgb","components":[0,0,1]}}}),
            "TOKEN_ALIAS_TYPE_MISMATCH",
        ),
        (
            json!({"a":{"$type":"dimension","$value":{"unit":"vw","value":2}}}),
            "TOKEN_VALUE_TYPE_MISMATCH",
        ),
        (
            json!({"a":{"$type":"number","$ref":"https://example.test/refs.json#/a"}}),
            "INVALID_LOCAL_JSON_POINTER",
        ),
        (
            json!({"a":{"$extends":"{root}","$type":"number"}}),
            "TOKEN_GROUP_EXTENDS_NOT_SUPPORTED",
        ),
    ];
    for (t, e) in cases {
        assert!(
            validate_design_tokens(&t).unwrap_err().starts_with(e),
            "{e}"
        );
    }
}

#[test]
fn same_token_property_pointer_reuse_without_cycles() {
    let v = json!({"color":{"$type":"color","$value":{"colorSpace":"srgb","components":[0.5,{"$ref":"#/color/$value/components/0"},0.5]}}});
    validate_design_tokens(&v).unwrap();
    let v = json!({"color":{"$type":"color","$value":{"colorSpace":"srgb","components":[{"$ref":"#/color/$value/components/1"},{"$ref":"#/color/$value/components/0"},0.5]}}});
    assert!(
        validate_design_tokens(&v)
            .unwrap_err()
            .starts_with("TOKEN_PROPERTY_CYCLE")
    );
}

#[test]
fn export_refuses_to_replace_managed_group_edited_with_local_values() {
    let mut i = scenario();
    let base = build_design_memory(&i).unwrap();
    i["existing_tokens"] = base.tokens;
    i["existing_tokens"]["harnessObserved"]["color"]["sample-01"]["$extensions"]["com.example.local"] =
        json!({"use":"protect"});
    assert_eq!(
        build_design_memory(&i).unwrap_err(),
        "MEMORY_OBSERVATION_GROUP_RESERVED_BY_PROJECT"
    );
}
