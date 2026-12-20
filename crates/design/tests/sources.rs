use design_harness_design::sources::{Query, Role, Source, select};
use serde_json::json;

fn source(id: &str) -> Source {
    serde_json::from_value(json!({
        "id": id, "client": "museo", "role": "inspiration",
        "image_id": format!("{id}.png"), "sha256": "a".repeat(64),
        "origin": "Private archive",
        "permissions": {"local":true, "external":false, "vision":true, "index":true},
        "task": "Scegliere formato", "relation": "Bordo intero",
        "behavior": "Zoom", "content": "Stampa",
        "criterion": "Preserva tutto il bordo anche in elenco",
        "limits": "Non adottare i colori"
    }))
    .unwrap()
}

#[test]
fn only_authorized_material_can_reach_the_creative_context() {
    let query: Query = serde_json::from_value(json!({"relation":"bordo intero"})).unwrap();
    let mut sources = ["other", "secret", "private", "unseen", "unindexed", "print"].map(source);
    sources[0].client = "other".into();
    sources[1].role = Role::Holdout;
    sources[1].sha256 = "b".repeat(64);
    sources[2].permissions.local = false;
    sources[3].permissions.vision = false;
    sources[4].permissions.index = false;
    // Inaccessible metadata must not even influence validation during selection.
    for denied in &mut sources[..5] {
        denied.criterion.clear();
    }

    let local = select(&sources, &query, "museo", false, 6).unwrap();
    assert_eq!(local.len(), 1);
    assert_eq!(local[0].id, "print");
    assert!(
        select(&sources, &query, "museo", true, 6)
            .unwrap()
            .is_empty()
    );
    sources[5].permissions.external = true;
    assert_eq!(select(&sources, &query, "museo", true, 6).unwrap(), local);
}

#[test]
fn import_requires_a_bound_image_and_explicit_scope_of_transfer() {
    let print = source("print");
    print.validate().unwrap();
    let raw = serde_json::to_value(&print).unwrap();
    for (field, invalid) in [
        ("client", ""),
        ("image_id", ".."),
        ("id", "../foreign"),
        ("sha256", "0a"),
        ("sha256", &"G".repeat(64)),
        ("origin", " "),
        ("criterion", ""),
        ("limits", "\n"),
        ("content", &"x".repeat(4097)),
    ] {
        let mut item = raw.clone();
        item[field] = json!(invalid);
        assert!(
            serde_json::from_value::<Source>(item)
                .unwrap()
                .validate()
                .is_err(),
            "{field}"
        );
    }
    let mut unapproved = raw.clone();
    unapproved.as_object_mut().unwrap().remove("role");
    assert!(serde_json::from_value::<Source>(unapproved).is_err());
    let mut unspecified = raw;
    unspecified["permissions"]
        .as_object_mut()
        .unwrap()
        .remove("vision");
    assert!(serde_json::from_value::<Source>(unspecified).is_err());
    assert!(Query::default().validate().is_err());
}

#[test]
fn same_brief_different_questions_can_lead_outside_the_industry() {
    let mut menu = source("menu");
    menu.content = "Sushi".into();
    menu.task = "Esplorare categorie".into();
    menu.behavior = "Filtri ingredienti".into();
    menu.relation = "Raggruppa piatti".into();
    let mut ticket = source("ticket");
    ticket.task = "Modificare ordine".into();
    ticket.content = "Biglietto ferroviario".into();
    ticket.relation = "Quantità accanto al subtotale".into();
    ticket.behavior = "Aggiorna importo".into();
    ticket.criterion = "Alla modifica della quantità, aggiorna il subtotale di riga".into();
    ticket.sha256 = "b".repeat(64);
    let library = [menu, ticket];
    let search = |q| {
        let query = serde_json::from_value(q).unwrap();
        select(&library, &query, "museo", false, 1).unwrap()
    };
    let edit = search(
        json!({"task":"Modificare ordine","relation":"quantità subtotale",
        "behavior":"Aggiorna importo","content":"Sushi"}),
    );
    assert_eq!(edit[0].id, "ticket");
    assert_eq!(edit[0].matched, ["task", "relation", "behavior"]);
    assert_eq!(search(json!({"behavior":"filtrare"}))[0].id, "menu");
    assert_eq!(search(json!({"content":"sushi"}))[0].matched, ["content"]);
    assert!(search(json!({"content":"lampada"})).is_empty());
}

#[test]
fn holdout_bytes_cannot_be_reintroduced_under_an_alias() {
    let query = Query {
        behavior: "zoom".into(),
        ..Query::default()
    };
    let mut secret = source("control");
    secret.role = Role::Holdout;
    let alias = source("copy");
    let mut same_file = source("other");
    same_file.image_id = secret.image_id.clone();
    same_file.sha256 = "b".repeat(64);
    let mut open = source("open");
    open.sha256 = "c".repeat(64);
    let mut unrelated = open.clone();
    unrelated.role = Role::Holdout;
    unrelated.client = "unrelated".into();
    let results = select(
        &[alias, same_file, open, secret, unrelated],
        &query,
        "museo",
        false,
        8,
    )
    .unwrap();
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].id, "open");
}

#[test]
fn same_image_carries_only_the_declared_role_and_transfer_notes() {
    let query = Query {
        relation: "bordo".into(),
        ..Query::default()
    };
    for (role, label, criterion) in [
        (Role::Inspiration, "inspiration", "Studia il taglio"),
        (
            Role::ApprovedMockup,
            "approved_mockup",
            "Rispetta il margine approvato",
        ),
        (Role::Asset, "asset", "Usa la fotografia intera"),
    ] {
        let mut print = source("print");
        print.role = role;
        print.criterion = criterion.into();
        let selection = select(&[print], &query, "museo", false, 1).unwrap();
        assert_eq!(
            serde_json::to_value(selection).unwrap(),
            json!([{
                "id": "print", "image_id": "print.png", "sha256": "a".repeat(64),
                "role": label, "criterion": criterion, "limits": "Non adottare i colori",
                "matched": ["relation"]
            }])
        );
    }
}
