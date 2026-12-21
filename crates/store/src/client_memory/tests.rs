use super::*;
use std::sync::{Arc, Barrier};

fn fixture() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("vaults");
    let project = dir.path().join("progetto");
    std::fs::create_dir(&project).unwrap();
    (dir, data, project)
}

#[test]
fn explicit_profiles_are_isolated_correctable_and_tombstoned() {
    let (_dir, data, project) = fixture();
    let mut store = Store::open(&data, &project).unwrap();
    assert!(store.memory_profiles().unwrap().is_empty());
    let a = store
        .create_memory_profile(&["Carta opaca".into()])
        .unwrap();
    let b = store
        .create_memory_profile(&["Campioni numerati".into()])
        .unwrap();
    assert_ne!(a.id, b.id);
    assert_eq!(a.revision, 1);
    let list = serde_json::to_string(&store.memory_profiles().unwrap()).unwrap();
    assert!(!list.contains("opaca") && !list.contains("numerati"));
    assert_eq!(
        store.memory_profile(&a.id).unwrap().preferences,
        ["Carta opaca"]
    );

    let corrected = store
        .replace_memory_preferences(&a.id, a.revision, &["Carta naturale".into()])
        .unwrap();
    assert_eq!(corrected.revision, 2);
    assert_eq!(
        serde_json::to_value(corrected).unwrap(),
        json!({"id":a.id,"revision":2,"action":"replaced","preference_count":1})
    );
    assert!(matches!(
        store.delete_memory_profile(&a.id, 1),
        Err(Error::Guard("STALE_MEMORY_REVISION"))
    ));
    assert_eq!(
        store.memory_profile(&b.id).unwrap().preferences,
        ["Campioni numerati"]
    );
    drop(store);
    let mut store = Store::open(&data, &project).unwrap();
    assert_eq!(
        store.memory_profile(&a.id).unwrap().preferences,
        ["Carta naturale"]
    );
    let deleted = store.delete_memory_profile(&a.id, 2).unwrap();
    assert_eq!(
        serde_json::to_value(deleted).unwrap(),
        json!({"id":a.id,"revision":3,"action":"deleted","preference_count":0})
    );
    drop(store);
    let mut store = Store::open(&data, &project).unwrap();
    assert_eq!(store.memory_profiles().unwrap()[0].id, b.id);
    assert!(matches!(
        store.memory_profile(&a.id),
        Err(Error::Guard("MEMORY_PROFILE_UNAVAILABLE"))
    ));
    for n in [2, 3] {
        assert!(matches!(
            store.replace_memory_preferences(&a.id, n, &["Non riattivare".into()]),
            Err(Error::Guard("MEMORY_PROFILE_UNAVAILABLE"))
        ));
    }
    let row: (u32, Option<String>) = store
        .conn
        .query_row(
            "SELECT revision,preferences FROM client_memory WHERE id=?1",
            [&a.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(row, (3, None));
    // The primary key also prevents a reused generated ID from reinstating it.
    assert_eq!(
        store.conn.execute(
            "INSERT INTO client_memory(id,revision,preferences) VALUES(?1,1,'[]') ON CONFLICT(id) DO NOTHING",
            [&a.id]
        ).unwrap(), 0
    );
    let empty = store.create_memory_profile(&[]).unwrap();
    assert_ne!(empty.id, a.id);
    assert!(
        store
            .memory_profile(&empty.id)
            .unwrap()
            .preferences
            .is_empty()
    );
}

#[test]
fn even_an_identical_profile_id_can_only_resolve_within_its_own_vault() {
    let (dir, data, project) = fixture();
    let other = dir.path().join("altro-progetto");
    std::fs::create_dir(&other).unwrap();
    let mut a = Store::open(&data, &project).unwrap();
    let mut b = Store::open(&data, &other).unwrap();
    let entry = a.create_memory_profile(&["Carta".into()]).unwrap();
    assert_ne!(a.project_id(), b.project_id());
    assert!(matches!(
        b.memory_profile(&entry.id),
        Err(Error::Guard("MEMORY_PROFILE_UNAVAILABLE"))
    ));
    // Deliberate cross-vault collision in the fixture, not a public create option.
    b.conn
        .execute(
            "INSERT INTO client_memory(id,revision,preferences) VALUES(?1,1,?2)",
            params![entry.id, "[\"Metallo\"]"],
        )
        .unwrap();
    assert_eq!(a.memory_profile(&entry.id).unwrap().preferences, ["Carta"]);
    assert_eq!(
        b.memory_profile(&entry.id).unwrap().preferences,
        ["Metallo"]
    );
    b.delete_memory_profile(&entry.id, 1).unwrap();
    assert_eq!(a.memory_profile(&entry.id).unwrap().preferences, ["Carta"]);
}

#[test]
fn competing_writers_using_one_revision_cannot_both_succeed() {
    let (_dir, data, project) = fixture();
    let mut s = Store::open(&data, &project).unwrap();
    let entry = s.create_memory_profile(&[]).unwrap();
    let gate = Arc::new(Barrier::new(2));
    drop(s);
    let handles: Vec<_> = ["Tondo", "Corsivo"]
        .into_iter()
        .map(|preference| {
            let (gate, data, project, id) = (
                gate.clone(),
                data.clone(),
                project.clone(),
                entry.id.clone(),
            );
            std::thread::spawn(move || {
                gate.wait();
                for _ in 0..400 {
                    match Store::open(&data, &project) {
                        Ok(mut vault) => {
                            return vault.replace_memory_preferences(&id, 1, &[preference.into()]);
                        }
                        Err(Error::Guard("PROJECT_BUSY")) => {
                            std::thread::sleep(Duration::from_millis(5))
                        }
                        Err(e) => panic!("unexpected vault error {e}"),
                    }
                }
                panic!("writer lock never cleared")
            })
        })
        .collect();
    let outcomes: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(outcomes.iter().filter(|x| x.is_ok()).count(), 1);
    assert_eq!(
        outcomes
            .iter()
            .filter(|x| matches!(x, Err(Error::Guard("STALE_MEMORY_REVISION"))))
            .count(),
        1
    );
    let final_store = Store::open(&data, &project).unwrap();
    let profile = final_store.memory_profile(&entry.id).unwrap();
    assert_eq!(profile.revision, 2);
    assert_eq!(profile.preferences.len(), 1);
    assert!(["Tondo", "Corsivo"].contains(&profile.preferences[0].as_str()));
}

#[test]
fn v7_migration_does_not_infer_preferences_from_chats_or_run_history() {
    let (_dir, data, project) = fixture();
    let mut store = Store::open(&data, &project).unwrap();
    let sid = store.add_session("Vecchio cliente").unwrap();
    store
        .append_message(&sid, "user", "Preferisco una carta diversa")
        .unwrap();
    let run = store
        .create_run(
            &sid,
            Mode::Research,
            Profile::Studio,
            &core::digest(b"legacy"),
            &json!({"past_only":"Legno"}),
        )
        .unwrap();
    // The only schema delta from v7 is the dedicated memory table.
    store
        .conn
        .execute_batch("DROP TABLE client_memory; PRAGMA user_version=7;")
        .unwrap();
    let vault = store.vault.clone();
    drop(store);
    let s = Store::open(&data, &project).unwrap();
    assert!(s.memory_profiles().unwrap().is_empty());
    assert_eq!(
        s.messages(&sid).unwrap()[0].text,
        "Preferisco una carta diversa"
    );
    assert_eq!(s.run(&run).unwrap().config["past_only"], "Legno");
    assert!(std::fs::read_dir(vault).unwrap().any(|e| {
        e.unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with("pre-v7-")
    }));
}

#[test]
fn invalid_preferences_are_not_silently_normalized_or_saved() {
    let (_dir, data, project) = fixture();
    let mut s = Store::open(&data, &project).unwrap();
    for invalid in [
        vec!["x"; 13]
            .iter()
            .map(|s| (*s).into())
            .collect::<Vec<_>>(),
        vec![" ".into()],
        vec!["uno\ndue".into()],
        vec!["E".repeat(513)],
        vec!["uguale".into(), "uguale".into()],
    ] {
        assert!(matches!(
            s.create_memory_profile(&invalid),
            Err(Error::Guard("INVALID_MEMORY_PREFERENCES"))
        ));
    }
    assert!(s.memory_profiles().unwrap().is_empty());
}
