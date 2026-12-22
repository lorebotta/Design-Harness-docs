//! One order given to the person's AI: reserved before it starts, one owner at
//! a time, stoppable, and settled exactly once.
use super::*;
use design_harness_core::{Limits, Usage};
use std::time::Instant;

const CLIENT: &str = "client";
/// Assumed for an earlier call whose client never reported its usage.
const UNREPORTED_TOKENS: u64 = 65536;

/// The caps the person accepted. Earlier engines stored more: it stays as it was.
#[derive(Serialize, Deserialize)]
pub(super) struct Request {
    #[serde(default)]
    engine: String,
    max_calls: u32,
    max_seconds: u32,
    #[serde(flatten)]
    older: serde_json::Map<String, Value>,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Run {
    id: String,
    status: String,
    request: Request,
    receipts: Vec<Value>,
    elapsed_seconds: u64,
    // Quota held when the actual duration is unknown; never present it as time measured.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    reserved_seconds: Option<u64>,
    reason: Option<String>,
    /// What is happening now, for the person who waits.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    step: Option<String>,
    // Legacy profiles have no ownership marker: do not infer a process died.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    lease_version: Option<u8>,
}
impl Run {
    pub(super) fn running(&self) -> bool {
        self.status == "running"
    }

    pub(super) fn stage(&mut self, step: &str) -> R<()> {
        self.step = Some(step.into());
        Ok(())
    }
    pub(super) fn reserve(&mut self, receipt: Value) -> usize {
        self.receipts.push(receipt);
        self.receipts.len() - 1
    }
    pub(super) fn receipt(&mut self, at: usize) -> R<&mut Value> {
        self.receipts
            .get_mut(at)
            .ok_or_else(|| "MISSING_RESERVATION".into())
    }
    /// Tokens the client reported for each call that reached it.
    pub(super) fn spent(&self) -> impl Iterator<Item = u64> {
        self.receipts
            .iter()
            .map(|r| r["tokens"].as_u64().unwrap_or(0))
    }
    pub(super) fn calls(&self) -> usize {
        self.receipts.len()
    }
    fn interrupt(&mut self) {
        for record in &mut self.receipts {
            if record["status"] == "reserved" {
                record["status"] = json!("interrupted");
            }
        }
    }

    pub(super) fn elapsed_or_reserved_seconds(&self) -> u64 {
        self.elapsed_seconds.max(self.reserved_seconds.unwrap_or(0))
    }
}

pub(super) fn last<'a>(doc: &'a mut Studio, id: &str) -> R<&'a mut Run> {
    doc.explorations
        .last_mut()
        .filter(|r| r.id == id && r.running())
        .ok_or_else(|| "EXPLORATION_INACTIVE".into())
}

fn sentinel(p: &Project, id: &str) -> R<PathBuf> {
    require(design_harness_core::valid_id(id), "INVALID_ID")?;
    Ok(p.meta()?.join(format!("stop-{id}")))
}
pub(super) fn stop(p: &Project, s: &mut Store, mut doc: Studio, id: &str) -> R<Value> {
    // A user may still request a stop when an existing worker cannot be
    // attested. Leave that uncertainty visible; a signal is not an acknowledgement.
    if doc.explorations.last().is_some_and(|r| {
        r.id == id && r.reason.as_deref() == Some("EXPLORATION_WORKER_UNCONFIRMED")
    }) {
        fs::write(sentinel(p, id)?, [])?;
        return public(s, serde_json::to_value(doc)?);
    }
    let run = last(&mut doc, id)?;
    fs::write(sentinel(p, id)?, [])?;
    run.status = "cancelled".into();
    // Keep the reservation until the worker acknowledges its cancellation.
    run.reserved_seconds = Some(run.request.max_seconds.into());
    run.interrupt();
    doc.commit(s)
}

/// A held OS lease is authoritative, never a PID, timestamp or slow response.
/// Keep uncertain work charged and the previously committed board(s) intact.
pub(super) fn recover(p: &Project, s: &mut Store, doc: &mut Studio) -> R<Option<&'static str>> {
    const UNKNOWN: &str = "EXPLORATION_WORKER_UNCONFIRMED";
    let Some(run) = doc.explorations.last_mut() else {
        return Ok(None);
    };
    if run.reason.as_deref() == Some(UNKNOWN) {
        return Ok(Some(UNKNOWN));
    }
    if run.lease_version != Some(1) {
        // An older controller may still be closing work cancelled by this
        // version. Its acknowledgement replaces the conservative reservation.
        return Ok(
            (run.status == "cancelled" && run.reserved_seconds.is_some()).then_some(UNKNOWN),
        );
    }
    if !(run.running() || (run.status == "cancelled" && run.reserved_seconds.is_some())) {
        return Ok(None);
    }
    let _owner = match recovery::try_session(p, &doc.session_id, false) {
        Ok(Some(guard)) => guard,
        Ok(None) => return Ok(None), // owner still alive
        Err(_) => return Ok(Some("EXPLORATION_LEASE_UNAVAILABLE")),
    };
    let outstanding = run
        .receipts
        .iter()
        .any(|r| matches!(r["status"].as_str(), Some("reserved" | "interrupted")));
    // On Windows the client lives in a job that closes with its controller.
    // Elsewhere a lost controller cannot attest that the inference ended.
    let uncertain = outstanding && !(cfg!(windows) && run.request.engine == CLIENT);
    if run.running() {
        run.status = "open".into();
    } else if !uncertain && run.reason.as_deref() == Some("EXPLORATION_INTERRUPTED") {
        return Ok(None);
    }
    run.reason = Some(
        if uncertain {
            UNKNOWN
        } else {
            "EXPLORATION_INTERRUPTED"
        }
        .into(),
    );
    run.reserved_seconds = Some(u64::from(run.request.max_seconds));
    run.interrupt();
    doc.save_frame(s, None)?;
    Ok(uncertain.then_some(UNKNOWN))
}

/// Previous calls stay charged even after rejection or interruption.
fn spend(doc: &Studio, max_calls: u32, max_seconds: u32) -> R<()> {
    // Each order shows its own cap and is confirmed by the person, so a
    // third series is never refused for what the first two consumed.
    let Some(limits) = doc.options.get("limits") else {
        return Ok(());
    };
    let limits: Limits = serde_json::from_value(limits.clone())?;
    let profile = doc.options["profile"]
        .as_str()
        .unwrap_or("studio")
        .parse()
        .map_err(|_| "INVALID_PROFILE")?;
    // Official clients report usage after the call; a hard cap would be a false promise.
    require(
        limits.tokens.is_none() && limits.cost_micros.is_none(),
        "UNSUPPORTED_HARD_LIMIT",
    )?;
    let mut used = Usage {
        cost_micros: Some(0),
        ..Default::default()
    };
    for run in &doc.explorations {
        for receipt in &run.receipts {
            used.calls += 1;
            used.turns += 1;
            used.tokens += receipt["tokens"].as_u64().unwrap_or(UNREPORTED_TOKENS);
        }
        used.elapsed_secs = used
            .elapsed_secs
            .saturating_add(run.elapsed_or_reserved_seconds());
    }
    limits.allows(
        profile,
        used,
        Usage {
            calls: max_calls,
            turns: max_calls,
            tokens: u64::from(max_calls) * UNREPORTED_TOKENS,
            // The explicit margin for the final capture fits in the same budget.
            elapsed_secs: u64::from(max_seconds)
                .saturating_add(u64::from(limits.final_seconds.unwrap_or_default())),
            cost_micros: None,
        },
        false,
    )?;
    Ok(())
}

pub(super) fn load(s: &Store, sid: &str) -> R<Studio> {
    let doc: Studio = serde_json::from_value(s.studio(sid)?.ok_or("STUDIO_NOT_OPEN")?)?;
    require(
        doc.project_id == s.project_id() && doc.session_id == sid,
        "STUDIO_SCOPE",
    )?;
    Ok(doc)
}

/// Take the session and reserve the whole run before any work begins.
pub(super) fn begin(
    p: &Project,
    s: &mut Store,
    doc: &mut Studio,
    max_calls: u32,
    max_seconds: u32,
) -> R<(fs::File, String, PathBuf)> {
    let first_lease = !doc.explorations.iter().any(|r| r.lease_version.is_some());
    let owner = recovery::try_session(p, &doc.session_id, first_lease)?
        .ok_or("EXPLORATION_STILL_CLOSING")?;
    spend(doc, max_calls, max_seconds)?;
    let id = new_id();
    let cancel = sentinel(p, &id)?;
    doc.explorations.push(Run {
        id: id.clone(),
        status: "running".into(),
        lease_version: Some(1),
        request: Request {
            engine: CLIENT.into(),
            max_calls,
            max_seconds,
            older: Default::default(),
        },
        receipts: vec![],
        elapsed_seconds: 0,
        reserved_seconds: None,
        reason: None,
        step: None,
    });
    doc.save_frame(s, None)?;
    Ok((owner, id, cancel))
}

/// Close a run once: acknowledge a stop, or record how the work ended.
pub(super) fn settle(
    p: &Project,
    sid: &str,
    id: &str,
    start: Instant,
    cancel: &Path,
    work: R<()>,
) -> R<Value> {
    let mut s = p.store()?;
    let mut end = load(&s, sid)?;
    if let Some(stopped) = end
        .explorations
        .iter_mut()
        .find(|r| r.id == id && r.status == "cancelled")
    {
        stopped.reserved_seconds = None;
        stopped.elapsed_seconds =
            (start.elapsed().as_secs() + 1).min(u64::from(stopped.request.max_seconds));
        let _ = fs::remove_file(cancel);
        if end.explorations.last().is_some_and(|r| r.id == id) {
            return end.commit(&mut s);
        }
        return public(&s, serde_json::to_value(end)?);
    }
    let run = last(&mut end, id)?;
    run.elapsed_seconds = start.elapsed().as_secs() + 1;
    run.status = if work.is_ok() { "completed" } else { "open" }.into();
    if let Err(e) = work {
        run.reason = Some(reason(&e.to_string()));
        run.interrupt();
    }
    end.commit(&mut s)
}

/// A stable code for storage and screens; private details of a failure stay out.
pub(super) fn reason(error: &str) -> String {
    let code = error.strip_prefix("WORKER: ").unwrap_or(error);
    if !code.is_empty()
        && code.len() <= 96
        && code
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_')
    {
        code.to_owned()
    } else if code.starts_with("STATIC_PREVIEW_OPEN") {
        "EXTERNAL_RESOURCE".into()
    } else {
        "WORK_FAILED".into()
    }
}
