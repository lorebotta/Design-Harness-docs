//! Local research on visual references. The caller supplies authoritative permissions
//! and checks the selected image bytes against their digest before use.
use crate::retrieval::{overlap, terms};
use crate::{Result, good_id};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Assigned explicitly at intake. A match never implies approval or a license.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    /// Study only the specified relation, without reusing the artwork.
    Inspiration,
    /// Follow the approved design within the stated scope.
    ApprovedMockup,
    /// Use the material under its terms, without inheriting a composition.
    Asset,
    /// Reserved for evaluation after a version has been frozen.
    Holdout,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Permissions {
    pub local: bool,
    pub external: bool,
    pub vision: bool,
    pub index: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MaterialKind {
    Photo,
    Logo,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Material {
    pub kind: MaterialKind,
    pub identification: String,
    pub license: String,
    pub metadata_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub report_sha256: Option<String>,
    /// Rights to request Codex vision for a web asset. Never sufficient to
    /// transmit it without the separate, digest-bound permission for the job.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub codex_vision: bool,
    pub modify: bool,
    pub website: bool,
    pub distribute: bool,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct MaterialUse {
    pub kind: MaterialKind,
    pub modify: bool,
    pub website: bool,
    pub distribute: bool,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Original {
    pub format: String,
    pub sha256: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Derivation {
    pub parent_id: String,
    pub parent_sha256: String,
    pub width: u32,
    pub height: u32,
    pub focus_x: f64,
    pub focus_y: f64,
    pub brightness: u16,
    pub interpolation: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    pub id: String,
    pub client: String,
    pub role: Role,
    pub image_id: String,
    pub sha256: String,
    pub origin: String,
    pub permissions: Permissions,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub material: Option<Material>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original: Option<Original>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub derivation: Option<Derivation>,
    #[serde(default)]
    pub task: String,
    #[serde(default)]
    pub relation: String,
    #[serde(default)]
    pub behavior: String,
    #[serde(default)]
    pub content: String,
    pub criterion: String,
    pub limits: String,
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Query {
    pub task: String,
    pub relation: String,
    pub behavior: String,
    pub content: String,
}

/// The creative context deliberately excludes client and private provenance.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub id: String,
    pub role: Role,
    pub image_id: String,
    pub sha256: String,
    pub criterion: String,
    pub limits: String,
    pub matched: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub material: Option<MaterialUse>,
}

fn valid_id(id: &str) -> bool {
    good_id(id) && !matches!(id, "." | "..")
}

fn validate_fields(fields: [&str; 4]) -> Result<()> {
    if fields.iter().any(|s| s.len() > 4096) || fields.iter().all(|s| s.trim().is_empty()) {
        return Err("INVALID_RESEARCH_FIELDS".into());
    }
    Ok(())
}

impl Query {
    pub fn validate(&self) -> Result<()> {
        validate_fields([&self.task, &self.relation, &self.behavior, &self.content])
    }
}

impl Source {
    pub fn can_derive(&self) -> bool {
        self.role == Role::Asset
            && self.permissions.local
            && self.derivation.is_none()
            && self
                .material
                .as_ref()
                .is_some_and(|m| m.kind == MaterialKind::Photo && m.modify)
    }

    pub fn validate(&self) -> Result<()> {
        if ![&self.id, &self.client, &self.image_id]
            .iter()
            .all(|id| valid_id(id))
        {
            return Err("INVALID_SOURCE_ID".into());
        }
        if self.sha256.len() != 64
            || !self
                .sha256
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        {
            return Err("INVALID_SOURCE_DIGEST".into());
        }
        if [&self.origin, &self.criterion, &self.limits]
            .iter()
            .any(|s| s.trim().is_empty() || s.len() > 4096)
        {
            return Err("INVALID_SOURCE_CONTEXT".into());
        }
        if let Some(m) = &self.material {
            let url = &m.metadata_url;
            let host = url
                .strip_prefix("https://")
                .and_then(|v| v.split(['/', '?', '#']).next())
                .unwrap_or("");
            if !matches!(self.role, Role::Asset | Role::Holdout)
                || (m.kind == MaterialKind::Logo && m.modify)
                || (m.codex_vision && (m.report_sha256.is_none() || self.permissions.external))
                || m.report_sha256.as_ref().is_some_and(|s| {
                    s.len() != 64
                        || !s
                            .bytes()
                            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
                })
                || [&m.identification, &m.license]
                    .iter()
                    .any(|v| v.trim().is_empty() || v.len() > 4096)
                || url.len() > 2048
                || url
                    .chars()
                    .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
                || !host.contains('.')
                || host.split('.').any(|label| {
                    label.is_empty()
                        || !label
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
                })
            {
                return Err("INVALID_MATERIAL".into());
            }
        }
        validate_fields([&self.task, &self.relation, &self.behavior, &self.content])
    }
}

/// Local browsing is independent from permission to give an image to an agent.
pub fn visible<'a>(sources: &'a [Source], client: &str) -> Vec<&'a Source> {
    let mut held_images = BTreeSet::new();
    let mut held_hashes = BTreeSet::new();
    for source in sources
        .iter()
        .filter(|s| s.client == client && s.role == Role::Holdout)
    {
        held_images.insert(&source.image_id);
        held_hashes.insert(&source.sha256);
        if let Some(original) = &source.original {
            held_hashes.insert(&original.sha256);
        }
    }
    let allowed = |s: &Source| {
        s.client == client
            && s.permissions.local
            && !held_images.contains(&s.image_id)
            && !held_hashes.contains(&s.sha256)
            && s.original
                .as_ref()
                .is_none_or(|o| !held_hashes.contains(&o.sha256))
    };
    // A holdout added after a crop must also invalidate the crop and its study.
    let originals: BTreeMap<_, _> = sources
        .iter()
        .filter(|s| allowed(s) && s.can_derive())
        .map(|s| (&s.id, s))
        .collect();
    sources
        .iter()
        .filter(|s| {
            allowed(s)
                && s.derivation.as_ref().is_none_or(|d| {
                    originals.get(&d.parent_id).is_some_and(|p| {
                        p.sha256 == d.parent_sha256
                            && s.role == p.role
                            && s.permissions == p.permissions
                            && s.material == p.material
                    })
                })
        })
        .collect()
}

impl Source {
    pub fn eligible(&self, external: bool) -> bool {
        let p = &self.permissions;
        self.role != Role::Holdout
            && p.local
            && p.vision
            && p.index
            && (!external || p.external)
            && self.material.as_ref().is_none_or(|m| m.website)
    }

    pub fn selection(&self, matched: Vec<String>) -> Selection {
        Selection {
            id: self.id.clone(),
            role: self.role,
            image_id: self.image_id.clone(),
            sha256: self.sha256.clone(),
            criterion: self.criterion.clone(),
            limits: self.limits.clone(),
            matched,
            material: self.material.as_ref().map(|m| MaterialUse {
                kind: m.kind,
                modify: m.modify,
                website: m.website,
                distribute: m.distribute,
            }),
        }
    }
}

/// Search one question in a caller-scoped project library. Require local search
/// and vision rights even if an external provider will also receive the selection.
/// Rank annotations by the sum of normalized term overlaps for the requested
/// fields. This measures relevance of notes, not image similarity or quality.
pub fn select(
    sources: &[Source],
    query: &Query,
    client: &str,
    external: bool,
    limit: usize,
) -> Result<Vec<Selection>> {
    query.validate()?;
    if !valid_id(client) {
        return Err("INVALID_SOURCE_CLIENT".into());
    }
    let task = terms(&query.task);
    let relation = terms(&query.relation);
    let behavior = terms(&query.behavior);
    let content = terms(&query.content);
    let mut ranked = Vec::new();
    for source in visible(sources, client) {
        if !source.eligible(external) {
            continue;
        }
        source.validate()?;
        let mut matched = Vec::new();
        let mut score = 0.0;
        for (name, requested, description) in [
            ("task", &task, &source.task),
            ("relation", &relation, &source.relation),
            ("behavior", &behavior, &source.behavior),
            ("content", &content, &source.content),
        ] {
            if requested.is_empty() {
                continue;
            }
            let similarity = overlap(requested, &terms(description));
            if similarity > 0.0 {
                matched.push(name.to_owned());
                score += similarity;
            }
        }
        if !matched.is_empty() {
            ranked.push((score, source, matched));
        }
    }
    ranked.sort_by(|a, b| {
        b.1.material
            .is_some()
            .cmp(&a.1.material.is_some())
            .then_with(|| b.0.total_cmp(&a.0))
            .then_with(|| a.1.id.cmp(&b.1.id))
    });
    Ok(ranked
        .into_iter()
        .take(limit)
        .map(|(_, source, matched)| source.selection(matched))
        .collect())
}
