use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use design_harness_design::sources::Role;
use std::collections::BTreeSet;

const VIEWS: [&str; 4] = ["desktop", "mobile", "interior", "interaction"];

pub(super) fn validate_study(s: &Store, study: &Study) -> R<()> {
    library::check(s, &study.sources, library::Audience::Local)?;
    for item in &study.sources {
        library::bytes(s, &item.id, &item.sha256)?;
    }
    Ok(())
}

fn raster(s: &Store, study: &Study, layout: &Value) -> R<Vec<u8>> {
    validate_study(s, study)?;
    let mut files = BTreeMap::new();
    for layer in layout["layers"].as_array().ok_or("LAYERS_REQUIRED")? {
        match layer["type"].as_str() {
            Some("image") => {
                require(!study.text_only, "TEXT_ONLY_STUDY")?;
                let name = text(layer, "file")?;
                let mut matching = study
                    .sources
                    .iter()
                    .filter(|v| v.role == Role::Asset && v.image_id == name);
                let asset = matching.next().ok_or("ASSET_NOT_AUTHORIZED")?;
                require(matching.next().is_none(), "AMBIGUOUS_ASSET")?;
                if asset.material.as_ref().is_some_and(|m| !m.modify) {
                    let inside = |pos: &str, size: &str| {
                        layer[pos]
                            .as_u64()
                            .zip(layer[size].as_u64())
                            .and_then(|(start, length)| start.checked_add(length))
                            .zip(layout[size].as_u64())
                            .is_some_and(|(end, limit)| end <= limit)
                    };
                    require(
                        layer["fit"] == "contain" && inside("x", "width") && inside("y", "height"),
                        "MATERIAL_MUST_BE_WHOLE",
                    )?;
                }
                files.insert(name.to_owned(), s.read_blob(&asset.sha256)?);
            }
            Some("text") => {
                let name = text(layer, "font")?;
                study.check_font(name)?;
                if !files.contains_key(name) {
                    files.insert(name.into(), fonts::load(s, name, false)?);
                }
            }
            _ => {}
        }
    }
    board_render::render(layout, &files)
}

fn verified(s: &Store, doc: &Studio, study: &Study, layout: &Value, entry: bool) -> R<Vec<u8>> {
    if entry {
        doc.check_layout(study, layout)?;
    }
    let pixels = raster(s, study, layout)?;
    // A reference can be loaded but completely painted over. Compare the
    // composite against a second render omitting that kind of asset.
    if entry {
        for kind in &doc.required_materials {
            let mut without = layout.clone();
            let layers = without["layers"].as_array_mut().ok_or("LAYERS_REQUIRED")?;
            layers.retain(|l| {
                l["type"] != "image"
                    || !study.sources.iter().any(|a| {
                        a.material.as_ref().is_some_and(|m| &m.kind == kind)
                            && l["file"] == a.image_id
                    })
            });
            if layers.is_empty() {
                layers.push(
                    json!({"type":"rect","x":0,"y":0,"width":1,"height":1,"fill":"#00000000"}),
                );
            }
            require(
                raster(s, study, &without)? != pixels,
                "MATERIAL_NOT_VISIBLE",
            )?;
        }
    }
    // A non-editable image must look the same if painted last. Test the actual
    // composite so that transparent pixels and empty contain margins stay usable.
    // At most one extra render for each selected protected file (four sources).
    let layers = layout["layers"].as_array().ok_or("LAYERS_REQUIRED")?;
    for asset in study
        .sources
        .iter()
        .filter(|a| a.material.as_ref().is_some_and(|m| !m.modify))
    {
        let is_asset = |l: &&Value| l["type"] == "image" && l["file"] == asset.image_id;
        if !layers
            .iter()
            .take(layers.len().saturating_sub(1))
            .any(|l| is_asset(&l))
        {
            continue;
        }
        let mut top = layout.clone();
        let (mut front, mut back): (Vec<_>, Vec<_>) = layers.iter().partition(is_asset);
        back.extend(front.drain(..).rev());
        top["layers"] = json!(back);
        require(raster(s, study, &top)? == pixels, "MATERIAL_MUST_BE_WHOLE")?;
    }
    Ok(pixels)
}

fn render(s: &Store, doc: &Studio, study: &Study, layout: &Value, entry: bool) -> R<Visual> {
    let pixels = verified(s, doc, study, layout, entry)?;
    Ok(s.studio_png(&pixels)?)
}

// Ignore pigment changes when comparing compositions. This rejects literal
// recoloring only. Judgment of actual diversity remains a separate task.
fn composition(mut layout: Value) -> R<String> {
    for layer in layout["layers"].as_array_mut().ok_or("LAYERS_REQUIRED")? {
        layer.as_object_mut().ok_or("INVALID_LAYER")?.remove("fill");
    }
    Ok(digest(&serde_json::to_vec(&layout)?))
}

pub(super) fn picture(s: &Store, visual: &Visual) -> R<Value> {
    let bytes = s.read_blob(&visual.sha256)?;
    let mut reply = json!(visual);
    reply["png"] = json!(STANDARD.encode(bytes));
    Ok(reply)
}

pub(super) fn handoff(s: &Store, doc: &Studio) -> R<Value> {
    let board = doc.board(doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")?)?;
    let study = doc.study(&board.study_id)?;
    validate_study(s, study)?;
    let mut layouts = serde_json::Map::new();
    for (view, hash) in &board.layouts {
        layouts.insert(view.clone(), s.studio_layout(hash)?);
    }
    let mut frames = serde_json::Map::new();
    for (view, visual) in &board.frames {
        frames.insert(view.clone(), picture(s, visual)?);
    }
    let mut assets = vec![];
    for asset in study
        .sources
        .iter()
        .filter(|v| !study.text_only && v.role == Role::Asset)
    {
        assets.push(
            json!({"name":asset.image_id,"sha256":asset.sha256,"limits":asset.limits,
            "material":asset.material,"png":STANDARD.encode(s.read_blob(&asset.sha256)?)}),
        );
    }
    Ok(
        json!({"brief":doc.brief,"mode":doc.mode,"board":board,"frames":frames,"layouts":layouts,"assets":assets,
        "test_plan":doc.options.get("test_plan"),"required_materials":doc.required_materials,
        "site_fonts":fonts::site_names(s, &study.font_names, false)?,
        "previous":build::previous(s,doc)?,
        "methods":methods::resolve(&study.methods)?,"delivery":"prepared_local","revision":doc.revision,
        "instructions":"Sviluppa una sola versione della tavola selezionata. Conserva le relazioni descritte e i materiali autorizzati. Verifica gli stati e il percorso concordati. Segnala ciò che resta incerto."}),
    )
}

pub(super) fn handle(s: &mut Store, mut doc: Studio, action: Command) -> R<Value> {
    match action {
        Command::Continuation { study_id, external } => {
            require(doc.chosen.is_none(), "DIRECTION_LOCKED")?;
            let study = doc.study(&study_id)?;
            library::check(s, &study.sources, external.into())?;
            fonts::site_names(s, &study.font_names, external && !study.share_font_names)?;
            validate_study(s, study)?;
            let board = doc
                .boards
                .iter()
                .find(|board| board.study_id == study_id)
                .ok_or("DESKTOP_REQUIRED")?;
            let layout = s.studio_layout(board.layouts.get("desktop").ok_or("MISSING_LAYOUT")?)?;
            let preview = picture(s, board.frames.get("desktop").ok_or("DESKTOP_REQUIRED")?)?;
            return Ok(
                json!({"id":board.id,"title":board.title,"concept":board.concept,"preserve":board.preserve,
                "behavior":board.behavior,"preview":preview,"layout":layout}),
            );
        }
        Command::Proof { study_id, layout } => {
            require(doc.chosen.is_none(), "DIRECTION_LOCKED")?;
            let png = verified(s, &doc, doc.study(&study_id)?, &layout, false)?;
            return Ok(json!({"sha256":digest(&png),"png":STANDARD.encode(png)}));
        }
        Command::Compose {
            revision,
            study_id,
            title,
            concept,
            preserve,
            behavior,
            observations,
            layout,
        } => {
            doc.exploring(revision)?;
            let study = doc.study(&study_id)?;
            require(
                [&title, &concept, &preserve, &behavior]
                    .iter()
                    .all(|v| line(v)),
                "INVALID_DIRECTION",
            )?;
            require(
                !doc.boards
                    .iter()
                    .any(|b| b.study_id == study_id || b.concept.trim() == concept.trim()),
                "DISTINCT_STUDY_REQUIRED",
            )?;
            let mut observed = BTreeSet::new();
            for item in &observations {
                require(
                    line(&item.detail)
                        && line(&item.decision)
                        && observed.insert(&item.id)
                        && study.sources.iter().any(|v| v.id == item.id),
                    "INVALID_OBSERVATION",
                )?;
            }
            require(
                study.sources.iter().all(|item| observed.contains(&item.id)),
                "SOURCE_DECISION_REQUIRED",
            )?;
            let visual = render(s, &doc, study, &layout, true)?;
            require(
                !doc.boards
                    .iter()
                    .any(|b| b.frames.get("desktop") == Some(&visual)),
                "DUPLICATE_BOARD",
            )?;
            let composition = composition(layout.clone())?;
            require(
                !doc.boards.iter().any(|b| b.composition == composition),
                "COLOR_VARIANT_ONLY",
            )?;
            let id = new_id();
            if let Some(run) = doc.explorations.last_mut().filter(|r| r.running()) {
                run.attach_frame(&id, "desktop", &visual.sha256)?;
            }
            doc.boards.push(Board {
                composition,
                id,
                study_id,
                title,
                concept,
                preserve,
                behavior,
                observations,
                frames: BTreeMap::from([("desktop".into(), visual)]),
                layouts: BTreeMap::from([(
                    "desktop".into(),
                    digest(&serde_json::to_vec(&layout)?),
                )]),
                favorite: false,
                notes: vec![],
            });
            doc.state = Stage::Gallery;
            return doc.commit_frame(s, Some(&layout));
        }
        Command::Extend {
            revision,
            id,
            frame,
            layout,
        } => {
            doc.exploring(revision)?;
            require(VIEWS[1..].contains(&frame.as_str()), "UNKNOWN_FRAME")?;
            let board = doc.board(&id)?;
            require(!board.frames.contains_key(&frame), "FRAME_ALREADY_EXISTS")?;
            let visual = render(
                s,
                &doc,
                doc.study(&board.study_id)?,
                &layout,
                frame == "mobile",
            )?;
            require(
                !board.frames.values().any(|v| v == &visual),
                "DUPLICATE_FRAME",
            )?;
            if frame == "mobile" {
                require(
                    visual.width < board.frames.get("desktop").ok_or("DESKTOP_REQUIRED")?.width,
                    "MOBILE_WIDTH_REQUIRED",
                )?;
            }
            if let Some(run) = doc.explorations.last_mut().filter(|r| r.running()) {
                run.attach_frame(&id, &frame, &visual.sha256)?;
            }
            let board = doc.board_mut(&id)?;
            board
                .layouts
                .insert(frame.clone(), digest(&serde_json::to_vec(&layout)?));
            board.frames.insert(frame, visual);
            return doc.commit_frame(s, Some(&layout));
        }
        Command::Picture { id, frame } => {
            if id == "site" {
                let seen = doc.atelier.as_ref().and_then(|a| a.seen(&frame));
                return picture(s, seen.ok_or("UNKNOWN_FRAME")?);
            }
            let Ok(board) = doc.board(&id) else {
                // A refused series stays visible beside the reason it was refused.
                let old = doc
                    .history
                    .iter()
                    .flat_map(|h| h["boards"].as_array().into_iter().flatten())
                    .find(|b| b["id"] == id.as_str())
                    .ok_or("UNKNOWN_BOARD")?;
                require(old["frames"][&frame].is_object(), "UNKNOWN_FRAME")?;
                return picture(s, &serde_json::from_value(old["frames"][&frame].clone())?);
            };
            validate_study(s, doc.study(&board.study_id)?)?;
            return picture(s, board.frames.get(&frame).ok_or("UNKNOWN_FRAME")?);
        }
        Command::Favorite {
            revision,
            id,
            value,
        } => {
            doc.check(revision)?;
            doc.board_mut(&id)?.favorite = value;
        }
        Command::Note {
            revision,
            id,
            frame,
            text,
        } => {
            doc.check(revision)?;
            let b = doc.board_mut(&id)?;
            require(b.frames.contains_key(&frame) && line(&text), "INVALID_NOTE")?;
            b.notes.push(Note { frame, text });
        }
        Command::Choose { revision, id } => {
            doc.exploring(revision)?;
            choose(s, &mut doc, id, delegation::Actor::User)?;
        }
        Command::RejectAll { revision, reason } => {
            doc.check(revision)?;
            require(
                line(&reason) && !doc.boards.is_empty(),
                "REJECTION_REASON_AND_BOARDS_REQUIRED",
            )?;
            require(
                !s.runs(&doc.session_id)?
                    .iter()
                    .any(|r| r.state == design_harness_core::RunState::Running),
                "CHECKS_IN_PROGRESS",
            )?;
            doc.history.push(json!({"round":doc.round,"reason":reason,"studies":doc.studies,"boards":doc.boards,"contrasts":doc.contrasts,"chosen":doc.chosen,"selected_by":doc.selected_by,"delegation_attempted":doc.delegation_attempt.is_some(),"versions":doc.versions,"active_version":doc.active_version}));
            doc.versions.clear();
            doc.active_version = None;
            doc.boards.clear();
            doc.contrasts.clear();
            doc.studies.clear();
            doc.chosen = None;
            doc.selected_by = None;
            doc.delegation = None;
            doc.delegation_attempt = None;
            // A rejected series must not seed the next implementation's
            // verification. Earlier versions retain their bound run config.
            if let Some(options) = doc.options.as_object_mut() {
                options.remove("test_plan");
            }
            if let Some(state) = &mut doc.atelier {
                state.reject();
            }
            doc.round += 1;
            doc.state = Stage::Research;
        }
        Command::Handoff => return handoff(s, &doc),
        _ => return fail("UNKNOWN_STUDIO_ACTION"),
    }
    doc.commit(s)
}

pub(super) fn choose(s: &Store, doc: &mut Studio, id: String, by: delegation::Actor) -> R<()> {
    let b = doc.board(&id)?;
    let study = doc.study(&b.study_id)?;
    require(
        b.layouts.contains_key("page")
            || contrast::groups(&serde_json::to_value(&doc)?)?.len() >= 2
            || study.sources.iter().any(|v| v.role == Role::ApprovedMockup),
        "MORE_DIRECTIONS_REQUIRED",
    )?;
    // A real page already shows both widths; drawn boards need every view.
    let needed = if b.layouts.contains_key("page") {
        &VIEWS[..2]
    } else {
        &VIEWS[..]
    };
    require(
        needed.iter().all(|key| b.frames.contains_key(*key)),
        "FINALIST_INCOMPLETE",
    )?;
    validate_study(s, study)?;
    for hash in b.layouts.values() {
        s.studio_layout(hash)?;
    }
    for visual in b.frames.values() {
        s.read_blob(&visual.sha256)?;
    }
    doc.chosen = Some(id);
    doc.selected_by = Some(by);
    doc.delegation = None;
    doc.state = Stage::Selected;
    Ok(())
}
