//! No font discovery or fallback. Shell faces and project faces both require an exact name.
use super::*;
use serde::Deserialize;

const MAX_FONT: usize = 8 * 1024 * 1024;
const SHELL: [(&str, &str, &str); 3] = [
    (
        "IBMPlexSans_400Regular.ttf",
        "8685116dfbcfa639621631c4af0ad62e52ddeb9979acbec0007ccef2e4801a27",
        "IBM Corp.",
    ),
    (
        "IBMPlexSans_700Bold.ttf",
        "cf74841e461235ac7205369329b14fd13a126af4c93927f8b287cad9aa6ffaab",
        "IBM Corp.",
    ),
    (
        "Lora_400Regular.ttf",
        "7ed00e7c9cdf16ab7e2fd2361fe45d4f0b61263cd60aae398b27b7ee08108827",
        "The Lora Project Authors",
    ),
];

/// Open families for generated sites. The coordinator writes their CSS, so an
/// author names a family and never guesses a file.
#[derive(Deserialize)]
pub(super) struct Family {
    pub family: String,
    pub note: String,
    licence: String,
    pub faces: Vec<Face>,
}
#[derive(Deserialize)]
pub(super) struct Face {
    pub file: String,
    sha256: String,
    pub css: String,
}
pub(super) fn families() -> &'static [Family] {
    static ALL: std::sync::LazyLock<Vec<Family>> = std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!("../../../knowledge/fonts/families.json"))
            .expect("shipped font list")
    });
    &ALL
}
fn open_face(name: &str) -> Option<(&'static Family, &'static Face)> {
    families()
        .iter()
        .flat_map(|f| f.faces.iter().map(move |face| (f, face)))
        .find(|(_, face)| face.file == name)
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    FontImport {
        file: PathBuf,
        name: String,
        sha256: String,
        origin: String,
        license: String,
        compose: bool,
        site: bool,
    },
    FontList {},
}

fn local_file(path: &Path) -> R<Vec<u8>> {
    if !path.is_absolute() {
        return fail("ABSOLUTE_FONT_REQUIRED");
    }
    #[cfg(windows)]
    if !matches!(path.components().next(),Some(std::path::Component::Prefix(prefix))
        if matches!(prefix.kind(), std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_)))
    {
        return fail("LOCAL_FONT_REQUIRED");
    }
    for parent in path
        .ancestors()
        .skip(1)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
    {
        if !parent.symlink_metadata()?.is_dir() {
            return fail("LOCAL_FONT_REQUIRED");
        }
    }
    bounded(path, MAX_FONT)
}

pub(super) fn dispatch(s: &mut Store, cmd: &Value) -> R<Value> {
    match serde_json::from_value(cmd.clone())? {
        Request::FontImport {
            file,
            name,
            sha256,
            origin,
            license,
            compose,
            site,
        } => {
            if SHELL
                .iter()
                .any(|(face, hash, _)| name.eq_ignore_ascii_case(face) || sha256 == *hash)
                || families()
                    .iter()
                    .flat_map(|f| &f.faces)
                    .any(|f| name.eq_ignore_ascii_case(&f.file) || sha256 == f.sha256)
            {
                return fail("RESERVED_FONT");
            }
            let bytes = local_file(&file)?;
            if digest(&bytes) != sha256 {
                return fail("FONT_CHANGED");
            }
            Ok(s.import_font(&name, &bytes, &origin, &license, compose, site)?)
        }
        Request::FontList {} => {
            let mut records = s.studio_fonts()?;
            for (name, sha256, origin) in SHELL {
                records.push(
                    json!({"name":name,"sha256":sha256,"origin":origin,"license":"OFL-1.1",
                    "compose":true,"site":true,"bundled":true}),
                );
            }
            Ok(json!({"fonts":records}))
        }
    }
}

pub(super) fn bundled() -> Vec<String> {
    SHELL.iter().map(|(name, _, _)| name.to_string()).collect()
}

// The study includes names, never the source path, foundry or file. Permission
// to compose a proof does not grant permission to embed the face in a site.
pub(super) fn site_names(s: &Store, names: &[String], bundled_only: bool) -> R<Vec<String>> {
    if names.len() > 16
        || names
            .iter()
            .collect::<std::collections::BTreeSet<_>>()
            .len()
            != names.len()
    {
        return fail("INVALID_FONT_SELECTION");
    }
    let mut site = Vec::new();
    let mut custom = None;
    for name in names {
        if SHELL.iter().any(|(face, _, _)| face == name) || open_face(name).is_some() {
            site.push(name.clone());
            continue;
        }
        if bundled_only {
            return fail("PRIVATE_FONT_NAMES");
        }
        if custom.is_none() {
            custom = Some(s.studio_fonts()?);
        }
        let Some(face) = custom
            .iter()
            .flatten()
            .find(|f| f["name"] == *name && f["compose"] == true)
        else {
            return fail("FONT_NOT_AUTHORIZED");
        };
        if face["site"] == true {
            site.push(name.clone());
        }
    }
    Ok(site)
}

pub(super) fn load(s: &Store, name: &str, for_site: bool) -> R<Vec<u8>> {
    if let Some((_, hash, _)) = SHELL.iter().find(|(face, _, _)| *face == name) {
        let bytes = bounded(
            &resources()?.join("apps/desktop/public/fonts").join(name),
            MAX_FONT,
        )?;
        if digest(&bytes) != *hash {
            return fail("FONT_CHANGED");
        }
        return Ok(bytes);
    }
    if let Some((_, face)) = open_face(name) {
        let bytes = bounded(&resources()?.join("knowledge/fonts").join(name), MAX_FONT)?;
        if digest(&bytes) != face.sha256 {
            return fail("FONT_CHANGED");
        }
        return Ok(bytes);
    }
    Ok(s.studio_font(name, for_site)?)
}

// Only app-bundled faces carry an auditable redistributable licence here.
// The imported face's permission to embed on the project site is not proof.
pub(super) fn redistribution_notice(name: &str, hash: &str) -> R<(&'static str, Vec<u8>)> {
    if let Some((family, _)) = open_face(name).filter(|(_, face)| face.sha256 == hash) {
        let path = resources()?.join("knowledge/fonts").join(&family.licence);
        return Ok((&family.licence, bounded(&path, 64 * 1024)?));
    }
    let Some((_, _, origin)) = SHELL
        .iter()
        .find(|(face, digest, _)| *face == name && *digest == hash)
    else {
        return fail("STUDIO_EXPORT_UNVERIFIED_FONT");
    };
    Ok(match *origin {
        "IBM Corp." => (
            "IBM-Plex-OFL.txt",
            include_bytes!("../../../apps/desktop/public/fonts/IBM-Plex-OFL.txt").to_vec(),
        ),
        "The Lora Project Authors" => (
            "Lora-OFL.txt",
            include_bytes!("../../../apps/desktop/public/fonts/Lora-OFL.txt").to_vec(),
        ),
        _ => return fail("STUDIO_EXPORT_UNVERIFIED_FONT"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_explicit_names_can_load_shell_fonts() {
        let project = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let mut s = Store::open(data.path(), project.path()).unwrap();
        let list = dispatch(&mut s, &json!({"action":"font_list"})).unwrap();
        let items = list["fonts"].as_array().unwrap();
        assert_eq!(items.len(), 3);
        for item in items {
            let name = item["name"].as_str().unwrap();
            let bytes = load(&s, name, false).unwrap();
            assert_eq!(digest(&bytes), item["sha256"]);
            assert_eq!(load(&s, name, true).unwrap(), bytes);
            assert_eq!(item["bundled"], true);
        }
        assert!(load(&s, "", false).is_err());
        assert!(load(&s, "lora_400regular.ttf", false).is_err());
    }

    #[test]
    fn open_families_ship_exact_files_and_licences() {
        let project = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let s = Store::open(data.path(), project.path()).unwrap();
        assert!(families().len() >= 10);
        for face in families().iter().flat_map(|f| &f.faces) {
            let bytes = load(&s, &face.file, true).unwrap();
            let (_, text) = redistribution_notice(&face.file, &digest(&bytes)).unwrap();
            assert!(
                String::from_utf8(text)
                    .unwrap()
                    .contains("SIL OPEN FONT LICENSE")
            );
            assert_eq!(
                site_names(&s, std::slice::from_ref(&face.file), true).unwrap(),
                [face.file.clone()]
            );
        }
    }

    #[test]
    fn imports_explicit_copies_only_and_keeps_paths_out_of_the_catalogue() {
        let project = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let mut s = Store::open(data.path(), project.path()).unwrap();
        let file = project.path().join("source.ttf");
        let mut bytes = load(&s, "Lora_400Regular.ttf", false).unwrap();
        // Harmless trailing padding gives the fixture a different digest from the bundled face.
        bytes.extend_from_slice(&[0; 4]);
        fs::write(&file, &bytes).unwrap();
        let mut request = json!({"action":"font_import","name":"specimen.ttf","file":file,"sha256":digest(b"wrong"),
            "origin":"OFL fixture","license":"OFL-1.1","compose":false,"site":true});
        assert!(dispatch(&mut s, &request).is_err());
        request["sha256"] = json!(digest(&bytes));
        let imported = dispatch(&mut s, &request).unwrap();
        assert_eq!(imported["bundled"], false);
        assert!(imported.get("file").is_none());
        assert!(dispatch(&mut s, &request).is_err());
        drop(s);
        fs::remove_file(file).unwrap();
        let s = Store::open(data.path(), project.path()).unwrap();
        assert!(load(&s, "specimen.ttf", false).is_err());
        assert_eq!(load(&s, "specimen.ttf", true).unwrap(), bytes);
    }
}
