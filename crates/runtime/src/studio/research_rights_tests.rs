//! A withdrawn consent stays withdrawn, in one project only.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};

const PAGE: &str = "https://studio.example.org/catalogue";
const ORIGINAL: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAHXRFWHREZXNjcmlwdGlvbgBQUklWQVRFLUFOQ0lMTEFSWUq9BbcAAAAPSURBVHicY/gQoKFxyQ0ACjkCqWEcCNIAAAAASUVORK5CYII=";

fn approval(id: &str) -> Approval {
    serde_json::from_value(
        json!({"id":id,"kind":"photo","identification":id,"license":"PRIVATE-RIGHTS",
        "modify":true,"codex_vision":true}),
    )
    .unwrap()
}

// The working PNG deliberately omits the original comment.
#[test]
fn withdrawal_is_narrow_durable_and_project_bound() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("vaults");
    let root = dir.path().join("one");
    let other = dir.path().join("two");
    std::fs::create_dir(&root).unwrap();
    std::fs::create_dir(&other).unwrap();
    let png = STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4EKChcckNAAo5AqlhHAjSAAAAAElFTkSuQmCC").unwrap();
    let original = STANDARD.decode(ORIGINAL).unwrap();
    let sha = digest(&png);
    for project in [&root, &other] {
        let mut store = Store::open(&data, project).unwrap();
        let mut source = approval("photo")
            .source(
                store.project_id(),
                PAGE,
                &digest(b"page"),
                &format!("{PAGE}/photo.png"),
                &digest(&original),
            )
            .unwrap();
        source.original = Some(design_harness_design::sources::Original {
            format: "png".into(),
            sha256: digest(&original),
        });
        source.sha256 = sha.clone();
        store
            .add_visual_source_with_original(&json!(source), &png, Some(&original))
            .unwrap();
    }
    let allowed =
        |store: &Store| store.visual_sources().unwrap()[0]["material"]["codex_vision"] == true;
    let mut store = Store::open(&data, &root).unwrap();
    // The derive RPC keeps this exclusive Store from reading the parent through publishing
    // the derived PNG. A competing revocation cannot open a second writer in that interval.
    assert_eq!(
        Store::open(&data, &root)
            .err()
            .expect("concurrent writer")
            .to_string(),
        "PROJECT_BUSY"
    );

    assert!(allowed(&store));
    assert_eq!(
        store
            .revoke_web_vision("photo", &digest(b"wrong"))
            .unwrap_err()
            .to_string(),
        "MATERIAL_CHANGED"
    );
    assert_eq!(store.revoke_web_vision("photo", &sha).unwrap(), 1);
    drop(store);
    let mut reopened = Store::open(&data, &root).unwrap();
    assert_eq!(reopened.revoke_web_vision("photo", &sha).unwrap(), 0);
    assert!(!allowed(&reopened));
    assert_eq!(reopened.read_blob(&sha).unwrap(), png);
    assert_eq!(reopened.read_blob(&digest(&original)).unwrap(), original);
    let row = reopened.visual_sources().unwrap().remove(0);
    assert_eq!(row["permissions"]["local"], true);
    assert_eq!(row["material"]["metadata_url"], format!("{PAGE}/photo.png"));
    assert_eq!(row["material"]["license"], "PRIVATE-RIGHTS");
    assert_eq!(row["material"]["website"], true);
    // An identically-named and byte-identical source belongs to a different project.
    assert!(allowed(&Store::open(&data, &other).unwrap()));
}
