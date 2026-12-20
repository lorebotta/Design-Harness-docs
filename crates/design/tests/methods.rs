use design_harness_design::methods::{catalog, resolve};

#[test]
fn invalid_or_repeated_requests_cannot_silently_change_the_context() {
    assert_eq!(
        resolve(&["uiux-task".into(), "apple-design".into()]).unwrap_err(),
        "UNKNOWN_METHOD"
    );
    assert_eq!(
        resolve(&[
            "taste-composition".into(),
            "impeccable-comparison".into(),
            "taste-composition".into()
        ])
        .unwrap_err(),
        "DUPLICATE_METHOD"
    );
}

#[test]
fn selected_intents_are_optional_ordered_and_traceable() {
    assert!(resolve(&[]).unwrap().is_empty());
    let active = resolve(&[
        "apple-emilkowalski-motion".into(),
        "apple-dickwu-platform".into(),
    ])
    .unwrap();
    assert_eq!(active.len(), 2);
    assert!(
        active[0]
            .source
            .contains("emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/")
    );
    assert!(
        active[1]
            .source
            .contains("dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/")
    );

    for method in catalog() {
        assert_eq!(resolve(&[method.id.into()]).unwrap(), [*method]);
        assert!(
            [
                method.intent,
                method.criterion,
                method.exceptions,
                method.check
            ]
            .iter()
            .all(|field| !field.trim().is_empty())
        );
    }
}
