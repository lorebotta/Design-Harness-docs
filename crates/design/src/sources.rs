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

/// Search one question with the ordinary permissions and deterministic ranking.
pub fn select(
    sources: &[Source],
    query: &Query,
    client: &str,
    external: bool,
    limit: usize,
) -> Result<Vec<Selection>> {
    Ok(selections(rank(sources, query, client, external)?, limit))
}

/// Optional local research preference. Not a permission, note parser, or wire format.
#[derive(Clone, Copy, Eq, PartialEq)]
pub enum LocalResearchPreference {
    DemonstratedAction,
}

/// Supplied separately by the trusted local caller for the active assignment and
/// the two reviewed captures. Neither a search query nor a profile attests a capture.
#[derive(Clone, Copy, Eq, PartialEq)]
pub struct LocalResearchScope<'a> {
    pub project: &'a str,
    pub session: &'a str,
    pub assignment: &'a str,
    pub task: &'a str,
    pub action: &'a str,
    pub state: &'a str,
}

pub struct LocalEvidencePair<'a> {
    pub scope: LocalResearchScope<'a>,
    pub still: (&'a str, &'a str),
    pub demonstrated: (&'a str, &'a str),
}

/// Apply a deliberate, local-only tie-break to the first two eligible results.
/// The caller must attest both references for the same task/state, the
/// demonstrated transition, and that no brief/policy fixes the reference order.
/// Both tuples are (existing ID, image SHA-256). This cannot reopen a reference,
/// amend the brief, or grant permission to write or pass anything to a provider.
pub fn select_local_with_preference(
    sources: &[Source],
    query: &Query,
    client: &str,
    limit: usize,
    scope: LocalResearchScope<'_>,
    order_is_free: bool,
    preference: Option<(LocalResearchPreference, &LocalEvidencePair<'_>)>,
) -> Result<Vec<Selection>> {
    let mut ranked = rank(sources, query, client, false)?;
    if let Some((LocalResearchPreference::DemonstratedAction, pair)) = preference
        && order_is_free
        && scope == pair.scope
        && scope.project == client
        && [scope.session, scope.assignment, scope.state]
            .iter()
            .all(|id| valid_id(id))
        && !scope.task.trim().is_empty()
        && !scope.action.trim().is_empty()
        && query.task == scope.task
        && query.behavior == scope.action
        && let [first, second, ..] = ranked.as_slice()
        && first.0.total_cmp(&second.0).is_eq()
        && [first, second].iter().all(|(_, source, matched)| {
            source.role == Role::Inspiration
                && source.material.is_none()
                && source.task == scope.task
                && source.behavior == scope.action
                && matched.iter().any(|field| field == "task")
                && matched.iter().any(|field| field == "behavior")
        })
        && first.1.sha256 != second.1.sha256
        && (first.1.id.as_str(), first.1.sha256.as_str()) == pair.still
        && (second.1.id.as_str(), second.1.sha256.as_str()) == pair.demonstrated
    {
        ranked.swap(0, 1);
    }
    Ok(selections(ranked, limit))
}

type Ranked<'a> = Vec<(f64, &'a Source, Vec<String>)>;

/// Rank authorized annotations by normalized term overlap, not aesthetic quality.
fn rank<'a>(
    sources: &'a [Source],
    query: &Query,
    client: &str,
    external: bool,
) -> Result<Ranked<'a>> {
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
    Ok(ranked)
}

fn selections(ranked: Ranked<'_>, limit: usize) -> Vec<Selection> {
    ranked
        .into_iter()
        .take(limit)
        .map(|(_, source, matched)| source.selection(matched))
        .collect()
}

#[cfg(test)]
mod local_preference_tests {
    use super::*;

    const SCOPE: LocalResearchScope<'static> = LocalResearchScope {
        project: "fixture",
        session: "session-a",
        assignment: "research-one",
        task: "Scegli formato",
        action: "Aggiorna misura",
        state: "after-choice",
    };

    fn source(id: &str, digest: &str) -> Source {
        Source {
            id: id.into(),
            client: SCOPE.project.into(),
            role: Role::Inspiration,
            image_id: format!("{id}.png"),
            sha256: digest.repeat(64),
            origin: "Synthetic only".into(),
            permissions: Permissions {
                local: true,
                external: false,
                vision: true,
                index: true,
            },
            material: None,
            original: None,
            derivation: None,
            task: SCOPE.task.into(),
            behavior: SCOPE.action.into(),
            relation: "Contorno selezionato".into(),
            content: "Catalogo".into(),
            criterion: "Mostra la misura scelta".into(),
            limits: "Non riprodurre".into(),
        }
    }

    fn query() -> Query {
        Query {
            task: SCOPE.task.into(),
            behavior: SCOPE.action.into(),
            relation: "Contorno selezionato".into(),
            ..Query::default()
        }
    }

    fn choose(
        sources: &[Source],
        query: &Query,
        scope: LocalResearchScope<'_>,
        order_is_free: bool,
        pair: &LocalEvidencePair<'_>,
    ) -> Vec<Selection> {
        select_local_with_preference(
            sources,
            query,
            SCOPE.project,
            1,
            scope,
            order_is_free,
            Some((LocalResearchPreference::DemonstratedAction, pair)),
        )
        .unwrap()
    }

    #[test]
    fn only_a_proved_local_tie_can_change_the_recommended_reference() {
        let a = source("a", "a");
        let b = source("b", "b");
        let pair = LocalEvidencePair {
            scope: SCOPE,
            still: (&a.id, &a.sha256),
            demonstrated: (&b.id, &b.sha256),
        };
        let sources = [b.clone(), a.clone()];
        let query = query();
        let baseline = select(&sources, &query, SCOPE.project, false, 1).unwrap();
        assert_eq!(baseline[0].id, a.id);
        assert_eq!(
            select_local_with_preference(&sources, &query, SCOPE.project, 1, SCOPE, true, None)
                .unwrap(),
            baseline
        );
        let preferred = choose(&sources, &query, SCOPE, true, &pair);
        assert_eq!(preferred[0].id, b.id);
        assert_eq!(preferred, vec![b.selection(baseline[0].matched.clone())]);
        assert_eq!(choose(&sources, &query, SCOPE, false, &pair), baseline);
        assert_eq!(
            select(&sources, &query, SCOPE.project, false, 1).unwrap(),
            baseline
        );

        for wrong_scope in [
            LocalResearchScope {
                state: "other-state",
                ..SCOPE
            },
            LocalResearchScope {
                session: "session-b",
                ..SCOPE
            },
            LocalResearchScope {
                assignment: "research-two",
                ..SCOPE
            },
            LocalResearchScope {
                project: "elsewhere",
                ..SCOPE
            },
        ] {
            assert_eq!(choose(&sources, &query, wrong_scope, true, &pair), baseline);
        }
    }

    #[test]
    fn evidence_does_not_replace_relevance_provenance_roles_or_rights() {
        let a = source("a", "a");
        let b = source("b", "b");
        let pair = LocalEvidencePair {
            scope: SCOPE,
            still: (&a.id, &a.sha256),
            demonstrated: (&b.id, &b.sha256),
        };
        let query = query();
        let mut wrong_task = b.clone();
        wrong_task.task = "Cerca contatto".into();
        let mut wrong_action = b.clone();
        wrong_action.behavior = "Rimuovi selezione".into();
        let mut weaker = b.clone();
        weaker.relation = "Riquadro".into();
        let mut denied = b.clone();
        denied.permissions.vision = false;
        let mut other_project = b.clone();
        other_project.client = "elsewhere".into();
        let mut changed_image = b.clone();
        changed_image.sha256 = "c".repeat(64);
        let mut aliased = b.clone();
        aliased.sha256 = a.sha256.clone();
        let mut different_role = b.clone();
        different_role.role = Role::ApprovedMockup;
        let mut holdout = b.clone();
        holdout.role = Role::Holdout;
        let mut relation_only = b.clone();
        relation_only.task = wrong_task.task.clone();
        relation_only.behavior = wrong_action.behavior.clone();
        for other in [
            wrong_task,
            wrong_action,
            weaker,
            denied,
            other_project,
            changed_image,
            aliased,
            different_role,
            holdout,
            relation_only,
        ] {
            let sources = [other, a.clone()];
            let baseline = select(&sources, &query, SCOPE.project, false, 1).unwrap();
            assert_eq!(choose(&sources, &query, SCOPE, true, &pair), baseline);
            assert_eq!(baseline[0].id, a.id);
        }

        let sources = [b.clone(), a.clone()];
        for inactive in [
            Query {
                task: String::new(),
                ..query.clone()
            },
            Query {
                task: "Trova ingresso".into(),
                ..query.clone()
            },
        ] {
            assert_eq!(
                choose(&sources, &inactive, SCOPE, true, &pair),
                select(&sources, &inactive, SCOPE.project, false, 1).unwrap()
            );
        }
        let no_match = Query {
            task: "Disponibilità".into(),
            ..Query::default()
        };
        assert!(choose(&sources, &no_match, SCOPE, true, &pair).is_empty());
    }
}
