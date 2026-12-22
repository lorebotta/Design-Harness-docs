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

mod atelier;
mod build;
mod explore;
mod gallery;
mod recovery;
mod survey;

#[derive(Serialize, Deserialize)]
struct Study {
    id: String,
    question: String,
    query: Query,
    sources: Vec<Selection>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    intent: Option<Value>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    atelier: Option<atelier::State>,
    #[serde(default)]
    explorations: Vec<explore::Run>,
    studies: Vec<Study>,
    boards: Vec<Board>,
    #[serde(default)]
    contrasts: Vec<Value>,
    chosen: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    selected_by: Option<Actor>,
    #[serde(default)]
    history: Vec<Value>,
    #[serde(default)]
    versions: Vec<build::Version>,
    active_version: Option<String>,
    options: Value,
    /// Written by an earlier version and no longer read: kept as it was.
    #[serde(flatten)]
    older: serde_json::Map<String, Value>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Actor {
    User,
    System,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    Get,
    Propose(atelier::Order),
    /// The person lets the harness decide between the proposals.
    Delegate(atelier::Order),
    /// Build the chosen page, or change the finished one as asked in `note`.
    Realize(atelier::Order),
    StopExploration {
        id: String,
    },
    /// The files of one saved version, for the isolated preview.
    Site {
        run_id: String,
    },
    /// Write the finished site to a new folder on this computer.
    Deliver {
        revision: u32,
        #[serde(default)]
        path: Option<PathBuf>,
        confirm: bool,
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
    Choose {
        revision: u32,
        id: String,
    },
    RejectAll {
        revision: u32,
        reason: String,
    },
    Recheck {
        revision: u32,
        run_id: String,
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
    fn commit(mut self, s: &mut Store) -> R<Value> {
        let doc = self.save_frame(s, None)?;
        public(s, doc)
    }
    fn save_frame(&mut self, s: &mut Store, layout: Option<&Value>) -> R<Value> {
        let prior = self.revision;
        self.revision = prior.checked_add(1).ok_or("REVISION_OVERFLOW")?;
        let doc = serde_json::to_value(&self)?;
        s.save_studio_frame(&self.session_id, prior, &doc, layout)?;
        Ok(doc)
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
        atelier: None,
        explorations: vec![],
        studies: vec![],
        boards: vec![],
        contrasts: vec![],
        chosen: None,
        selected_by: None,
        versions: vec![],
        active_version: None,
        history: vec![],
        options: options.clone(),
        older: Default::default(),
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
        for private in [
            "options",
            "delegation",
            "delegation_attempt",
            "delegation_reserved_seconds",
        ] {
            fields.remove(private);
        }
    }
    // Reduced-motion shots of earlier versions are not part of the normal view.
    if let Some(versions) = doc["versions"].as_array_mut() {
        for version in versions {
            if let Some(checkpoints) = version["checkpoints"].as_array_mut() {
                checkpoints.retain(|c| c["reduced_motion"] != true);
                for c in checkpoints {
                    if let Some(fields) = c.as_object_mut() {
                        fields.remove("continuity");
                    }
                }
            }
        }
    }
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

fn stored(s: &Store, sid: &str) -> R<Option<Studio>> {
    let Some(value) = s.studio(sid)? else {
        return Ok(None);
    };
    let doc: Studio = serde_json::from_value(value)?;
    require(
        doc.session_id == sid && doc.project_id == s.project_id(),
        "STUDIO_SCOPE",
    )?;
    Ok(Some(doc))
}

fn view(s: &Store, mut doc: Studio) -> R<Value> {
    build::refresh(s, &mut doc)?;
    public(s, serde_json::to_value(doc)?)
}

pub(super) fn workspace(s: &Store, sid: &str) -> R<Value> {
    match stored(s, sid)? {
        None => Ok(Value::Null),
        Some(doc) => view(s, doc),
    }
}

// Reopening an existing session may settle a lost owner but never starts work.
pub(super) fn reopen_workspace(p: &Project, s: &mut Store, sid: &str) -> R<(Value, bool)> {
    let Some(mut doc) = stored(s, sid)? else {
        return Ok((Value::Null, false));
    };
    let notice = explore::recover(p, s, &mut doc)?;
    let strict_no_network = doc.options["no_network"] == true;
    let mut out = view(s, doc)?;
    if let Some(reason) = notice {
        out["recovery_notice"] = json!(reason);
    }
    Ok((out, strict_no_network))
}

fn decode_command(cmd: &Value) -> R<Command> {
    Ok(serde_json::from_value(cmd.clone())?)
}

pub(super) fn dispatch(p: &Project, sid: &str, cmd: &Value) -> R<Value> {
    let mut s = p.store()?;
    let mut doc = stored(&s, sid)?.ok_or("STUDIO_NOT_OPEN")?;
    let notice = explore::recover(p, &mut s, &mut doc)?;
    build::refresh(&s, &mut doc)?;
    let action = decode_command(cmd)?;
    if let Some(reason) = notice {
        match action {
            Command::Get => {
                let mut out = public(&s, serde_json::to_value(doc)?)?;
                out["recovery_notice"] = json!(reason);
                return Ok(out);
            }
            Command::Picture { .. }
            | Command::StopExploration { .. }
            | Command::Compare { .. }
            | Command::Capture { .. } => (),
            _ => return fail(reason),
        }
    }
    if doc.explorations.last().is_some_and(explore::Run::running) {
        require(
            matches!(
                action,
                Command::Get | Command::StopExploration { .. } | Command::Picture { .. }
            ) || (notice.is_some()
                && matches!(action, Command::Capture { .. } | Command::Compare { .. })),
            "EXPLORATION_RUNNING",
        )?;
    }
    match action {
        Command::Get => public(&s, serde_json::to_value(doc)?),
        Command::Propose(order) => atelier::propose(p, s, doc, order),
        Command::Delegate(order) => atelier::delegate(p, s, doc, order),
        Command::Realize(order) => atelier::realize(p, s, doc, order),
        Command::StopExploration { id } => explore::stop(p, &mut s, doc, &id),
        Command::Site { run_id } => atelier::open(&s, &doc, &run_id),
        Command::Deliver {
            revision,
            path,
            confirm,
        } => {
            doc.check(revision)?;
            require(confirm, "CONFIRM_REQUIRED")?;
            atelier::deliver(p, &s, &doc, path)
        }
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
        action @ (Command::Recheck { .. }
        | Command::Capture { .. }
        | Command::Compare { .. }
        | Command::Restore { .. }) => build::handle(p, s, doc, action),
        action => gallery::handle(&mut s, doc, action),
    }
}
