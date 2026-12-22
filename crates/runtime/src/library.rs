//! Project-scoped source intake. The creative agent never receives paths or the full catalogue.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use design_harness_design::sources::{self, Query, Selection, Source};
use serde::Deserialize;

mod derivatives;
mod intake;

pub(super) fn save_material(s: &mut Store, source: Source, bytes: Vec<u8>) -> R<Value> {
    intake::save(s, source, bytes)
}

pub(super) fn preview_material(bytes: Vec<u8>) -> R<Value> {
    let sha256 = digest(&bytes);
    let png = if let Some(format) = intake::encoded_format(&bytes) {
        intake::normalize(format, bytes)?.0
    } else {
        bytes
    };
    let (width, height) = Store::check_studio_png(&png)?;
    Ok(json!({"sha256":sha256,"png":STANDARD.encode(png),"width":width,"height":height}))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Import {
        file: PathBuf,
        source: Value,
    },
    Derive(derivatives::Request),
    RevokeCodexVision {
        id: String,
        sha256: String,
        confirm: bool,
    },
    List,
    Methods,
    Picture {
        id: String,
    },
    Search {
        query: Query,
        #[serde(default)]
        external: bool,
    },
}

// Immutable works ship once, independently of any project vault. Their digest is
// embedded with the catalogue, never accepted from a project or from the UI.
fn works() -> R<Vec<Value>> {
    Ok(serde_json::from_str(include_str!(
        "../../../knowledge/studies/catalog.json"
    ))?)
}
pub(super) fn registered(s: &Store) -> R<Vec<Source>> {
    Ok(s.visual_sources()?
        .into_iter()
        .map(serde_json::from_value)
        .collect::<Result<_, _>>()?)
}

fn all(s: &Store) -> R<Vec<Source>> {
    let mut list = registered(s)?;
    for row in works()? {
        let id = id(&row, "id")?;
        let source: Source = serde_json::from_value(json!({
            "id":id,"client":s.project_id(),"role":"inspiration","image_id":format!("{id}.png"),
            "permissions":{"local":true,"external":true,"index":true,"vision":true},
            "origin":row["origin"],"sha256":row["sha256"],"task":row["task"],
            "relation":row["relation"],"behavior":row["behavior"],"content":row["content"],
            "criterion":row["criterion"],"limits":row["limits"]
        }))?;
        source.validate()?;
        list.push(source);
    }
    Ok(list)
}

pub(super) fn bytes(s: &Store, id: &str, sha: &str) -> R<Vec<u8>> {
    if !id.starts_with("open-") {
        return Ok(s.read_blob(sha)?);
    }
    if !design_harness_core::valid_id(id)
        || !works()?.iter().any(|r| r["id"] == id && r["sha256"] == sha)
    {
        return fail("INVALID_CATALOGUE_ITEM");
    }
    let bytes = bounded(
        &resources()?
            .join("knowledge/studies")
            .join(format!("{id}.png")),
        16 * 1024 * 1024,
    )?;
    if digest(&bytes) != sha {
        return fail("CATALOGUE_IMAGE_CHANGED");
    }
    Ok(bytes)
}

pub(super) fn search(s: &Store, query: &Query, external: bool, limit: usize) -> R<Vec<Selection>> {
    Ok(sources::select(
        &all(s)?,
        query,
        s.project_id(),
        external,
        limit,
    )?)
}

pub(super) fn check(s: &Store, selected: &[Selection]) -> R<()> {
    let sources = all(s)?;
    let available = sources::visible(&sources, s.project_id());
    for item in selected {
        if !available.iter().any(|v| {
            v.eligible(false) && v.id == item.id && v.selection(item.matched.clone()) == *item
        }) {
            return fail("REFERENCE_NO_LONGER_ELIGIBLE");
        }
    }
    Ok(())
}

pub(super) fn dispatch(p: &Project, cmd: &Value) -> R<Value> {
    let mut s = p.store()?;
    if matches!(cmd["action"].as_str(), Some("font_import" | "font_list")) {
        return fonts::dispatch(&mut s, cmd);
    }
    match serde_json::from_value(cmd.clone())? {
        Request::Import { file, mut source } => {
            if !file.is_absolute() {
                return fail("ABSOLUTE_IMAGE_REQUIRED");
            }
            let obj = source.as_object_mut().ok_or("INVALID_SOURCE")?;
            if obj.contains_key("derivation") || obj.contains_key("original") {
                return fail("DERIVATION_DENIED");
            }
            if obj.get("client").is_some_and(|c| c != &p.key) {
                return fail("SOURCE_SCOPE");
            }
            obj.insert("client".into(), json!(p.key));
            let record: Source = serde_json::from_value(source)?;
            if record
                .material
                .as_ref()
                .is_some_and(|m| m.report_sha256.is_some())
            {
                return fail("UNVERIFIED_REPORT");
            }
            record.validate()?;
            if record.id.starts_with("open-") {
                return fail("RESERVED_SOURCE_ID");
            }
            if !record.permissions.local {
                return fail("LOCAL_STORAGE_DENIED");
            }
            let bytes = bounded(&file, 16 * 1024 * 1024)?;
            intake::save(&mut s, record, bytes)
        }
        Request::RevokeCodexVision {
            id,
            sha256,
            confirm,
        } => {
            if !confirm {
                return fail("CONFIRM_REQUIRED");
            }
            let changed = s.revoke_web_vision(&id, &sha256)?;
            Ok(json!({"id":id,"sha256":sha256,"revoked":changed > 0,"changed":changed}))
        }
        Request::Derive(request) => derivatives::derive(&mut s, request),
        Request::Methods => Ok(json!({"methods":design_harness_design::methods::catalog()})),
        Request::List => {
            let records = all(&s)?;
            let catalogue = works()?;
            let mut rows = vec![];
            for source in sources::visible(&records, s.project_id()) {
                let mut row = json!(source);
                if let Some(extra) = catalogue.iter().find(|r| r["id"] == source.id) {
                    for key in ["title", "author", "year", "license", "license_url"] {
                        row[key] = extra[key].clone();
                    }
                }
                rows.push(row);
            }
            Ok(json!({"sources":rows}))
        }
        Request::Picture { id } => {
            let records = all(&s)?;
            let record = sources::visible(&records, s.project_id())
                .into_iter()
                .find(|v| v.id == id)
                .ok_or("UNKNOWN_SOURCE")?;
            Ok(json!({"sha256":record.sha256,"png":STANDARD.encode(bytes(&s,&id,&record.sha256)?)}))
        }
        Request::Search { query, external } => {
            Ok(json!({"matches":search(&s,&query,external,40)?}))
        }
    }
}
