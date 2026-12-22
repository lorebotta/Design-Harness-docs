//! From the gallery to a finished site: a decision taken for the person, one
//! build, one look at the whole page, one correction. The earlier version stays
//! whenever the correction measures worse.
use super::*;

const CALLS: u32 = 3;
const SECONDS: u32 = 1500;

/// What the browser measured and what the last look concluded.
#[derive(Serialize, Deserialize)]
pub(super) struct Outcome {
    pub(super) run_id: String,
    /// Empty when every automatic check passed.
    pub(super) checks: Vec<String>,
    /// `kept`, `corrected`, `restored` or `unreviewed`.
    review: String,
}

/// The checks a finished verification left open; none means all passed.
fn measured(p: &Project, run: &str) -> R<Vec<String>> {
    let report = get(&p.job(run)?.join("report.json"))?;
    let mut checks: Vec<String> = ["blocking", "missing"]
        .iter()
        .flat_map(|key| {
            report["decision"][key]
                .as_array()
                .or(report[key].as_array())
                .into_iter()
                .flatten()
        })
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();
    if checks.is_empty() && report["verdict"] != json!(design_harness_core::Verdict::Pass) {
        checks.push("VERIFICATION".into());
    }
    Ok(checks)
}

/// The same site measured again: the report must speak of the new run.
pub(in crate::studio) fn remeasured(
    p: &Project,
    doc: &mut Studio,
    old: &str,
    new: &str,
) -> R<bool> {
    let Some(o) = doc
        .atelier
        .as_mut()
        .and_then(|a| a.outcome.as_mut())
        .filter(|o| o.run_id == old)
    else {
        return Ok(false);
    };
    o.run_id = new.to_owned();
    o.checks = measured(p, new)?;
    Ok(true)
}

#[derive(Serialize, Deserialize)]
pub(super) struct Decision {
    board_id: String,
    pub(super) reason: String,
    /// False when the reversed comparison disagreed and measured facts decided.
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Look {
    verdict: String,
    problem: String,
    effect: String,
    preserve: String,
}
fn look_schema() -> Value {
    object(
        json!({"verdict":{"type":"string","enum":["keep","revise"]},"problem":words(),"effect":words(),"preserve":words()}),
    )
}
fn site_schema() -> Value {
    let step = object(json!({"action":words(),"role":words(),"name":words(),"value":words()}));
    object(json!({"html":words(),"steps":list(step,1,10)}))
}

/// A correction names only what changes: it costs a fraction of a rewrite and
/// cannot disturb the rest.
fn edits_schema() -> Value {
    let step = object(json!({"action":words(),"role":words(),"name":words(),"value":words()}));
    object(
        json!({"edits":list(object(json!({"find":words(),"replace":words()})),1,24),"steps":list(step,0,10)}),
    )
}
/// Each `find` must point at one place. The others are skipped and counted.
pub(super) fn edited(html: &str, edits: &Value) -> R<(String, usize)> {
    let (mut page, mut missed, mut done) = (html.to_owned(), 0, 0);
    for edit in edits.as_array().into_iter().flatten() {
        let (find, new) = (
            text_of(edit, "find")?,
            edit["replace"].as_str().unwrap_or(""),
        );
        if !find.trim().is_empty() && page.matches(find).count() == 1 {
            page = page.replacen(find, new, 1);
            done += 1;
        } else {
            missed += 1;
        }
    }
    require(done > 0, "CORRECTION_INCOMPLETE")?;
    Ok((page, missed))
}

/// Two slips that need no opinion: an address the site never published goes to
/// the site itself (or stops being a link), and a label that hides the words on
/// screen from who speaks to the page is dropped.
pub(super) fn mend(html: &str, evidence: &str, home: Option<&str>, steps: &Value) -> String {
    let mut page = html.to_owned();
    for dead in dead_links(html, evidence) {
        let href = dead.trim_start_matches("LINK ");
        if href.starts_with('#') || href.chars().count() >= 120 {
            continue;
        }
        for (text, q) in [href.to_owned(), href.replace('&', "&amp;")]
            .iter()
            .flat_map(|v| [(v, '"'), (v, '\'')])
        {
            let new = home.map_or(String::new(), |home| format!("href={q}{home}{q}"));
            page = page.replace(&format!("href={q}{text}{q}"), &new);
        }
    }
    let doc = scraper::Html::parse_document(html);
    let labelled =
        scraper::Selector::parse("a[aria-label],button[aria-label]").expect("static selector");
    let plain = |t: &str| {
        t.split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase()
    };
    let mut labels = BTreeMap::<&str, bool>::new();
    for e in doc.select(&labelled) {
        let label = e.attr("aria-label").unwrap_or("");
        let seen = plain(&e.text().collect::<String>());
        let hides = seen.chars().any(char::is_alphabetic) && !plain(label).contains(&seen);
        *labels.entry(label).or_insert(true) &= hides;
    }
    for (label, _) in labels.into_iter().filter(|(_, hides)| *hides) {
        // A test step may call the control by this name.
        if !steps.to_string().contains(&json!(label).to_string()) {
            for q in ['"', '\''] {
                page = page.replace(&format!(" aria-label={q}{label}{q}"), "");
            }
        }
    }
    page
}

/// The official mark appears as it is: a drawing inspired by it does not replace it.
pub(super) fn missing_mark<T>(given: &Value, used: &BTreeMap<String, T>) -> Option<String> {
    let marks: Vec<&str> = given
        .as_array()?
        .iter()
        .filter(|f| f["kind"] == "logo")
        .filter_map(|f| f["file"].as_str())
        .collect();
    (!marks.is_empty() && !marks.iter().any(|m| used.contains_key(*m)))
        .then(|| format!("MARK {} non compare in pagina", marks.join(" o ")))
}

struct Draft {
    html: String,
    steps: Value,
    shot: Shot,
}

/// Every link leads somewhere real: a section of the page, a contact or an
/// address the site already publishes.
pub(super) fn dead_links(html: &str, known: &str) -> Vec<String> {
    let doc = scraper::Html::parse_document(html);
    let every = scraper::Selector::parse("a[href],area[href]").expect("static selector");
    let named = scraper::Selector::parse("[id]").expect("static selector");
    let ids: std::collections::BTreeSet<_> =
        doc.select(&named).filter_map(|e| e.attr("id")).collect();
    let digits = |s: &str| s.chars().filter(char::is_ascii_digit).collect::<String>();
    let (lower, figures) = (known.to_lowercase(), digits(known));
    let mut dead: Vec<String> = doc
        .select(&every)
        .filter_map(|e| e.attr("href"))
        .map(str::trim)
        .filter(|href| {
            let low = href.to_lowercase();
            !if let Some(id) = href.strip_prefix('#') {
                ids.contains(id)
            } else if low.starts_with("tel:") {
                // National and international spellings share the last digits.
                let number = digits(href);
                number.len() >= 5 && figures.contains(&number[number.len().saturating_sub(8)..])
            } else if let Some(mail) = low.strip_prefix("mailto:") {
                let address = mail.split('?').next().unwrap_or("");
                address.contains('@') && lower.contains(address)
            } else {
                low.starts_with("https://") && {
                    let address = low.trim_end_matches('/');
                    lower.contains(&format!("{address}\""))
                        || lower.contains(&format!("{address}/\""))
                }
            }
        })
        .map(|href| format!("LINK {}", href.chars().take(120).collect::<String>()))
        .collect();
    dead.sort_unstable();
    dead.dedup();
    dead
}

/// The schema asks for every field; an empty one means "not used".
fn steps(raw: &Value) -> R<Value> {
    let rows: Vec<Value> = raw
        .as_array()
        .ok_or("INVALID_TEST_PLAN")?
        .iter()
        .map(|row| {
            let mut row = row.clone();
            if let Some(fields) = row.as_object_mut() {
                fields.retain(|_, v| v != "");
            }
            row
        })
        .collect();
    let rows = json!(rows);
    build::validate_plan(&rows)?;
    Ok(rows)
}

/// The author receives its own page back, without the font rules we add.
pub(super) fn undress(html: &str) -> String {
    const MARK: &str = "<style>@font-face{font-family:";
    match html
        .find(MARK)
        .and_then(|a| html[a..].find("</style>\n").map(|b| (a, a + b + 9)))
    {
        Some((a, b)) => format!("{}{}", &html[..a], &html[b..]),
        None => html.to_owned(),
    }
}

struct Room {
    board_id: String,
    idea: Idea,
    evidence: String,
    home: Option<String>,
    data: Value,
    images: Vec<String>,
}

impl Job<'_> {
    fn room(&self) -> R<(Room, String)> {
        let s = self.p.store()?;
        let doc = explore::load(&s, self.sid)?;
        let board_id = doc.chosen.clone().ok_or("CHOICE_REQUIRED")?;
        let board = doc.board(&board_id)?;
        let page = s.studio_layout(board.layouts.get("page").ok_or("PAGE_PROPOSAL_REQUIRED")?)?;
        let idea: Idea = serde_json::from_value(page["idea"].clone())?;
        let state = doc.atelier.as_ref();
        let site = state.and_then(|a| a.site.as_ref());
        let empty = json!({"pages":[],"contacts":[],"links":[]});
        let facts = site.map_or(&empty, |v| &v.facts);
        let study = doc.study(&board.study_id)?;
        let mut groups = vec![self.portrait(&s, "opening.jpg", "chosen", &board.frames, 2600)?];
        let mut images = vec!["opening.jpg".to_owned()];
        if let Some(site) = site {
            groups.push(self.portrait(&s, "original.jpg", "now", &site.frames, 3400)?);
            images.push("original.jpg".into());
        }
        let (sheet, files) = self.materials(&s, &study.sources)?;
        if let Some(sheet) = sheet {
            groups.push(sheet);
            images.push("materials.jpg".into());
        }
        let mut references = vec![];
        let learned: Vec<_> = state
            .map_or(&[][..], |a| &a.references)
            .iter()
            .filter(|r| idea.learned_from.contains(&r.url))
            .cloned()
            .collect();
        let known: Vec<_> = fonts::families()
            .iter()
            .filter(|f| f.faces.iter().any(|x| study.font_names.contains(&x.file)))
            .map(|f| json!({"family":f.family,"css":f.faces.iter().map(|x|&x.css).collect::<Vec<_>>()}))
            .collect();
        let improve = state
            .and_then(|a| a.advice.as_ref())
            .filter(|a| a.board_id.as_deref() == Some(&board_id))
            .map(|a| a.improve.clone());
        let brand = state.map(|a| a.brand.clone());
        let notes: Vec<_> = board.notes.iter().map(|n| json!(n)).collect();
        let html = undress(text_of(&page, "html")?);
        let evidence = evidence(&doc, facts);
        let home = site.map(|v| v.url.clone());
        let data = json!({"brief":doc.brief,"site":facts,"files":files,"fonts":known});
        drop(s);
        self.sheets(groups)?;
        // Whoever finishes the page looks at the same examples as whoever began it.
        let learned = if doc.active_version.is_none() {
            &learned[..]
        } else {
            &[]
        };
        for (_, file, r) in self.study(learned)? {
            references.push(json!({"image":file,"relation":r.study}));
            images.push(file);
        }
        let prompt = json!({"site":facts,"brief":doc.brief,"brand":brand,"files":files,"fonts":known,"idea":idea,"references":references,
            "images":images,"improve":improve,"notes":notes,"note":self.order.note,"avoid":formulas()?,"opening":{"html":html}});
        let room = Room {
            board_id,
            idea,
            evidence,
            home,
            data,
            images,
        };
        Ok((
            room,
            format!(
                "{}\n{prompt}",
                include_str!("../../../../../prompts/develop.md")
            ),
        ))
    }

    /// `Ok(Err(..))` is something the author can correct; `Err` ends the job.
    fn prepare(&self, room: &Room, answer: &Value) -> R<Result<Draft, Vec<String>>> {
        let raw = text_of(answer, "html")?;
        let raw = &mend(raw, &room.evidence, room.home.as_deref(), &answer["steps"]);
        let mut wrong = dead_links(raw, &room.evidence);
        // The home page itself is always a real address.
        wrong.retain(|w| room.home.as_ref().is_none_or(|h| *w != format!("LINK {h}")));
        if let Err(e) = honest(raw, &room.idea, &room.evidence) {
            wrong.push(format!(
                "{e} {}",
                unknown_numbers(raw, &room.evidence).join(" ")
            ));
        }
        let steps = match steps(&answer["steps"]) {
            Ok(v) => v,
            Err(e) => {
                wrong.push(format!("STEPS {e}"));
                Value::Null
            }
        };
        let html = dress(raw).0;
        let files = {
            let s = self.p.store()?;
            let doc = explore::load(&s, self.sid)?;
            build::materialize(self.p, &s, &doc, doc.board(&room.board_id)?, html.clone())
        };
        let files = match files {
            Ok(files) => {
                wrong.extend(missing_mark(&room.data["files"], &files));
                if !wrong.is_empty() {
                    return Ok(Err(wrong));
                }
                files
            }
            Err(e) => {
                wrong.push(e.to_string());
                return Ok(Err(wrong));
            }
        };
        match photograph(&files, self.id, self.cancel, self.deadline, Some(&steps)) {
            Ok(shot) => Ok(Ok(Draft { html, steps, shot })),
            Err(e) if e.to_string() == "BROKEN_IMAGE" => Ok(Err(vec![e.to_string()])),
            Err(e) => Err(e),
        }
    }

    /// Save an immutable version and measure it at every width.
    fn build(
        &self,
        room: &Room,
        draft: &Draft,
        parent: Option<String>,
    ) -> R<(String, Vec<String>)> {
        self.step("verify")?;
        let mut s = self.p.store()?;
        let mut doc = explore::load(&s, self.sid)?;
        explore::last(&mut doc, self.id)?;
        doc.options["test_plan"] = json!({"steps":draft.steps});
        let run = build::stage(
            self.p,
            &mut s,
            doc,
            room.board_id.clone(),
            draft.html.clone(),
            parent,
        )?;
        drop(s);
        workflow::execute(self.p, &run)?;
        require(!self.cancel.exists(), "CANCELLED")?;
        let checks = measured(self.p, &run)?;
        Ok((run, checks))
    }

    fn show(&self, name: &str, frames: &BTreeMap<String, Vec<u8>>) -> R<Vec<String>> {
        let put = |long: &str, short: &str| -> R<(String, u32)> {
            let bytes = frames
                .get(long)
                .or_else(|| frames.get(short))
                .ok_or("MISSING_CAPTURE")?;
            let file = format!("{name}-{short}.png");
            self.write(&file, bytes)?;
            Ok((file, Store::check_studio_png(bytes)?.1))
        };
        let (wide, phone) = (put("page", "desktop")?, put("mobile_page", "mobile")?);
        // Two halves keep a long page legible.
        const DEPTH: u32 = 3400;
        let parts = if wide.1 > DEPTH + 400 { 2 } else { 1 };
        let mut names = vec![];
        let mut groups = vec![];
        for part in 0..parts {
            let sheet = format!("{name}-{part}.jpg");
            groups.push(pair(
                &sheet,
                (&wide.0, wide.1),
                (&phone.0, phone.1),
                DEPTH,
                part,
            ));
            names.push(sheet);
        }
        self.sheets(groups)?;
        Ok(names)
    }

    fn correct(
        &self,
        room: &Room,
        html: &str,
        proof: &Value,
        diagnosis: &Value,
        checks: &[String],
        seen: &[String],
    ) -> R<Value> {
        self.step("revise")?;
        let mut data = room.data.clone();
        data["diagnosis"] = diagnosis.clone();
        data["checks"] = json!(checks);
        data["page"] = json!({"html":undress(html)});
        data["steps"] = proof.clone();
        let mut images = vec!["opening.jpg"];
        images.extend(seen.iter().map(String::as_str));
        let answer = self.send_one(
            "reviser",
            self.request(
                format!(
                    "{}\n{data}",
                    include_str!("../../../../../prompts/revise.md")
                ),
                edits_schema(),
                &images,
            )?,
        )?;
        let (html, missed) = edited(&undress(html), &answer["edits"])?;
        if missed > 0 {
            self.note(&format!("{missed} edits not found"))?;
        }
        // An incomplete list of steps must not throw away a good correction.
        let new = steps(&answer["steps"]).is_ok();
        Ok(json!({"html":html,"steps":if new { &answer["steps"] } else { proof }}))
    }

    /// Why an answer was not used as it came, kept with its receipt.
    fn note(&self, text: &str) -> R<()> {
        let text: String = text.chars().take(400).collect();
        self.update(|_, doc| {
            let run = explore::last(doc, self.id)?;
            let at = run.calls().checked_sub(1).ok_or("MISSING_RESERVATION")?;
            run.receipt(at)?["note"] = json!(text);
            Ok(())
        })
    }
    fn usable(&self, answer: R<Result<Draft, Vec<String>>>) -> R<Draft> {
        match answer? {
            Ok(draft) => Ok(draft),
            Err(wrong) => {
                self.note(&wrong.join("; "))?;
                fail("CORRECTION_INCOMPLETE")
            }
        }
    }

    fn finish(&self) -> R<()> {
        self.step("develop")?;
        let (room, prompt) = self.room()?;
        let doc = explore::load(&self.p.store()?, self.sid)?;
        if let Some(run) = doc.active_version.clone() {
            return self.change(&room, &doc, run);
        }
        let images: Vec<&str> = room.images.iter().map(String::as_str).collect();
        let answer = self.send_one("developer", self.request(prompt, site_schema(), &images)?)?;
        self.step("checks")?;
        let draft = match self.prepare(&room, &answer)? {
            Ok(draft) => draft,
            Err(wrong) => {
                self.note(&wrong.join("; "))?;
                let html = text_of(&answer, "html")?;
                let answer =
                    self.correct(&room, html, &answer["steps"], &Value::Null, &wrong, &[])?;
                self.usable(self.prepare(&room, &answer))?
            }
        };
        let (run, checks) = self.build(&room, &draft, None)?;
        self.outcome(&run, &checks, "unreviewed")?;
        let mut found = checks.clone();
        found.extend(draft.shot.defects.iter().cloned());
        // Two calls remain only when the first delivery was usable as it came.
        let spent = {
            let mut doc = explore::load(&self.p.store()?, self.sid)?;
            explore::last(&mut doc, self.id)?.calls()
        };
        if spent + 2 > CALLS as usize {
            return Ok(());
        }
        self.step("review")?;
        let seen = self.show("site", &draft.shot.frames)?;
        let mut images = vec!["opening.jpg"];
        images.extend(seen.iter().map(String::as_str));
        let bar = room.images.iter().find(|i| i.starts_with("ref-"));
        images.extend(bar.map(String::as_str));
        let answer = self.send_one(
            "reviewer",
            self.request(
                format!(
                    "{}\n{}",
                    include_str!("../../../../../prompts/review-site.md"),
                    json!({"brief":doc.brief,"checks":found,"bar":bar.is_some(),"brand":doc.atelier.as_ref().map(|a| &a.brand)})
                ),
                look_schema(),
                &images,
            )?,
        )?;
        let mut look: Look = serde_json::from_value(answer).map_err(|_| "INVALID_ASSESSMENT")?;
        if look.verdict == "keep" && found.is_empty() {
            return self.outcome(&run, &checks, "kept");
        }
        for (field, spare) in [
            (
                &mut look.problem,
                tr(
                    "Controlli del browser non superati.",
                    "Browser checks not passed.",
                ),
            ),
            (
                &mut look.effect,
                tr(
                    "La pagina non funziona bene per tutti.",
                    "The page does not work well for everyone.",
                ),
            ),
            (
                &mut look.preserve,
                tr("L'aspetto scelto.", "The look that was chosen."),
            ),
        ] {
            if !line(field) {
                *field = spare.into();
            }
        }
        self.replace(&room, &draft, &run, &checks, &found, &look, &seen)
    }

    /// The person asks for a change on the finished site.
    fn change(&self, room: &Room, doc: &Studio, run: String) -> R<()> {
        let note = self.order.note.clone().ok_or("CHANGE_REQUEST_REQUIRED")?;
        let checks = doc
            .atelier
            .as_ref()
            .and_then(|a| a.outcome.as_ref())
            .filter(|o| o.run_id == run)
            .map(|o| o.checks.clone())
            .unwrap_or_default();
        let (html, steps) = {
            let s = self.p.store()?;
            let v = doc.version(&run)?;
            (
                String::from_utf8(s.read_blob(&v.sha256)?)?,
                s.run(&run)?.config["test_plan"]["steps"].clone(),
            )
        };
        let as_sent = json!({"html":undress(&html),"steps":steps});
        let draft = self.usable(self.prepare(room, &as_sent))?;
        let seen = self.show("site", &draft.shot.frames)?;
        let look = Look {
            verdict: "revise".into(),
            problem: note,
            effect: tr("Richiesta della persona.", "The person's request.").into(),
            preserve: tr(
                "Tutto ciò che la richiesta non nomina.",
                "Everything the request does not mention.",
            )
            .into(),
        };
        let mut found = checks.clone();
        found.extend(draft.shot.defects.iter().cloned());
        self.replace(room, &draft, &run, &checks, &found, &look, &seen)
    }

    #[allow(clippy::too_many_arguments)]
    fn replace(
        &self,
        room: &Room,
        draft: &Draft,
        run: &str,
        checks: &[String],
        found: &[String],
        look: &Look,
        seen: &[String],
    ) -> R<()> {
        self.update(|s, doc| {
            build::refresh(s, doc)?;
            build::diagnose(doc, run, &look.problem, &look.effect, &look.preserve)
        })?;
        let diagnosis =
            json!({"problem":look.problem,"effect":look.effect,"preserve":look.preserve});
        let next = self
            .correct(room, &draft.html, &draft.steps, &diagnosis, found, seen)
            .and_then(|answer| {
                self.step("checks")?;
                self.usable(self.prepare(room, &answer))
            });
        let next = match next {
            Ok(next) => next,
            Err(e) => {
                // The first version is complete: a failed correction never hides it.
                self.back(
                    run,
                    None,
                    tr(
                        "La correzione non è arrivata in fondo.",
                        "The correction did not reach the end.",
                    ),
                )?;
                self.outcome(run, checks, "unreviewed")?;
                return Err(e);
            }
        };
        let (fresh, left) = self.build(room, &next, Some(run.to_owned()))?;
        let worse = |c: &[String], d: &Draft| (c.len(), d.shot.defects.len());
        if worse(&left, &next) > worse(checks, draft) {
            self.back(
                run,
                Some(&fresh),
                tr(
                    "La correzione ha superato meno controlli.",
                    "The correction passed fewer checks.",
                ),
            )?;
            return self.outcome(run, checks, "restored");
        }
        self.outcome(&fresh, &left, "corrected")
    }

    fn back(&self, run: &str, from: Option<&str>, why: &str) -> R<()> {
        self.update(|_, doc| {
            if let Some(from) = from {
                doc.history
                    .push(json!({"from":from,"to":run,"reason":why,"round":doc.round}));
            }
            doc.active_version = Some(run.to_owned());
            doc.state = Stage::Review;
            Ok(())
        })
    }
    fn outcome(&self, run: &str, checks: &[String], review: &str) -> R<()> {
        self.update(|_, doc| {
            doc.atelier.get_or_insert_default().outcome = Some(Outcome {
                run_id: run.to_owned(),
                checks: checks.to_vec(),
                review: review.into(),
            });
            Ok(())
        })
    }

    /// Repeat the decisive comparison the other way round. If the answer moves
    /// with the order, taste was a coin toss and measured facts decide.
    fn decide(&self, finalists: &[String], first: &Advice) -> R<Decision> {
        let best = finalists[0].clone();
        if finalists.len() < 2 {
            return Ok(Decision {
                board_id: best,
                reason: first.reason.clone(),
                confirmed: false,
            });
        }
        let place = |id: &String| {
            first
                .views
                .iter()
                .find(|v| v.board_id.as_ref() == Some(id))
                .map_or(0, |v| v.place)
        };
        let mut entrants = finalists.to_vec();
        entrants.sort_by_key(|id| std::cmp::Reverse(place(id)));
        let entrants: Vec<_> = entrants.into_iter().map(Some).collect();
        let second = self.compare(&entrants)?;
        if second.board_id.as_ref() == Some(&best) {
            return Ok(Decision {
                board_id: best,
                reason: first.reason.clone(),
                confirmed: true,
            });
        }
        let s = self.p.store()?;
        let doc = explore::load(&s, self.sid)?;
        let score = |id: &String| -> R<(usize, usize)> {
            let page = s.studio_layout(
                doc.board(id)?
                    .layouts
                    .get("page")
                    .ok_or("PAGE_PROPOSAL_REQUIRED")?,
            )?;
            let doubts = [first, &second]
                .iter()
                .flat_map(|a| &a.views)
                .filter(|v| v.board_id.as_ref() == Some(id))
                .map(|v| usize::from(v.generic) + usize::from(!v.finished))
                .sum();
            Ok((page["defects"].as_array().map_or(0, Vec::len), doubts))
        };
        // Equal facts keep the first recommendation.
        let winner = if score(&finalists[1])? < score(&best)? {
            finalists[1].clone()
        } else {
            best
        };
        Ok(Decision {
            board_id: winner,
            reason: tr("Le due proposte migliori si equivalgono: ho scelto quella con meno difetti misurati.", "The two best proposals are equally good: I chose the one with fewer measured defects.").into(),
            confirmed: false,
        })
    }
}

pub(in crate::studio) fn realize(p: &Project, s: Store, doc: Studio, order: Order) -> R<Value> {
    build_site(p, s, doc, order, &real())
}

pub(super) fn build_site(
    p: &Project,
    s: Store,
    doc: Studio,
    order: Order,
    tools: &Tools,
) -> R<Value> {
    doc.check(order.revision)?;
    let changing = doc.active_version.is_some();
    require(
        if changing {
            matches!(doc.state, Stage::Review | Stage::RevisionRequested)
        } else {
            matches!(doc.state, Stage::Selected)
        },
        "CHOICE_REQUIRED",
    )?;
    require(
        order.note.as_ref().map_or(!changing, |n| line(n)),
        "CHANGE_REQUEST_REQUIRED",
    )?;
    session(p, s, doc, order, tools, (CALLS, SECONDS), |job| {
        job.finish()
    })
}

pub(in crate::studio) fn delegate(p: &Project, s: Store, doc: Studio, order: Order) -> R<Value> {
    choose(p, s, doc, order, &real())
}

pub(super) fn choose(p: &Project, s: Store, doc: Studio, order: Order, tools: &Tools) -> R<Value> {
    doc.exploring(order.revision)?;
    let advice = doc
        .atelier
        .as_ref()
        .and_then(|a| a.advice.as_ref())
        .ok_or("ADVICE_REQUIRED")?;
    let best = advice.board_id.clone().ok_or("NOTHING_RECOMMENDED")?;
    let mut finalists = vec![best.clone()];
    finalists.extend(
        advice
            .views
            .iter()
            .filter_map(|v| v.board_id.clone())
            .find(|id| *id != best),
    );
    session(p, s, doc, order, tools, (1, 420), |job| {
        let doc = explore::load(&job.p.store()?, job.sid)?;
        let advice = doc
            .atelier
            .and_then(|a| a.advice)
            .ok_or("ADVICE_REQUIRED")?;
        let decision = job.decide(&finalists, &advice)?;
        job.update(|s, doc| {
            gallery::choose(s, doc, decision.board_id.clone(), Actor::System)?;
            doc.atelier.get_or_insert_default().decision = Some(decision);
            Ok(())
        })
    })
}
