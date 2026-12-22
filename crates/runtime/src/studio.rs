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
mod bundle;
mod continuity;
mod contrast;
mod cpu;
pub(super) mod delegation;
mod director;
mod explore;
mod frames;
mod gallery;
mod qwen;
mod recovery;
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    atelier: Option<atelier::State>,
    #[serde(default)]
    explorations: Vec<explore::Run>,
    studies: Vec<Study>,
    boards: Vec<Board>,
    #[serde(default)]
    contrasts: Vec<contrast::Assessment>,
    chosen: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    selected_by: Option<delegation::Actor>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    delegation: Option<delegation::Grant>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    delegation_attempt: Option<delegation::Attempt>,
    #[serde(default, skip_serializing_if = "delegation::no_reservation")]
    delegation_reserved_seconds: u64,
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
    ArmDelegation {
        revision: u32,
        confirm: bool,
        drafts: Vec<delegation::DraftPin>,
    },
    RevokeDelegation {
        revision: u32,
    },
    DevelopDelegated {
        revision: u32,
        drafts: Vec<delegation::Draft>,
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
    PlanLocal {
        revision: u32,
        round: u32,
        board_id: String,
        steps: Value,
        confirm: bool,
    },
    Implement {
        revision: u32,
        board_id: String,
        html: String,
        #[serde(default)]
        styles: Option<String>,
        parent: Option<String>,
    },
    ContinuityPlan {
        revision: u32,
        frame: continuity::Frame,
        interaction_step: usize,
        return_step: usize,
    },
    ContinuityEvidence {
        run_id: String,
        #[serde(default, deserialize_with = "continuity::explicit_request")]
        after_action: Option<continuity::ReachedRequest>,
    },
    Observe {
        revision: u32,
        run_id: String,
        viewport: String,
        step: usize,
        #[serde(default)]
        reduced_motion: bool,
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
    ExportBundle {
        revision: u32,
        run_id: String,
        path: PathBuf,
        confirm: bool,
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
        let doc = self.save_frame(s, layout)?;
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
        delegation: None,
        delegation_attempt: None,
        delegation_reserved_seconds: 0,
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
    let local_plan_start = build::local_plan_start(&doc);
    if let Some(fields) = doc.as_object_mut() {
        fields.remove("options");
        fields.insert("local_plan_start".into(), json!(local_plan_start));
        fields.remove("delegation_reserved_seconds");
        let attempt = fields
            .remove("delegation_attempt")
            .filter(|a| a.get("round") == fields.get("round"));
        let attempted = attempt.is_some();
        let reason = attempt
            .as_ref()
            .and_then(|a| a.get("reason"))
            .cloned()
            .unwrap_or(Value::Null);
        fields.insert("delegation_attempted".into(), json!(attempted));
        fields.insert("delegation_reason".into(), reason);
        let armed = fields.remove("delegation").is_some_and(|grant| {
            !attempted
                && grant.get("armed_revision") == fields.get("revision")
                && grant.get("round") == fields.get("round")
        });
        fields.insert("delegation_armed".into(), json!(armed));
    }
    // The existing gallery's one checkpoint per step remains the normal-shot
    // view. Reduced shots are private to the continuity evidence API.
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

pub(super) const BUNDLE_EXPORT_SUPPORTED: bool = cfg!(target_os = "linux");
const EXPORT_CONFIRM_REQUIRED: &str = "STUDIO_EXPORT_CONFIRM_REQUIRED";
const EXPORT_PLATFORM_NOT_QUALIFIED: &str = "STUDIO_EXPORT_PLATFORM_NOT_QUALIFIED";

fn decode_command(cmd: &Value) -> R<Command> {
    Ok(serde_json::from_value(cmd.clone())?)
}

pub(super) fn preflight_bundle_export(
    cmd: &Value,
    bundle_export_supported: bool,
    check_ids: impl FnOnce() -> R<()>,
) -> R<()> {
    // Classify with the same decoder as dispatch, not a separate check of the JSON shape.
    if !bundle_export_supported && let Command::ExportBundle { confirm, .. } = decode_command(cmd)?
    {
        check_ids()?;
        require(confirm, EXPORT_CONFIRM_REQUIRED)?;
        return fail(EXPORT_PLATFORM_NOT_QUALIFIED);
    }
    Ok(())
}

pub(super) fn dispatch(p: &Project, sid: &str, cmd: &Value) -> R<Value> {
    let mut s = p.store()?;
    let mut doc = stored(&s, sid)?.ok_or("STUDIO_NOT_OPEN")?;
    if cmd.get("action").and_then(Value::as_str) == Some("plan_local") {
        // Unlike ordinary dispatch, do not reconcile old activity while saving
        // this plan. A non-settled context is a refusal, not an instruction to recover.
        return build::handle(p, s, doc, decode_command(cmd)?);
    }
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
            | Command::ContinuityEvidence { .. }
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
                && matches!(
                    action,
                    Command::Capture { .. }
                        | Command::Compare { .. }
                        | Command::ContinuityEvidence { .. }
                )),
            "EXPLORATION_RUNNING",
        )?;
    }
    match action {
        Command::Get => public(&s, serde_json::to_value(doc)?),
        Command::Explore(request) => explore::execute(p, s, doc, request),
        Command::Propose(order) => atelier::propose(p, s, doc, order),
        Command::Delegate(order) => atelier::delegate(p, s, doc, order),
        Command::Realize(order) => atelier::realize(p, s, doc, order),
        Command::ArmDelegation {
            revision,
            confirm,
            drafts,
        } => delegation::arm(&mut s, doc, revision, confirm, drafts),
        Command::RevokeDelegation { revision } => delegation::revoke(&mut s, doc, revision),
        Command::DevelopDelegated { revision, drafts } => {
            delegation::develop(p, s, doc, revision, drafts)
        }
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
        Command::ContinuityPlan {
            revision,
            frame,
            interaction_step,
            return_step,
        } => {
            doc.check(revision)?;
            continuity::plan(&mut doc, frame, interaction_step, return_step)?;
            doc.commit(&mut s)
        }
        Command::ContinuityEvidence {
            run_id,
            after_action,
        } => match after_action {
            Some(requested) => Ok(continuity::requested_pair(&s, &doc, &run_id, &requested)),
            None => continuity::read(&s, &doc, &run_id),
        },
        action @ (Command::Plan { .. }
        | Command::Observe { .. }
        | Command::Recheck { .. }
        | Command::Implement { .. }
        | Command::Diagnose { .. }
        | Command::Capture { .. }
        | Command::Compare { .. }
        | Command::Restore { .. }
        | Command::ExportBundle { .. }) => build::handle(p, s, doc, action),
        action => gallery::handle(&mut s, doc, action),
    }
}
