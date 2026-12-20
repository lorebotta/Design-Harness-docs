use design_harness_design::{Catalog, compare_renders, validate_record};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::{
    fs,
    time::{SystemTime, UNIX_EPOCH},
};
fn dist() -> PathBuf {
    std::env::var_os("DH_TEST_DIST")
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
}
struct Fixture {
    path: PathBuf,
}
impl Fixture {
    fn new() -> Self {
        let p = std::env::temp_dir().join(format!(
            "dh-seed-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&p).unwrap();
        Self { path: p }
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}
fn copy(src: &Path, dst: &Path) {
    fs::create_dir(dst).unwrap();
    for child in fs::read_dir(src).unwrap() {
        let child = child.unwrap();
        let tp = child.file_type().unwrap();
        let target = dst.join(child.file_name());
        if tp.is_file() {
            fs::copy(child.path(), target).unwrap();
        } else if tp.is_dir() {
            copy(&child.path(), &target)
        } else {
            panic!("unexpected seed symlink")
        }
    }
}
fn first(f: &str) -> Value {
    serde_json::from_str(
        fs::read_to_string(dist().join(f))
            .unwrap()
            .lines()
            .next()
            .unwrap(),
    )
    .unwrap()
}
#[test]
fn malformed_origins_and_dates_cannot_be_source_cards() {
    let v = first("knowledge/references/landing.jsonl");
    for origin in [
        "https://",
        "https:///not-a-host",
        "https://.example.org",
        "https://not-https",
        "http://example.org",
    ] {
        let mut r = v.clone();
        r["origin"] = json!(origin);
        assert!(validate_record(&r, "landing").is_err(), "{origin}");
    }
    for day in [
        "2026-02-29",
        "2026-12-+1",
        "2026-00-01",
        "2026-13-01",
        "2026-01-00",
    ] {
        let mut r = v.clone();
        r["captured"] = json!(day);
        assert!(validate_record(&r, "landing").is_err(), "{day}");
    }
    let mut leap = v;
    leap["captured"] = json!("2024-02-29");
    assert!(validate_record(&leap, "landing").is_ok());
}
#[test]
fn stale_asset_and_escaping_manifest_are_rejected_by_real_import() {
    let f = Fixture::new();
    copy(&dist().join("knowledge"), &f.path.join("knowledge"));
    let row = fs::read_to_string(f.path.join("knowledge/references/landing.jsonl"))
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .find(|r| r["rights"] == "owned")
        .unwrap();
    let p = f.path.join(
        row["structure"]["captures"]
            .as_array()
            .unwrap()
            .iter()
            .find_map(|r| r["screenshot"].as_str())
            .unwrap(),
    );
    fs::write(&p, b"changed fixture").unwrap();
    assert!(
        Catalog::load(&f.path)
            .unwrap_err()
            .starts_with("LIBRARY_HASH_MISMATCH")
    );
    let mp = f.path.join("knowledge/manifest.json");
    let mut m: Value = serde_json::from_slice(&fs::read(&mp).unwrap()).unwrap();
    m["families"][0]["catalog"] = json!("knowledge/../foreign.jsonl");
    fs::write(&mp, serde_json::to_vec(&m).unwrap()).unwrap();
    assert_eq!(Catalog::load(&f.path).unwrap_err(), "LIBRARY_PATH_REJECTED");
}
#[cfg(unix)]
#[test]
fn reject_symlinked_seed_at_import_boundary() {
    let f = Fixture::new();
    std::os::unix::fs::symlink(dist().join("knowledge"), f.path.join("knowledge")).unwrap();
    assert_eq!(
        Catalog::load(&f.path).unwrap_err(),
        "LIBRARY_SYMLINK_REJECTED"
    );
}
#[test]
fn capture_worker_contract_and_truncated_graph() {
    let mut a = json!({"state":"loaded","route":"/","screenshot_sha256":"8".repeat(64),"graph":{"metrics":{"viewport":[390,844]},"nodes":[{"id":"n0","role":"main","box":[0,0,390,220]}],"edges":[],"truncated":false}});
    assert!(
        compare_renders(&[a.clone()], &[a.clone()])
            .unwrap()
            .equivalent_pixels
    );
    a["graph"]["truncated"] = json!(true);
    assert_eq!(
        compare_renders(&[a.clone()], &[a]).unwrap_err(),
        "TRUNCATED_GRAPH_NOT_COMPARABLE"
    );
}
