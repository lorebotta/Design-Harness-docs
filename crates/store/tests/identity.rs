use design_harness_store::{Error, Store};
use std::fs;
use std::path::{Path, PathBuf};

#[test]
fn replacement_at_the_same_path_cannot_read_the_original_project() {
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path().join("vaults");
    let project = tmp.path().join("progetto");
    let moved = tmp.path().join("spostato");
    fs::create_dir(&project).unwrap();
    let mut store = Store::open(&data, &project).unwrap();
    let session = store.add_session("privato").unwrap();
    drop(store);
    assert_eq!(fs::read_dir(&project).unwrap().count(), 0);

    fs::rename(&project, &moved).unwrap();
    fs::create_dir(&project).unwrap();
    assert!(matches!(
        Store::open(&data, &project),
        Err(Error::Guard("PROJECT_IDENTITY_MISMATCH"))
    ));
    assert_eq!(fs::read_dir(&project).unwrap().count(), 0);

    fs::rename(&project, tmp.path().join("altro")).unwrap();
    fs::rename(&moved, &project).unwrap();
    fs::write(project.join("index.html"), "modifica").unwrap();
    let store = Store::open(&data, &project).unwrap();
    assert_eq!(store.sessions().unwrap()[0].id, session);
}

fn v5(data: &Path, project: &Path) -> PathBuf {
    let path = project.to_str().unwrap();
    let vault = data.join(design_harness_core::digest(path.as_bytes()));
    fs::create_dir_all(&vault).unwrap();
    let db = vault.join("project.sqlite");
    let conn = rusqlite::Connection::open(&db).unwrap();
    for sql in [
        include_str!("../src/migration1.sql"),
        include_str!("../src/migration2.sql"),
        include_str!("../src/migration3.sql"),
        include_str!("../src/migration4.sql"),
        include_str!("../src/migration5.sql"),
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute(
        "INSERT INTO project VALUES ('original',?1,unixepoch())",
        [path],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO sessions VALUES ('legacy','privato',unixepoch())",
        [],
    )
    .unwrap();
    conn.pragma_update(None, "user_version", 5).unwrap();
    db
}

#[test]
fn v5_keeps_sessions_and_binds_the_original_directory_during_upgrade() {
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path().join("vaults");
    let project = tmp.path().join("progetto");
    fs::create_dir(&project).unwrap();
    let project = project.canonicalize().unwrap();
    v5(&data, &project);
    let store = Store::open(&data, &project).unwrap();
    assert_eq!(store.project_id(), "original");
    assert_eq!(store.sessions().unwrap()[0].id, "legacy");
    drop(store);
    fs::rename(&project, tmp.path().join("spostato")).unwrap();
    fs::create_dir(&project).unwrap();
    assert!(matches!(
        Store::open(&data, &project),
        Err(Error::Guard("PROJECT_IDENTITY_MISMATCH"))
    ));
}

#[test]
fn v5_rejects_a_directory_known_to_be_newer_than_the_project_without_migrating() {
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path().join("vaults");
    let project = tmp.path().join("progetto");
    fs::create_dir(&project).unwrap();
    let project = project.canonicalize().unwrap();
    let db = v5(&data, &project);
    let conn = rusqlite::Connection::open(&db).unwrap();
    conn.execute("UPDATE project SET created = 1", []).unwrap();
    drop(conn);
    let result = Store::open(&data, &project);
    if project.metadata().unwrap().created().is_ok() {
        assert!(matches!(
            result,
            Err(Error::Guard("PROJECT_IDENTITY_MISMATCH"))
        ));
        let conn = rusqlite::Connection::open(&db).unwrap();
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, 5);
        assert!(
            conn.prepare("SELECT id FROM sessions WHERE id='legacy'")
                .unwrap()
                .exists([])
                .unwrap()
        );
    } else {
        // Filesystems without a birth time have no historical signal before v6.
        assert_eq!(result.unwrap().project_id(), "original");
    }
}
