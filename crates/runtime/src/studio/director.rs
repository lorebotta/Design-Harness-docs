//! The director receives a permission-filtered index and returns only study
//! proposals. Neither the caller's resource ceiling nor the action is model output.
use super::*;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Scope {
    external: bool,
    #[serde(skip)]
    codex_materials: Vec<library::CodexMaterial>,
    max_studies: u32,
    #[serde(default = "fonts::bundled")]
    font_names: Vec<String>,
}
impl Scope {
    pub(super) fn for_engine(
        max_studies: u32,
        external: bool,
        codex_materials: Vec<library::CodexMaterial>,
    ) -> Self {
        Self {
            external,
            codex_materials,
            max_studies,
            font_names: fonts::bundled(),
        }
    }
    pub(super) fn audience(&self) -> library::Audience<'_> {
        if self.external && !self.codex_materials.is_empty() {
            library::Audience::Codex(&self.codex_materials)
        } else {
            self.external.into()
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Intent {
    opening: String,
    action: String,
    identity: String,
    risk: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Proposal {
    question: String,
    query: Query,
    intent: Intent,
    source_ids: Vec<String>,
    methods: Vec<String>,
    font_names: Vec<String>,
}

pub(super) fn packet(s: &Store, doc: &Studio, scope: &Scope) -> R<Value> {
    packet_at(s, doc, scope, doc.revision)
}

// The local coordinator commits a reservation between constructing an input
// and sending it. Bind that next revision to the exact index in the prompt.
pub(super) fn packet_at(s: &Store, doc: &Studio, scope: &Scope, revision: u32) -> R<Value> {
    require(doc.chosen.is_none(), "DIRECTION_LOCKED")?;
    require(scope.max_studies > 0, "STUDY_BUDGET")?;
    let site_fonts = fonts::site_names(s, &scope.font_names, false)?;
    let references = library::research_index(s, scope.audience())?;
    let missing: Vec<_> = doc
        .required_materials
        .iter()
        .filter(|kind| {
            !references
                .iter()
                .any(|r| r["material"]["kind"] == json!(kind))
        })
        .collect();
    // No disk paths, inactive sessions, private feedback or other boards.
    let mut packet = json!({
        "delivery":"prepared_local","mode":doc.mode,"brief":doc.brief,
        "round":doc.round,"max_studies":scope.max_studies,
        "fonts":scope.font_names,"site_fonts":site_fonts,
        "methods":methods::catalog(),
        "references":references, "required_materials":doc.required_materials, "missing_materials":missing,
        "instructions":include_str!("../../../../prompts/director.md")
    });
    if !scope.external
        && let Some(reason) = doc.reconsider()
    {
        packet["reconsider"] = reason.clone();
    }
    if !scope.external && !doc.surveys.is_empty() {
        packet["unverified_sources"] = json!(survey::counts(doc));
    }
    packet["assignment"] = json!(digest(&serde_json::to_vec(&(
        doc.project_id.as_str(),
        doc.session_id.as_str(),
        revision,
        scope.external,
        &packet
    ))?));
    Ok(packet)
}

fn same(a: &str, b: &str) -> bool {
    a.trim().eq_ignore_ascii_case(b.trim())
}

pub(super) fn assign(
    s: &Store,
    doc: &mut Studio,
    scope: &Scope,
    assignment: &str,
    studies: Vec<Proposal>,
) -> R<()> {
    require(
        !studies.is_empty() && studies.len() <= scope.max_studies as usize,
        "STUDY_BUDGET",
    )?;
    require(
        packet(s, doc, scope)?["assignment"] == assignment,
        "WRONG_ASSIGNMENT",
    )?;
    // The caller commits the whole batch once. One rejected proposal rolls it all back.
    for p in studies {
        let i = &p.intent;
        require(
            [&p.question, &i.opening, &i.action, &i.identity, &i.risk]
                .iter()
                .all(|v| line(v)),
            "INVALID_HYPOTHESIS",
        )?;
        require(
            !doc.studies.iter().any(|e| {
                same(&e.question, &p.question)
                    || e.intent.as_ref().is_some_and(|earlier| {
                        same(&earlier.opening, &i.opening) && same(&earlier.action, &i.action)
                    })
            }),
            "REPEATED_APPROACH",
        )?;
        methods::resolve(&p.methods)?;
        require(
            p.font_names
                .iter()
                .all(|name| scope.font_names.contains(name)),
            "FONT_OUTSIDE_COMMISSION",
        )?;
        fonts::site_names(s, &p.font_names, false)?;
        let mut sources = library::pick(s, &p.query, Some(p.source_ids))?;
        doc.include_materials(s, &mut sources, scope.audience(), false)?;
        library::check(s, &sources, scope.audience())?;
        doc.studies.push(Study {
            id: new_id(),
            question: p.question.trim().into(),
            query: p.query,
            sources,
            methods: p.methods,
            text_only: false,
            font_names: p.font_names,
            share_font_names: scope.external,
            intent: Some(p.intent),
        });
    }
    Ok(())
}
