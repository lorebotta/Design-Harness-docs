//! Project-scoped source intake. The creative agent never receives paths or the full catalogue.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use design_harness_design::sources::{self, Query, Selection, Source};
use serde::{Deserialize, Serialize};

mod derivatives;
mod intake;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct CodexMaterial {
    id: String,
    sha256: String,
}

// Only the coordinator can supply a per-job list. Neither the catalogue nor
// the generic external context inherits this permission.
#[derive(Clone, Copy)]
pub(super) enum Audience<'a> {
    Local,
    External,
    Codex(&'a [CodexMaterial]),
}
impl From<bool> for Audience<'_> {
    fn from(external: bool) -> Self {
        if external {
            Self::External
        } else {
            Self::Local
        }
    }
}
impl CodexMaterial {
    fn permits(&self, source: &Source) -> bool {
        source.id == self.id
            && source.sha256 == self.sha256
            && source.role == sources::Role::Asset
            && source.eligible(false)
            && source
                .material
                .as_ref()
                .is_some_and(|m| m.codex_vision && m.report_sha256.is_some())
            && (source.original.is_some() || source.derivation.is_some())
    }
}
impl Audience<'_> {
    fn eligible(self, source: &Source) -> bool {
        match self {
            Self::Local => source.eligible(false),
            Self::Codex(grants) if source.material.is_some() && !grants.is_empty() => {
                grants.iter().any(|g| g.permits(source))
            }
            Self::Codex(_) | Self::External => source.eligible(true),
        }
    }
}
pub(super) fn validate_codex_materials(s: &Store, grants: &[CodexMaterial]) -> R<()> {
    if grants.is_empty() {
        return Ok(());
    }
    let catalogue = registered(s)?;
    let visible = sources::visible(&catalogue, s.project_id());
    let mut ids = std::collections::BTreeSet::new();
    if grants.len() > 4
        || !grants
            .iter()
            .all(|g| ids.insert(&g.id) && visible.iter().any(|r| g.permits(r)))
    {
        return fail("CODEX_MATERIAL_DENIED");
    }
    Ok(())
}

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

pub(super) fn required_candidates(
    s: &Store,
    kind: sources::MaterialKind,
    audience: Audience<'_>,
) -> R<Vec<Selection>> {
    let catalogue = all(s)?;
    Ok(sources::visible(&catalogue, s.project_id())
        .into_iter()
        .filter(|item| {
            item.derivation.is_none()
                && audience.eligible(item)
                && item.material.as_ref().is_some_and(|m| m.kind == kind)
        })
        .map(|item| item.selection(vec!["required".into()]))
        .collect())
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

pub(super) fn research_index(s: &Store, audience: Audience<'_>) -> R<Vec<Value>> {
    let catalogue = all(s)?;
    let mut visible = sources::visible(&catalogue, s.project_id());
    visible.sort_by_key(|item| item.material.is_none());
    Ok(visible
        .into_iter()
        .filter(|item| audience.eligible(item))
        .map(|item| {
            let mut reference = json!({
                "id":item.id,"role":item.role,"sha256":item.sha256,"task":item.task,
                "behavior":item.behavior,"content":item.content,"relation":item.relation,
                "criterion":item.criterion,"limits":item.limits
            });
            if let Some(material) = item.selection(vec![]).material {
                reference["material"] = json!(material);
            }
            reference
        })
        .collect())
}

pub(super) fn pick(s: &Store, query: &Query, ids: Option<Vec<String>>) -> R<Vec<Selection>> {
    query.validate()?;
    let Some(ids) = ids else {
        return search(s, query, false, 4);
    };
    if ids.len() > 4 {
        return fail("SOURCE_SELECTION_LIMIT");
    }
    let sources = all(s)?;
    let available = sources::visible(&sources, s.project_id());
    let mut chosen = Vec::new();
    for id in ids {
        let source = available
            .iter()
            .find(|r| r.id == id && r.eligible(false))
            .ok_or("SOURCE_SELECTION_DENIED")?;
        if chosen
            .iter()
            .any(|other: &Selection| other.sha256 == source.sha256)
        {
            return fail("SOURCE_SELECTION_DENIED");
        }
        source.validate()?;
        chosen.push(source.selection(vec!["manual".into()]));
    }
    Ok(chosen)
}

pub(super) fn check(s: &Store, selected: &[Selection], audience: Audience<'_>) -> R<()> {
    let sources = all(s)?;
    let available = sources::visible(&sources, s.project_id());
    for item in selected {
        if !available.iter().any(|v| {
            audience.eligible(v) && v.id == item.id && v.selection(item.matched.clone()) == *item
        }) {
            return fail("REFERENCE_NO_LONGER_ELIGIBLE");
        }
    }
    Ok(())
}

pub(super) fn attachments(s: &Store, selected: &[Selection]) -> R<Vec<Value>> {
    let mut total = 0;
    let mut result = vec![];
    for item in selected {
        let bytes = bytes(s, &item.id, &item.sha256)?;
        total += bytes.len();
        if total > 24 * 1024 * 1024 {
            return fail("CONTEXT_SIZE_LIMIT");
        }
        let mut row = json!(item);
        row["png"] = json!(STANDARD.encode(bytes));
        result.push(row);
    }
    Ok(result)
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
