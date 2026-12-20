//! The only default create/redesign path. No inference or frontend work on intake.
use super::*;
use design_harness_core::Mode;
use design_harness_design::{
    methods,
    sources::{MaterialKind, Query, Selection, visible},
};
use design_harness_store::Visual;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

mod build;
mod contrast;
mod cpu;
mod director;
mod explore;
mod frames;
mod gallery;
mod qwen;
#[cfg(all(test, windows))]
mod sol;
mod survey;

#[derive(Serialize, Deserialize)]
struct Study {
    id: String,
    question: String,
    query: Query,
    sources: Vec<Selection>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    intent: Option<director::Intent>,
    #[serde(default)]
    methods: Vec<String>,
    #[serde(default)]
    text_only: bool,
    #[serde(default = "fonts::bundled")]
    font_names: Vec<String>,
    #[serde(default)]
    share_font_names: bool,
}

impl Study {
    fn check_font(&self, name: &str) -> R<()> {
        require(
            self.font_names.iter().any(|n| n == name),
            "FONT_OUTSIDE_STUDY",
        )
    }
}

#[derive(Serialize, Deserialize)]
struct Board {
    id: String,
    study_id: String,
    title: String,
    concept: String,
    preserve: String,
    behavior: String,
    observations: Vec<Observation>,
    frames: BTreeMap<String, Visual>,
    #[serde(default)]
    layouts: BTreeMap<String, String>,
    #[serde(default)]
    composition: String,
    favorite: bool,
    notes: Vec<Note>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Observation {
    id: String,
    detail: String,
    decision: String,
}

#[derive(Serialize, Deserialize)]
struct Note {
    frame: String,
    text: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Stage {
    Research,
    Gallery,
    Selected,
    Review,
    RevisionRequested,
}

#[derive(Serialize, Deserialize)]
struct Studio {
    project_id: String,
    session_id: String,
    revision: u32,
    state: Stage,
    mode: Mode,
    brief: String,
    round: u32,
    #[serde(default)]
    surveys: Vec<survey::Report>,
    #[serde(default)]
    required_materials: Vec<MaterialKind>,
    #[serde(default)]
    explorations: Vec<explore::Run>,
    studies: Vec<Study>,
    boards: Vec<Board>,
    #[serde(default)]
    contrasts: Vec<contrast::Assessment>,
    chosen: Option<String>,
    #[serde(default)]
    history: Vec<Value>,
    #[serde(default)]
    versions: Vec<build::Version>,
    active_version: Option<String>,
    options: Value,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    Get,
    Explore(explore::Request),
    StopExploration {
        id: String,
    },
    Survey {
        revision: u32,
        page: String,
        confirm: bool,
        #[serde(default)]
        explore_site: bool,
        #[serde(default)]
        required_materials: Vec<MaterialKind>,
    },
    InspectMaterial {
        revision: u32,
        page: String,
        report: String,
        url: String,
        confirm: bool,
    },
    AcceptMaterial {
        revision: u32,
        page: String,
        report: String,
        url: String,
        confirm: bool,
        sha256: String,
        material: survey::Approval,
    },
    Commission {
        scope: director::Scope,
    },
    Direct {
        revision: u32,
        scope: director::Scope,
        assignment: String,
        studies: Vec<director::Proposal>,
    },
    Research {
        revision: u32,
        question: String,
        query: Query,
        #[serde(default)]
        methods: Vec<String>,
        source_ids: Option<Vec<String>>,
        #[serde(default)]
        text_only: bool,
        #[serde(default = "fonts::bundled")]
        font_names: Vec<String>,
        #[serde(default)]
        share_font_names: bool,
    },
    Context {
        id: String,
        #[serde(default)]
        external: bool,
    },
    Continuation {
        study_id: String,
        #[serde(default)]
        external: bool,
    },
    Proof {
        study_id: String,
        layout: Value,
    },
    Compose {
        revision: u32,
        study_id: String,
        title: String,
        concept: String,
        preserve: String,
        behavior: String,
        observations: Vec<Observation>,
        layout: Value,
    },
    Extend {
        revision: u32,
        id: String,
        frame: String,
        layout: Value,
    },
    Picture {
        id: String,
        frame: String,
    },
    Favorite {
        revision: u32,
        id: String,
        value: bool,
    },
    Note {
        revision: u32,
        id: String,
        frame: String,
        text: String,
    },
    RejectAll {
        revision: u32,
        reason: String,
    },
    ReviewPair {
        first: String,
        second: String,
        #[serde(default)]
        external: bool,
    },
    Contrast {
        revision: u32,
        assessment: contrast::Assessment,
    },
    Choose {
        revision: u32,
        id: String,
    },
    Handoff,
    Recheck {
        revision: u32,
        run_id: String,
    },
    Plan {
        revision: u32,
        steps: Value,
    },
    Implement {
        revision: u32,
        board_id: String,
        html: String,
        parent: Option<String>,
    },
    Observe {
        revision: u32,
        run_id: String,
        viewport: String,
        step: usize,
    },
    Diagnose {
        revision: u32,
        run_id: String,
        viewport: String,
        step: Option<usize>,
        sha256: String,
        problem: String,
        effect: String,
        preserve: String,
    },
    Capture {
        run_id: String,
        viewport: String,
        step: Option<usize>,
    },
    Compare {
        run_id: String,
        viewport: String,
        step: Option<usize>,
    },
    Restore {
        revision: u32,
        run_id: String,
        reason: String,
    },
}

fn require(condition: bool, reason: &'static str) -> R<()> {
    if !condition {
        return fail(reason);
    }
    Ok(())
}

fn line(value: &str) -> bool {
    !value.trim().is_empty() && value.len() <= 4096
}

fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

impl Studio {
    fn reconsider(&self) -> Option<&Value> {
        self.history
            .iter()
            .rev()
            .find(|h| h.get("boards").is_some())?
            .get("reason")
    }
    fn study(&self, id: &str) -> R<&Study> {
        self.studies
            .iter()
            .find(|study| study.id == id)
            .ok_or_else(|| "UNKNOWN_STUDY".into())
    }
    fn board(&self, id: &str) -> R<&Board> {
        self.boards
            .iter()
            .find(|board| board.id == id)
            .ok_or_else(|| "UNKNOWN_BOARD".into())
    }
    fn board_mut(&mut self, id: &str) -> R<&mut Board> {
        self.boards
            .iter_mut()
            .find(|board| board.id == id)
            .ok_or_else(|| "UNKNOWN_BOARD".into())
    }
    fn check(&self, revision: u32) -> R<()> {
        require(self.revision == revision, "STALE_STUDIO")
    }
    fn exploring(&self, revision: u32) -> R<()> {
        self.check(revision)?;
        require(self.chosen.is_none(), "DIRECTION_LOCKED")
    }
    fn commit(self, s: &mut Store) -> R<Value> {
        self.commit_frame(s, None)
    }
    fn commit_frame(mut self, s: &mut Store, layout: Option<&Value>) -> R<Value> {
        let prior = self.revision;
        self.revision = prior.checked_add(1).ok_or("REVISION_OVERFLOW")?;
        let doc = serde_json::to_value(&self)?;
        s.save_studio_frame(&self.session_id, prior, &doc, layout)?;
        public(s, doc)
    }
}

pub(super) fn open(p: &Project, sid: &str, brief: &str, mode: Mode, options: &Value) -> R<Value> {
    if brief.trim().is_empty() || brief.len() > 16384 {
        return fail("INVALID_BRIEF");
    }
    let mut store = p.store()?;
    require(store.studio(sid)?.is_none(), "STUDIO_ALREADY_OPEN")?;
    let mut doc = Studio {
        project_id: p.key.clone(),
        session_id: sid.into(),
        revision: 0,
        state: Stage::Research,
        mode,
        brief: brief.to_owned(),
        round: 1,
        surveys: vec![],
        required_materials: vec![],
        explorations: vec![],
        studies: vec![],
        boards: vec![],
        contrasts: vec![],
        chosen: None,
        versions: vec![],
        active_version: None,
        history: vec![],
        options: options.clone(),
    };
    if let Some(kinds) = options.get("required_materials") {
        doc.require_materials(serde_json::from_value(kinds.clone())?)?;
    }
    let site = options
        .get("explore_site")
        .map(|v| v.as_bool().ok_or("PUBLIC_PAGE_REQUIRED"))
        .transpose()?
        .unwrap_or(false);
    if options.get("public_page").is_some() || site {
        let page = text(options, "public_page").map_err(|_| "PUBLIC_PAGE_REQUIRED")?;
        survey::record(p, &mut doc, page, true, site)?;
    }
    doc.commit(&mut store)
}

fn public(s: &Store, mut doc: Value) -> R<Value> {
    if let Some(steps) = doc["options"]["test_plan"]["steps"].as_array() {
        doc["step_count"] = json!(steps.len());
    }
    if let Some(fields) = doc.as_object_mut() {
        fields.remove("options");
    }
    doc["direction_groups"] = json!(contrast::groups(&doc)?);
    doc["view"] = json!("gallery");
    let catalogue = library::registered(s)?;
    doc["library_revision"] = json!(catalogue.len());
    // Public leads have no permissions. Compute this for the local UI at
    // read time so imports and holdouts also affect already open studies.
    if let Some(required) = doc["required_materials"]
        .as_array()
        .filter(|v| !v.is_empty())
    {
        let available = visible(&catalogue, s.project_id())
            .into_iter()
            .filter(|source| source.eligible(false))
            .filter_map(|source| source.material.as_ref().map(|m| json!(m.kind)))
            .collect::<Vec<_>>();
        doc["missing_materials"] = json!(
            required
                .iter()
                .filter(|kind| !available.contains(kind))
                .collect::<Vec<_>>()
        );
    }
    Ok(doc)
}

pub(super) fn workspace(s: &Store, sid: &str) -> R<Value> {
    let Some(value) = s.studio(sid)? else {
        return Ok(Value::Null);
    };
    let mut doc: Studio = serde_json::from_value(value)?;
    require(
        doc.session_id == sid && doc.project_id == s.project_id(),
        "STUDIO_SCOPE",
    )?;
    build::refresh(s, &mut doc)?;
    public(s, serde_json::to_value(doc)?)
}

pub(super) fn allow_preview(s: &Store, sid: &str, run: &str) -> R<()> {
    if let Some(value) = s.studio(sid)? {
        let doc: Studio = serde_json::from_value(value)?;
        require(
            doc.active_version.as_deref() == Some(run),
            "VERSION_NOT_ACTIVE",
        )?;
        let b = doc.board(doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")?)?;
        gallery::validate_study(s, doc.study(&b.study_id)?)?;
    }
    Ok(())
}

pub(super) fn dispatch(p: &Project, sid: &str, cmd: &Value) -> R<Value> {
    let mut s = p.store()?;
    let mut doc: Studio = serde_json::from_value(s.studio(sid)?.ok_or("STUDIO_NOT_OPEN")?)?;
    build::refresh(&s, &mut doc)?;
    require(
        doc.session_id == sid && doc.project_id == p.key,
        "STUDIO_SCOPE",
    )?;
    let action = serde_json::from_value(cmd.clone())?;
    if doc.explorations.last().is_some_and(explore::Run::running) {
        require(
            matches!(
                action,
                Command::Get | Command::StopExploration { .. } | Command::Picture { .. }
            ),
            "EXPLORATION_RUNNING",
        )?;
    }
    match action {
        Command::Get => public(&s, serde_json::to_value(doc)?),
        Command::Explore(request) => explore::execute(p, s, doc, request),
        Command::StopExploration { id } => explore::stop(p, &mut s, doc, &id),
        Command::Survey {
            revision,
            page,
            confirm,
            explore_site,
            required_materials,
        } => {
            doc.check(revision)?;
            doc.require_materials(required_materials)?;
            survey::record(p, &mut doc, &page, confirm, explore_site)?;
            doc.commit(&mut s)
        }
        Command::InspectMaterial {
            revision,
            page,
            report,
            url,
            confirm,
        } => {
            doc.check(revision)?;
            let bytes = survey::image(p, &doc, &page, &report, &url, confirm, None)?;
            library::preview_material(bytes)
        }
        Command::AcceptMaterial {
            revision,
            page,
            report,
            url,
            confirm,
            sha256,
            material,
        } => {
            doc.check(revision)?;
            let source = material.source(&p.key, &page, &report, &url, &sha256)?;
            let bytes = survey::image(
                p,
                &doc,
                &page,
                &report,
                &url,
                confirm,
                Some(material.kind()),
            )?;
            require(digest(&bytes) == sha256, "MATERIAL_CHANGED")?;
            library::save_material(&mut s, source, bytes)?;
            doc.commit(&mut s)
        }
        Command::Commission { scope } => director::packet(&s, &doc, &scope),
        Command::Direct {
            revision,
            scope,
            assignment,
            studies,
        } => {
            doc.exploring(revision)?;
            director::assign(&s, &mut doc, &scope, &assignment, studies)?;
            doc.commit(&mut s)
        }
        Command::Research {
            revision,
            question,
            query,
            methods,
            source_ids,
            text_only,
            font_names,
            share_font_names,
        } => {
            doc.exploring(revision)?;
            require(line(&question), "INVALID_QUESTION")?;
            methods::resolve(&methods)?;
            fonts::site_names(&s, &font_names, false)?;
            let mut sources = library::pick(&s, &query, source_ids)?;
            doc.include_materials(&s, &mut sources, library::Audience::Local, text_only)?;
            require(
                !doc.studies.iter().any(|e| {
                    e.question == question.trim()
                        && e.query == query
                        && e.methods == methods
                        && e.sources == sources
                        && e.text_only == text_only
                        && e.font_names == font_names
                }),
                "DUPLICATE_STUDY",
            )?;
            doc.studies.push(Study {
                id: new_id(),
                question: question.trim().to_owned(),
                intent: None,
                query,
                sources,
                methods,
                text_only,
                font_names,
                share_font_names,
            });
            doc.commit(&mut s)
        }
        Command::Context { id, external } => {
            require(doc.chosen.is_none(), "DIRECTION_LOCKED")?;
            let study = doc.study(&id)?;
            library::check(&s, &study.sources, external.into())?;
            let site_fonts =
                fonts::site_names(&s, &study.font_names, external && !study.share_font_names)?;
            let images = if study.text_only {
                vec![]
            } else {
                library::attachments(&s, &study.sources)?
            };
            let mut context = json!({"study_id":id,"mode":doc.mode,"brief":doc.brief,"question":study.question,
                "delivery":"prepared_local","text_only":study.text_only,"references":study.sources,"attachments":images,"query":study.query,
                "methods":methods::resolve(&study.methods)?, "required_materials":doc.required_materials,
                "fonts":study.font_names,"site_fonts":site_fonts,
                "reconsider":if external {None} else {doc.reconsider()},
                "instructions":include_str!("../../../prompts/board.md")});
            if let Some(intent) = &study.intent {
                context["intent"] = json!(intent);
            }
            Ok(context)
        }
        Command::ReviewPair {
            first,
            second,
            external,
        } => contrast::packet(&s, &doc, &first, &second, external.into()),
        Command::Contrast {
            revision,
            assessment,
        } => {
            doc.exploring(revision)?;
            contrast::record(&s, &mut doc, assessment)?;
            doc.commit(&mut s)
        }
        action @ (Command::Plan { .. }
        | Command::Observe { .. }
        | Command::Recheck { .. }
        | Command::Implement { .. }
        | Command::Diagnose { .. }
        | Command::Capture { .. }
        | Command::Compare { .. }
        | Command::Restore { .. }) => build::handle(p, s, doc, action),
        action => gallery::handle(&mut s, doc, action),
    }
}
