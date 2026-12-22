use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};

pub(super) fn validate_study(s: &Store, study: &Study) -> R<()> {
    library::check(s, &study.sources)?;
    for item in &study.sources {
        library::bytes(s, &item.id, &item.sha256)?;
    }
    Ok(())
}

pub(super) fn picture(s: &Store, visual: &Visual) -> R<Value> {
    let bytes = s.read_blob(&visual.sha256)?;
    let mut reply = json!(visual);
    reply["png"] = json!(STANDARD.encode(bytes));
    Ok(reply)
}

pub(super) fn handle(s: &mut Store, mut doc: Studio, action: Command) -> R<Value> {
    match action {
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
            choose(s, &mut doc, id, Actor::User)?;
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
            doc.history.push(json!({"round":doc.round,"reason":reason,"studies":doc.studies,"boards":doc.boards,"contrasts":doc.contrasts,"chosen":doc.chosen,"selected_by":doc.selected_by,"versions":doc.versions,"active_version":doc.active_version}));
            doc.versions.clear();
            doc.active_version = None;
            doc.boards.clear();
            doc.contrasts.clear();
            doc.studies.clear();
            doc.chosen = None;
            doc.selected_by = None;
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
        _ => return fail("UNKNOWN_STUDIO_ACTION"),
    }
    doc.commit(s)
}

pub(super) fn choose(s: &Store, doc: &mut Studio, id: String, by: Actor) -> R<()> {
    let b = doc.board(&id)?;
    // Boards drawn by an earlier version stay in the archive; nothing can build them.
    require(b.layouts.contains_key("page"), "PAGE_PROPOSAL_REQUIRED")?;
    require(
        ["desktop", "mobile"]
            .iter()
            .all(|key| b.frames.contains_key(*key)),
        "FINALIST_INCOMPLETE",
    )?;
    validate_study(s, doc.study(&b.study_id)?)?;
    for hash in b.layouts.values() {
        s.studio_layout(hash)?;
    }
    for visual in b.frames.values() {
        s.read_blob(&visual.sha256)?;
    }
    doc.chosen = Some(id);
    doc.selected_by = Some(by);
    doc.state = Stage::Selected;
    Ok(())
}
