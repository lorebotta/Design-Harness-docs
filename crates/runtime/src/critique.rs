//! Actionable, qualitative additions to an existing blind ballot. No additional call,
//! scores, fabricated geometry, automated repair or technical gate is produced here.
use super::{Candidate, Value, core, json};
use design_harness_design::{Exhib, Pair, Vote};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

const SCHEMA: &str = "design-critique/1";
const DIMENSIONS: [&str; 7] = [
    "relevance_ux",
    "composition",
    "identity",
    "typography",
    "assets_content",
    "coherence",
    "interaction",
];
const STATUS: [&str; 2] = ["observed", "not_observable"];
const PRIORITY: [&str; 4] = ["major", "minor", "advisory", "not_applicable"];

pub(super) fn risk_schema() -> Value {
    use super::{array, field, schema};
    let row = schema(json!({
        "side":{"type":"string","enum":["left","right"]},
        "dimension":{"type":"string","enum":DIMENSIONS},
        "status":{"type":"string","enum":STATUS},
        "severity":{"type":"string","enum":PRIORITY},
        "proof":{"anyOf":[field("Exact receipt alias for that side; null if not observable",64),{"type":"null"}]},
        "observation":field("Directly visible issue, or the precise missing evidence",420),
        "impact":{"type":"string","maxLength":340},
        "change":{"type":"string","maxLength":420},
        "retest":field("Concrete route/state and action/inspection to check again",420)
    }));
    // Keep existing inference responses readable; absent observations are unknown.
    let axis = json!({"anyOf":[{"type":"null"},schema(json!({
        "leans":{"type":"string","enum":["left","right","no_clear_difference","neither"]},
        "observation":field("Visually grounded observation on the two cited images only",420)
    }))]});
    let properties = json!({"summary":{"type":"string","maxLength":540},"findings":array(row,0,5)});
    let mut extended = properties.clone();
    extended["comparison"] = schema(json!({"visual_character":axis,"task_affordance":axis}));
    json!({"anyOf":[{"type":"string","maxLength":540},schema(properties),schema(extended)]})
}

#[derive(Serialize)]
struct Record {
    candidate_id: String,
    snapshot: String,
    ballot: String,
    dimension: String,
    status: String,
    severity: Option<String>,
    route: Option<String>,
    state: Option<String>,
    viewport: Option<[u32; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    evidence: Option<Proof>,
    region: Option<[u32; 4]>,
    measurement: &'static str,
    observation: String,
    impact: Option<String>,
    change: Option<String>,
    retest: String,
}

#[derive(Serialize)]
struct Proof {
    alias: String,
    exhibit_id: String,
    artifact_id: String,
    sha256: String,
    kind: &'static str,
}

pub(super) struct Attachment<'a> {
    candidate: &'a Candidate,
    exhibit: &'a Exhib,
    side: &'static str,
}
impl Attachment<'_> {
    pub(super) fn sha(&self) -> &str {
        &self.exhibit.sha256
    }
    pub(super) fn viewport(&self) -> [u32; 2] {
        self.exhibit.viewport
    }
}

fn subject<'a>(
    candidates: &'a [Candidate],
    pair: &Pair,
    side: &str,
) -> Result<&'a Candidate, String> {
    let id = match side {
        "left" => &pair.left,
        "right" => &pair.right,
        _ => return Err("CRITIQUE_UNKNOWN_SIDE".into()),
    };
    let mut matched = candidates.iter().filter(|c| {
        c.snapshot.get(..32).map(|s| format!("cand-{s}")).as_deref() == Some(id.as_str())
    });
    let c = matched.next().ok_or("CRITIQUE_UNKNOWN_CANDIDATE")?;
    if matched.next().is_some() {
        return Err("CRITIQUE_CANDIDATE_ID_COLLISION".into());
    }
    Ok(c)
}
pub(super) fn attachments<'a>(
    run_id: &str,
    pair: &Pair,
    candidates: &'a [Candidate],
) -> Result<BTreeMap<String, Attachment<'a>>, String> {
    let mut receipts = BTreeMap::new();
    for (side, aliases) in [("left", &pair.public.left), ("right", &pair.public.right)] {
        let c = subject(candidates, pair, side)?;
        let identity = core::CandidateIdentity {
            run_id: run_id.into(),
            candidate_id: c.id.clone(),
            snapshot: c.snapshot.clone(),
        };
        for a in aliases {
            let proof = pair.aliases.get(&a.alias).ok_or("CRITIQUE_UNKNOWN_PROOF")?;
            let e = c
                .exhibits
                .iter()
                .find(|x| &x.id == proof)
                .ok_or("CRITIQUE_PROOF_NOT_OF_CANDIDATE")?;
            if e.snapshot != c.snapshot
                || e.viewport != a.viewport
                || e.route != a.route
                || e.state != a.state
                || e.kind != "screenshot"
                || a.kind != "screenshot"
                || !core::valid_digest(&e.sha256)
                || !c
                    .verified_shots
                    .iter()
                    .any(|r| r.binds(&identity) && r.artifacts.contains(&e.sha256))
            {
                return Err("UNBOUND_EVIDENCE: critique attachment".into());
            }
            if receipts
                .insert(
                    a.alias.clone(),
                    Attachment {
                        candidate: c,
                        exhibit: e,
                        side,
                    },
                )
                .is_some()
            {
                return Err("CRITIQUE_DUPLICATE_ALIAS".into());
            }
        }
    }
    Ok(receipts)
}

fn note(row: &Value, key: &str, max: usize) -> Option<String> {
    let s = row
        .get(key)?
        .as_str()?
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    (!s.is_empty() && s.chars().count() <= max && !s.chars().any(|c| c.is_control())).then_some(s)
}
fn record(
    pair: &Pair,
    candidates: &[Candidate],
    attachments: &BTreeMap<String, Attachment<'_>>,
    row: &Value,
) -> Result<Record, String> {
    let side = row["side"].as_str().ok_or("CRITIQUE_UNKNOWN_SIDE")?;
    let c = subject(candidates, pair, side)?;
    let dim = row["dimension"]
        .as_str()
        .filter(|s| DIMENSIONS.contains(s))
        .ok_or("CRITIQUE_DIMENSION")?;
    let status = row["status"]
        .as_str()
        .filter(|s| STATUS.contains(s))
        .ok_or("CRITIQUE_STATUS")?;
    let severity = row["severity"]
        .as_str()
        .filter(|s| PRIORITY.contains(s))
        .ok_or("CRITIQUE_SEVERITY")?;
    let observation = note(row, "observation", 420).ok_or("CRITIQUE_EMPTY_OBSERVATION")?;
    let retest = note(row, "retest", 420).ok_or("CRITIQUE_EMPTY_RETEST")?;
    let mut out = Record {
        candidate_id: c.id.clone(),
        snapshot: c.snapshot.clone(),
        ballot: pair.public.pair.clone(),
        dimension: dim.into(),
        status: status.into(),
        severity: None,
        route: None,
        state: None,
        viewport: None,
        evidence: None,
        region: None,
        measurement: "not_observable_from_current_receipts",
        observation,
        impact: None,
        change: None,
        retest,
    };
    if status == "not_observable" {
        if severity != "not_applicable"
            || !row["proof"].is_null()
            || note(row, "change", 420).is_some()
        {
            return Err("CRITIQUE_UNKNOWN_CANNOT_BE_RANKED_OR_PRESCRIBED".into());
        }
        return Ok(out);
    }
    // This round receives screenshots only. Behavioral claims require a bound trace;
    // no inference about working interactions, human preference or trust from pixels.
    if dim == "interaction" {
        return Err("CRITIQUE_INTERACTION_TRACE_REQUIRED".into());
    }
    if severity == "not_applicable" {
        return Err("CRITIQUE_SEVERITY".into());
    }
    let alias = row["proof"].as_str().ok_or("CRITIQUE_UNKNOWN_PROOF")?;
    let a = attachments.get(alias).ok_or("CRITIQUE_UNKNOWN_PROOF")?;
    if a.side != side || a.candidate.id != c.id || a.exhibit.snapshot != c.snapshot {
        return Err("CRITIQUE_PROOF_NOT_OF_CANDIDATE".into());
    }
    out.route = Some(a.exhibit.route.clone());
    out.state = Some(a.exhibit.state.clone());
    out.viewport = Some(a.exhibit.viewport);
    out.severity = Some(severity.into());
    out.measurement = "qualitative_not_measured";
    out.impact = Some(note(row, "impact", 340).ok_or("CRITIQUE_EMPTY_IMPACT")?);
    out.change = Some(note(row, "change", 420).ok_or("CRITIQUE_EMPTY_CHANGE")?);
    out.evidence = Some(Proof {
        alias: alias.into(),
        exhibit_id: a.exhibit.id.clone(),
        artifact_id: format!("{}-shot-{}", c.id, &a.exhibit.sha256[..12]),
        sha256: a.exhibit.sha256.clone(),
        kind: "screenshot",
    });
    Ok(out)
}

/// Keep the observation and the two underlying screenshots together. This does
/// not decide an arena vote, prove successful use or enter an aggregate score.
fn comparison_reading(
    value: &Value,
    pair: &Pair,
    vote: &Vote,
    attachments: &BTreeMap<String, Attachment<'_>>,
) -> Result<Value, String> {
    let image = |side: &str| {
        vote.proof
            .iter()
            .filter_map(|alias| {
                attachments
                    .get(alias)
                    .filter(|a| a.side == side)
                    .map(|a| (alias, a))
            })
            .next()
    };
    let ((la, l), (ra, r)) = image("left")
        .zip(image("right"))
        .ok_or("COMPARISON_IMAGES_MISSING")?;
    if l.exhibit.viewport != r.exhibit.viewport
        || l.exhibit.state != r.exhibit.state
        || l.exhibit.route != r.exhibit.route
    {
        return Err("COMPARISON_IMAGES_MISALIGNED".into());
    }
    let mut readings = json!({});
    for name in ["visual_character", "task_affordance"] {
        let v = value.get(name).ok_or("COMPARISON_AXIS_MISSING")?;
        if v.is_null() {
            readings[name] = Value::Null;
            continue;
        }
        let leans = v["leans"]
            .as_str()
            .filter(|s| matches!(*s, "left" | "right" | "no_clear_difference" | "neither"))
            .ok_or("COMPARISON_AXIS_INVALID")?;
        let obs = note(v, "observation", 420).ok_or("COMPARISON_AXIS_INVALID")?;
        if l.sha() == r.sha() && matches!(leans, "left" | "right") {
            return Err("COMPARISON_IMAGES_IDENTICAL".into());
        }
        readings[name] = json!({"leans":leans,"observation":obs});
    }
    let evidence = |alias: &str, a: &Attachment<'_>| json!({"alias":alias,"candidate_id":a.candidate.id,"snapshot":a.candidate.snapshot,"sha256":a.sha()});
    Ok(
        json!({"pair":pair.public.pair,"readings":readings,"route":l.exhibit.route,"state":l.exhibit.state,"viewport":l.viewport(),
        "left":evidence(la,l),"right":evidence(ra,r)}),
    )
}

#[derive(Default)]
pub(super) struct Ledger {
    reviews: usize,
    structured: usize,
    discarded: BTreeMap<String, usize>,
    records: Vec<Record>,
    comparisons: Vec<Value>,
    rounds: BTreeSet<String>,
}

impl Ledger {
    pub(super) fn ballot(
        &mut self,
        mut response: Value,
        pair: &Pair,
        candidates: &[Candidate],
        attachments: &BTreeMap<String, Attachment<'_>>,
    ) -> Result<Vote, String> {
        let comparison = response["risk"].get("comparison").cloned();
        let structured = response["risk"].is_object();
        let rows = if structured {
            let rows = response["risk"]["findings"]
                .as_array()
                .filter(|r| r.len() <= 5)
                .ok_or("CRITIQUE_ROW_LIMIT")?
                .clone();
            let summary = response["risk"]["summary"]
                .as_str()
                .ok_or("CRITIQUE_SUMMARY_INVALID")?
                .to_owned();
            response["risk"] = json!(summary);
            rows
        } else {
            vec![]
        };
        let vote: Vote = serde_json::from_value(response).map_err(|e| e.to_string())?;
        // Never attach design notes from an unverified ballot or same public round twice.
        pair.validate_vote(vote.clone())?;
        if self.rounds.insert(pair.public.pair.clone()) {
            self.reviews += 1;
            self.structured += usize::from(structured);
            if let Some(value) = comparison {
                match comparison_reading(&value, pair, &vote, attachments) {
                    Ok(reading) => self.comparisons.push(reading),
                    Err(e) => *self.discarded.entry(e).or_default() += 1,
                }
            }
            for item in rows {
                match record(pair, candidates, attachments, &item) {
                    Ok(r) if self.records.len() < 96 => self.records.push(r),
                    Ok(_) => {
                        *self
                            .discarded
                            .entry("CRITIQUE_LEDGER_LIMIT".into())
                            .or_default() += 1
                    }
                    Err(e) => *self.discarded.entry(e).or_default() += 1,
                }
            }
        }
        Ok(vote)
    }
    pub(super) fn report(&self, selected: Option<&Candidate>) -> Value {
        let mut findings = Vec::new();
        for r in &self.records {
            let mut item = json!(r);
            item["disposition"] = json!(match selected {
                Some(c) if c.id == r.candidate_id && c.snapshot == r.snapshot =>
                    "selected_snapshot",
                Some(_) => "other_candidate_or_revision",
                None => "not_selected_yet",
            });
            findings.push(item);
        }
        let covered = if self.reviews == 0 {
            "not_observed"
        } else if self.structured == 0 {
            "legacy_ballot_without_findings"
        } else if self.structured < self.reviews {
            "structured_findings_partial"
        } else {
            "structured_findings_returned"
        };
        json!({"schema":SCHEMA,"coverage":covered,"ballots":self.reviews,"structured_ballots":self.structured,
          "discarded":self.discarded,"findings":findings,"visual_comparisons":self.comparisons,
          "technical_gates_changed":false,"auto_repair":false,
          "note":"Indicazioni qualitative su prove della versione citata, non misure estetiche o difetti tecnici accertati."})
    }
}
pub(crate) fn markdown(report: &Value) -> String {
    fn clean(v: &Value) -> String {
        let mut out = String::new();
        for c in v.as_str().unwrap_or("").chars().take(500) {
            match c {
                '\n' | '\r' | '\t' => out.push(' '),
                '&' => out.push_str("&amp;"),
                '<' => out.push_str("&lt;"),
                '>' => out.push_str("&gt;"),
                '\\' | '*' | '_' | '[' | ']' | '(' | ')' | '|' | '#' | '!' | '~' | '\u{0060}' => {
                    out.push('\\');
                    out.push(c)
                }
                c if !c.is_control() => out.push(c),
                _ => {}
            }
        }
        out
    }
    let mut doc = String::from(
        "# Revisione del design\n\nRilievi qualitativi da prove visive, non misure di gusto o usabilità. Nessun intervento è stato applicato automaticamente.\n\n",
    );
    for c in report["visual_comparisons"]
        .as_array()
        .into_iter()
        .flatten()
    {
        let [l, r] = ["left", "right"].map(|k| clean(&c[k]["candidate_id"]));
        doc.push_str(&format!("## Confronto visivo: {l} / {r}\n\n"));
        for (key, label) in [
            ("visual_character", "Carattere visivo"),
            ("task_affordance", "Chiarezza dell’azione visibile"),
        ] {
            let axis = &c["readings"][key];
            let side = match axis["leans"].as_str() {
                Some("left") => l.as_str(),
                Some("right") => r.as_str(),
                Some("no_clear_difference") => "nessuna differenza chiara",
                Some("neither") => "nessuna delle due",
                _ => {
                    doc.push_str(&format!("- {label}: non osservato.\n"));
                    continue;
                }
            };
            doc.push_str(&format!(
                "- {label}: {side}. {}\n",
                clean(&axis["observation"])
            ));
        }
        doc.push_str(&format!("Prove: {} / {} · {} · {} · {}×{}. I comportamenti effettivi richiedono le prove funzionali separate.\n\n",clean(&c["left"]["sha256"]),clean(&c["right"]["sha256"]),clean(&c["route"]),clean(&c["state"]),c["viewport"][0],c["viewport"][1]));
    }
    let Some(rows) = report["findings"].as_array().filter(|a| !a.is_empty()) else {
        doc.push_str("Nessun rilievo strutturato disponibile per questa esecuzione. Non significa che il design sia privo di problemi.\n");
        return doc;
    };
    for r in rows.iter().take(96) {
        let where_ = match (r["viewport"][0].as_u64(), r["viewport"][1].as_u64()) {
            (Some(w), Some(h)) => format!(
                " · {w}×{h} · {} · {}",
                clean(&r["route"]),
                clean(&r["state"])
            ),
            _ => " · non osservato".into(),
        };
        let selection = if r["disposition"] == "selected_snapshot" {
            "versione selezionata"
        } else {
            "altra versione"
        };
        let severity = match r["severity"].as_str() {
            Some("major") => "priorità alta da verificare",
            Some("minor") => "priorità bassa da verificare",
            Some("advisory") => "proposta non necessaria",
            _ => "non osservabile",
        };
        doc.push_str(&format!(
            "## {} — {}\n\nVersione: {} ({selection}){where_}.\n\n- **Osservazione:** {}\n",
            clean(&r["dimension"]),
            severity,
            clean(&r["candidate_id"]),
            clean(&r["observation"])
        ));
        if r["impact"].is_string() {
            doc.push_str(&format!(
                "- **Impatto ipotizzato:** {}\n",
                clean(&r["impact"])
            ))
        }
        if r["change"].is_string() {
            doc.push_str(&format!(
                "- **Intervento proposto:** {}\n",
                clean(&r["change"])
            ))
        }
        doc.push_str(&format!(
            "- **Da ricontrollare:** {}\n",
            clean(&r["retest"])
        ));
        if r["evidence"]["sha256"].is_string() {
            doc.push_str(&format!(
                "- **Prova:** {} · SHA-256 {}\n",
                clean(&r["evidence"]["artifact_id"]),
                clean(&r["evidence"]["sha256"])
            ))
        }
        doc.push('\n');
    }
    doc
}

#[cfg(test)]
mod tests {
    use super::*;
    use design_harness_design::{Entrant, blind_pair};
    fn candidate(id: &str, x: &str, png: &str) -> Candidate {
        let snap = x.repeat(64);
        let image = png.repeat(64);
        Candidate {
            id: id.into(),
            html: String::new(),
            manifest: format!("snap-{id}"),
            snapshot: snap.clone(),
            title: id.into(),
            surfaces: vec![],
            final_surfaces: vec![],
            exhibits: vec![Exhib {
                id: format!("shot-{id}"),
                snapshot: snap.clone(),
                kind: "screenshot".into(),
                sha256: image.clone(),
                viewport: [390, 844],
                state: "listing".into(),
                route: "/index.html".into(),
            }],
            images: BTreeMap::new(),
            checks: vec![],
            verified_shots: vec![core::Evidence {
                run_id: "run".into(),
                candidate_id: id.into(),
                snapshot: snap,
                artifacts: vec![image],
            }],
        }
    }
    fn pair() -> (Vec<Candidate>, Pair) {
        let candidates = vec![candidate("a", "1", "3"), candidate("b", "2", "4")];
        let entrant = |c: &Candidate| Entrant {
            id: format!("cand-{}", &c.snapshot[..32]),
            snapshot: c.snapshot.clone(),
            evidence: c.exhibits.clone(),
            checked_primary: 1,
            risks: 0,
            complexity: 0,
            blockers: 0,
        };
        (
            candidates.clone(),
            blind_pair(
                &entrant(&candidates[0]),
                &entrant(&candidates[1]),
                "nonce-123456789-test",
                false,
            )
            .unwrap(),
        )
    }
    fn finding(proof: &str) -> Value {
        json!({"side":"left","dimension":"composition","status":"observed","severity":"minor","proof":proof,
        "observation":"Il titolo della mostra appare sotto il pannello dei filtri.","impact":"Difficile capire quale collezione è aperta.",
        "change":"Portare il titolo del percorso sopra i filtri.","retest":"A 390 px, aprire la collezione Verdi e individuare il suo titolo prima dei filtri da tastiera."})
    }
    fn output(pair: &Pair, risk: Value) -> Value {
        json!({"pair":pair.public.pair,"choice":"left","criterion":"Ordine leggibile nel viewport mobile","proof":["left-0","right-0"],"risk":risk,"confidence":"medium"})
    }
    #[test]
    fn finding_uses_bound_alias_and_candidate_location_only() {
        let (c, p) = pair();
        let proofs = attachments("run", &p, &c).unwrap();
        let mut note = finding("left-0");
        note["region"] = json!([999, 999, 999, 999]);
        let raw = output(
            &p,
            json!({"summary":"Limite qualitativo","findings":[note]}),
        );
        let mut ledger = Ledger::default();
        let ballot = ledger.ballot(raw.clone(), &p, &c, &proofs).unwrap();
        assert_eq!(ballot.risk, "Limite qualitativo");
        ledger.ballot(raw, &p, &c, &proofs).unwrap(); // same pair cannot duplicate findings.
        let chosen = subject(&c, &p, "left").unwrap();
        let report = ledger.report(Some(chosen));
        let x = &report["findings"][0];
        assert_eq!(report["findings"].as_array().unwrap().len(), 1);
        assert_eq!(report["ballots"], 1);
        assert_eq!(report["technical_gates_changed"], false);
        assert_eq!(x["candidate_id"], chosen.id);
        assert_eq!(x["snapshot"], chosen.snapshot);
        assert_eq!(x["viewport"], json!([390, 844]));
        assert_eq!(x["route"], "/index.html");
        assert_eq!(x["state"], "listing");
        assert_eq!(x["evidence"]["sha256"], chosen.exhibits[0].sha256);
        assert_eq!(x["measurement"], "qualitative_not_measured");
        assert_eq!(x["region"], Value::Null);
        assert_eq!(x["disposition"], "selected_snapshot");
        let alternative = ledger.report(Some(subject(&c, &p, "right").unwrap()));
        assert_eq!(
            alternative["findings"][0]["disposition"],
            "other_candidate_or_revision"
        );
        assert!(markdown(&report).contains("Portare il titolo del percorso sopra i filtri"));
    }
    #[test]
    fn unknown_alias_cross_side_or_old_snapshot_never_becomes_a_technical_failure() {
        let (mut c, p) = pair();
        let proofs = attachments("run", &p, &c).unwrap();
        let raw = output(
            &p,
            json!({"summary":"Limiti","findings":[finding("left-999"),finding("right-0")]}),
        );
        let mut ledger = Ledger::default();
        assert!(ledger.ballot(raw, &p, &c, &proofs).is_ok());
        let report = ledger.report(None);
        assert_eq!(report["findings"], json!([]));
        assert_eq!(report["discarded"]["CRITIQUE_UNKNOWN_PROOF"], 1);
        assert_eq!(report["discarded"]["CRITIQUE_PROOF_NOT_OF_CANDIDATE"], 1);
        assert_eq!(report["technical_gates_changed"], false);
        c[0].exhibits[0].snapshot = "9".repeat(64);
        assert!(matches!(attachments("run",&p,&c),Err(e) if e.contains("UNBOUND_EVIDENCE")));
    }
    #[test]
    fn unknown_interaction_is_not_a_score_or_claim_from_pixels() {
        let (c, p) = pair();
        let proofs = attachments("run", &p, &c).unwrap();
        let mut claim = finding("left-0");
        claim["dimension"] = json!("interaction");
        let unknown = json!({"side":"right","dimension":"interaction","status":"not_observable","severity":"not_applicable","proof":null,
            "observation":"La restituzione del focus dopo Chiudi non è visibile in una cattura.","impact":"","change":"","retest":"Da tastiera, aprire la scheda, premere Escape, verificare il focus sullo stesso link."});
        let mut l = Ledger::default();
        l.ballot(
            output(
                &p,
                json!({"summary":"Non dedurre il focus","findings":[claim,unknown]}),
            ),
            &p,
            &c,
            &proofs,
        )
        .unwrap();
        let r = l.report(None);
        let x = &r["findings"][0];
        assert_eq!(r["discarded"]["CRITIQUE_INTERACTION_TRACE_REQUIRED"], 1);
        assert_eq!(x["status"], "not_observable");
        assert_eq!(x["severity"], Value::Null);
        assert_eq!(x["viewport"], Value::Null);
        assert!(x.get("evidence").is_none());
        assert_eq!(x["change"], Value::Null);
        assert!(markdown(&r).contains("premere Escape"));
    }
    #[test]
    fn separate_readings_do_not_overrule_selection_or_nonselection() {
        for choice in ["left", "tie", "neither"] {
            let (c, p) = pair();
            let proofs = attachments("run", &p, &c).unwrap();
            let mut l = Ledger::default();
            let split = json!({"visual_character":{"leans":"right","observation":"Contrasto tra titolo e campione."},"task_affordance":{"leans":"left","observation":"Il comando di apertura è vicino al titolo."}});
            let mut response = output(
                &p,
                json!({"summary":"Qualitativo","findings":[],"comparison":split}),
            );
            response["choice"] = json!(choice);
            let vote = l.ballot(response, &p, &c, &proofs).unwrap();
            assert_eq!(json!(vote.choice), json!(choice));
            let out = l.report(None);
            let x = &out["visual_comparisons"][0];
            assert_eq!(x["readings"], split);
            assert_eq!(
                x["left"]["sha256"],
                subject(&c, &p, "left").unwrap().exhibits[0].sha256
            );
            assert_eq!(out["technical_gates_changed"], false);
            assert!(markdown(&out).contains("Contrasto tra titolo e campione."));
        }
    }

    #[test]
    fn no_directional_observation_from_identical_images_even_in_a_tie() {
        let (mut c, _) = pair();
        let same = c[0].exhibits[0].sha256.clone();
        c[1].exhibits[0].sha256 = same.clone();
        c[1].verified_shots[0].artifacts = vec![same];
        // The large surface differs; the decisive mobile image remains identical.
        for (i, cand) in c.iter_mut().enumerate() {
            let mut large = cand.exhibits[0].clone();
            large.id = format!("desktop-{}", cand.id);
            large.viewport = [1440, 900];
            large.sha256 = if i == 0 {
                "8".repeat(64)
            } else {
                "9".repeat(64)
            };
            cand.verified_shots[0].artifacts.push(large.sha256.clone());
            cand.exhibits.push(large);
        }
        let entrant = |v: &Candidate| Entrant {
            id: format!("cand-{}", &v.snapshot[..32]),
            snapshot: v.snapshot.clone(),
            evidence: v.exhibits.clone(),
            checked_primary: 1,
            risks: 0,
            complexity: 0,
            blockers: 0,
        };
        let p = blind_pair(
            &entrant(&c[0]),
            &entrant(&c[1]),
            "nonce-123456789-test",
            false,
        )
        .unwrap();
        let proofs = attachments("run", &p, &c).unwrap();
        let mut raw = output(
            &p,
            json!({"summary":"","findings":[],"comparison":{"visual_character":{"leans":"right","observation":"Non dimostrato."},"task_affordance":null}}),
        );
        raw["choice"] = json!("tie");
        raw["proof"] = json!([
            &p.public
                .left
                .iter()
                .find(|x| x.viewport[0] == 390)
                .unwrap()
                .alias,
            &p.public
                .right
                .iter()
                .find(|x| x.viewport[0] == 390)
                .unwrap()
                .alias
        ]);
        let mut l = Ledger::default();
        l.ballot(raw, &p, &c, &proofs).unwrap();
        assert_eq!(l.report(None)["visual_comparisons"], json!([]));
        assert_eq!(
            l.report(None)["discarded"]["COMPARISON_IMAGES_IDENTICAL"],
            1
        );
    }

    #[test]
    fn legacy_ballot_and_report_render_without_fabricated_findings() {
        let (c, p) = pair();
        let proofs = attachments("run", &p, &c).unwrap();
        let mut l = Ledger::default();
        l.ballot(output(&p, json!("Legacy prose")), &p, &c, &proofs)
            .unwrap();
        let r = l.report(None);
        assert_eq!(r["coverage"], "legacy_ballot_without_findings");
        assert_eq!(r["findings"], json!([]));
        assert!(markdown(&r).contains("Nessun rilievo strutturato"));
    }
}
