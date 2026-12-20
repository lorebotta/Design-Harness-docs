use design_harness_providers::*;
use serde_json::json;
#[test]
fn simulation_is_explicit_and_result_must_match_schema() {
    let mut r = ProviderRequest::new(
        Provider::Mock,
        "test",
        json!({"type":"object","required":["title"],"properties":{"title":{"type":"string","maxLength":5}},"additionalProperties":false}),
    );
    let c = CancelToken::default();
    assert_eq!(generate(&r, &c).unwrap_err().code, "MOCK_FIXTURE_MISSING");
    r.mock_output = Some(json!({"title":"Ciao","other":1}));
    assert_eq!(generate(&r, &c).unwrap_err().code, "OUTPUT_SCHEMA_INVALID");
    r.mock_output = Some(json!({"title":"Ciao"}));
    let out = generate(&r, &c).unwrap();
    assert!(out.simulated);
    assert_eq!(out.output["title"], "Ciao");
    assert!(!usage(&out).cost_known);
}
#[test]
fn remote_needs_consent_and_cannot_guarantee_hard_spend() {
    for p in [Provider::Codex, Provider::Claude] {
        let mut r = ProviderRequest::new(p, "x", json!({}));
        assert_eq!(
            generate(&r, &Default::default()).unwrap_err().code,
            "REMOTE_NOT_AUTHORIZED"
        );
        r.allow_remote = true;
        r.hard_cost_limit = Some(0);
        assert_eq!(
            generate(&r, &Default::default()).unwrap_err().code,
            "HARD_BUDGET_UNAVAILABLE"
        );
    }
}
#[test]
fn local_images_bounded_and_scoped() {
    let mut r = ProviderRequest::new(Provider::Mock, "x", json!({}));
    let c = CancelToken::default();
    assert_eq!(inspect_images(&r, &c).unwrap_err().code, "IMAGE_MISSING");
    let d = tempfile::tempdir().unwrap();
    r.image_root = Some(d.path().to_owned());
    r.images = vec!["../secret.png".into()];
    assert_eq!(inspect_images(&r, &c).unwrap_err().code, "IMAGE_SCOPE");
    r.images = vec!["sample.png".into()];
    std::fs::write(d.path().join("sample.png"), b"private report").unwrap();
    assert_eq!(inspect_images(&r, &c).unwrap_err().code, "IMAGE_TYPE");
}
#[test]
fn no_remote_schema_resolution_or_silent_assertions() {
    let r = ProviderRequest::new(
        Provider::Mock,
        "x",
        json!({"$ref":"https://example.invalid/schema"}),
    );
    assert_eq!(
        generate(&r, &Default::default()).unwrap_err().code,
        "UNSUPPORTED_SCHEMA"
    );
}
#[test]
fn cancellation_before_start_no_network_or_process() {
    let c = CancelToken::default();
    c.cancel();
    let r = ProviderRequest::new(Provider::Codex, "x", json!({}));
    assert_eq!(generate(&r, &c).unwrap_err().code, "CANCELLED");
}
