//! The whole path from a terminal, for people who ask their own AI client:
//! `site` proposes, builds the chosen page and leaves it in a folder.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};

pub(super) fn help() -> &'static str {
    tr(
        "  site --url INDIRIZZO --text RICHIESTA --provider codex|claude|ollama [--model NOME] [--effort LIVELLO] --confirm   guarda il sito e prepara tre proposte\n  site --work ID                                      a che punto è\n  site --work ID --choose 1|2|3|best --confirm        costruisce la proposta e la consegna in una cartella\n  site --work ID --text MODIFICA --confirm            corregge il sito finito\n  site --work ID --reject MOTIVO --confirm            scarta tutto e riparte dal motivo\n  Con --confirm il contenuto pubblico del sito viene inviato alla tua AI.",
        "  site --url ADDRESS --text REQUEST --provider codex|claude|ollama [--model NAME] [--effort LEVEL] --confirm   looks at the site and prepares three proposals\n  site --work ID                                      where the work is\n  site --work ID --choose 1|2|3|best --confirm        builds the proposal and delivers it in a folder\n  site --work ID --text CHANGE --confirm              corrects the finished site\n  site --work ID --reject REASON --confirm            discards everything and starts again from the reason\n  With --confirm the public content of the site is sent to your AI.",
    )
}

pub(super) struct Ask<'a> {
    pub url: Option<&'a str>,
    pub text: Option<&'a str>,
    pub work: Option<&'a str>,
    pub choose: Option<&'a str>,
    pub reject: Option<&'a str>,
    pub provider: Option<&'a str>,
    pub model: Option<&'a str>,
    pub effort: Option<&'a str>,
    pub confirm: bool,
}

struct Work {
    project: String,
    session: String,
}

impl Work {
    fn studio(&self, command: Value) -> R<Value> {
        app::dispatch(
            "studio",
            &json!({"project_id":self.project,"session_id":self.session,"command":command}),
        )
    }
    fn get(&self) -> R<Value> {
        self.studio(json!({"action":"get"}))
    }
    /// One step of the path, always on the latest state.
    fn go(&self, action: &str, more: Value) -> R<Value> {
        let mut command = json!({"action":action,"revision":self.get()?["revision"]});
        for (key, value) in more.as_object().into_iter().flatten() {
            if !value.is_null() {
                command[key] = value.clone();
            }
        }
        self.studio(command)
    }

    fn tell(&self, doc: &Value, delivered: Option<&Value>) -> R<Value> {
        let id = format!("{}:{}", self.project, self.session);
        let advice = &doc["atelier"]["advice"];
        let last = &doc["explorations"]
            .as_array()
            .and_then(|v| v.last().cloned());
        let last = last.as_ref().unwrap_or(&Value::Null);
        let receipts = || {
            doc["explorations"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|e| e["receipts"].as_array().into_iter().flatten())
        };
        let mut out = json!({"work":id,"state":doc["state"],
            "requests":receipts().count(),"tokens":receipts().filter_map(|r| r["tokens"].as_u64()).sum::<u64>()});
        if last["status"] == "running" {
            out["working_on"] = last["step"].clone();
            return Ok(out);
        }
        if !doc["active_version"].is_null() {
            out["site"] = json!({"checks_failed":doc["atelier"]["outcome"]["checks"],"last_look":doc["atelier"]["outcome"]["review"]});
            if let Some(d) = delivered {
                out["folder"] = d["path"].clone();
            }
            return Ok(out);
        }
        let folder = home()?.join("gallery").join(&self.session);
        private(folder.parent().ok_or("INVALID_OUTPUT_PATH")?)?;
        private(&folder)?;
        let picture = |id: &str, name: String, frame: &str| -> R<Value> {
            let file = folder.join(name);
            if !file.exists() {
                let reply = self.studio(json!({"action":"picture","id":id,"frame":frame}))?;
                atomic(
                    &file,
                    &STANDARD.decode(reply["png"].as_str().ok_or("UNKNOWN_FRAME")?)?,
                )?;
            }
            let file = file.to_string_lossy();
            Ok(json!(file.strip_prefix(r"\\?\").unwrap_or(&file)))
        };
        let mut rows = vec![];
        for (i, board) in doc["boards"].as_array().into_iter().flatten().enumerate() {
            let id = text(board, "id")?;
            let view = advice["views"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|v| v["board_id"] == id);
            rows.push(json!({"number":i+1,"title":board["title"],"idea":board["concept"],
                "recommended":advice["board_id"]==id,"chosen":doc["chosen"]==id,
                "strength":view.map(|v|&v["strength"]),"weakness":view.map(|v|&v["weakness"]),
                "desktop":picture(id,format!("{id}-desktop.png"),"desktop")?,"phone":picture(id,format!("{id}-phone.png"),"mobile")?}));
        }
        if !doc["atelier"]["site"].is_null() {
            out["original"] = picture("site", "original.png".into(), "desktop")?;
        }
        out["proposals"] = json!(rows);
        out["why"] = advice["reason"].clone();
        if let Some(reason) = last["reason"].as_str() {
            out["problem"] = json!(reason);
        }
        Ok(out)
    }
}

/// The proposal behind a number; none means `best`. A different one already
/// chosen is never built in its place.
fn wanted<'a>(doc: &'a Value, choice: &str) -> R<Option<&'a Value>> {
    if choice == "best" {
        return Ok(None);
    }
    let id = choice
        .parse::<usize>()
        .ok()
        .and_then(|n| n.checked_sub(1))
        .and_then(|n| doc["boards"].get(n))
        .map(|b| &b["id"])
        .ok_or("UNKNOWN_PROPOSAL")?;
    if !doc["chosen"].is_null() && doc["chosen"] != *id {
        return fail(tr(
            "ANOTHER_PROPOSAL_CHOSEN: hai già scelto un'altra proposta; per cambiare strada usa --reject",
            "ANOTHER_PROPOSAL_CHOSEN: you already chose another proposal; to change direction use --reject",
        ));
    }
    Ok(Some(id))
}

/// The client, model and effort of the last request, unless the person names
/// others. A level belongs to its model: naming another model drops it.
type Client<'a> = (&'a str, Option<&'a str>, Option<&'a str>);
fn client<'a>(ask: &Ask<'a>, last: &'a Value) -> R<Client<'a>> {
    let earlier = last["provider"].as_str();
    let provider = ask.provider.or(earlier).ok_or("PROVIDER_REQUIRED")?;
    let same = |key: &str| last[key].as_str().filter(|_| earlier == Some(provider));
    let level = same("effort").filter(|_| ask.model.is_none());
    Ok((
        provider,
        ask.model.or(same("asked_model")),
        ask.effort.or(level),
    ))
}

fn address(text: &str) -> String {
    if text.contains("://") {
        text.to_owned()
    } else {
        format!("https://{text}")
    }
}

pub(super) fn run(ask: &Ask) -> R<Value> {
    let kinds = [
        ask.choose.is_some(),
        ask.reject.is_some(),
        ask.text.is_some(),
    ];
    let steps = kinds.iter().filter(|v| **v).count();
    if ask.work.is_none() && (steps != 1 || ask.text.is_none()) {
        return fail(tr(
            "REQUEST_REQUIRED: scrivi cosa vuoi con --text e, se c'è, l'indirizzo con --url",
            "REQUEST_REQUIRED: say what you want with --text and, if there is one, the address with --url",
        ));
    }
    if ask.work.is_some() && (steps > 1 || ask.url.is_some()) {
        return fail("ONE_STEP_AT_A_TIME");
    }
    if steps == 1 && !ask.confirm {
        return fail("CONFIRM_REQUIRED");
    }
    let page = ask.url.map(address);
    let work = match ask.work {
        Some(id) => {
            let (project, session) = id.split_once(':').ok_or("UNKNOWN_WORK")?;
            Work {
                project: project.into(),
                session: session.into(),
            }
        }
        None => {
            let name = page
                .as_deref()
                .and_then(|p| p.split("://").nth(1)?.split('/').next())
                .unwrap_or(tr("Nuovo sito", "New site"));
            if ask.provider.is_none() {
                return fail("PROVIDER_REQUIRED");
            }
            let made = app::dispatch(
                "project.create",
                &json!({"name":name.trim_start_matches("www.")}),
            )?;
            let project = text(&made, "project_id")?.to_owned();
            let made = app::dispatch(
                "session.create",
                &json!({"project_id":project,"title":tr("Nuovo design", "New design")}),
            )?;
            let session = text(&made, "session_id")?.to_owned();
            app::dispatch(
                "message.send",
                &json!({"project_id":project,"session_id":session,"text":ask.text}),
            )?;
            let work = Work { project, session };
            // Known at once, so an interrupted client can come back to it.
            eprintln!("work {}:{}", work.project, work.session);
            work
        }
    };
    let doc = work.get()?;
    if steps == 0 {
        return work.tell(&doc, None);
    }
    // Later steps keep using the client the person chose at the start.
    let earlier = doc["explorations"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|e| e["receipts"].as_array().into_iter().flatten())
        .next_back()
        .unwrap_or(&Value::Null);
    let (provider, model, effort) = client(ask, earlier)?;
    let order = json!({"provider":provider,"model":model,"effort":effort,"confirm":true});
    let with = |key: &str, value: Value| {
        let mut v = order.clone();
        v[key] = value;
        v
    };
    if let Some(reason) = ask.reject {
        work.go("reject_all", json!({"reason":reason}))?;
        let doc = work.go("propose", order)?;
        return work.tell(&doc, None);
    }
    if ask.work.is_none() {
        let doc = work.go("propose", with("page", json!(page)))?;
        return work.tell(&doc, None);
    }
    if let Some(choice) = ask.choose {
        let board = wanted(&doc, choice)?;
        if doc["chosen"].is_null() {
            match board {
                Some(id) => work.go("choose", json!({"id":id}))?,
                None => work.go("delegate", order.clone())?,
            };
        }
        // A site already built only needs its folder.
        if doc["active_version"].is_null() {
            work.go("realize", order)?;
        }
    } else {
        work.go("realize", with("note", json!(ask.text)))?;
    }
    let doc = work.get()?;
    if doc["active_version"].is_null() {
        return work.tell(&doc, None);
    }
    let folder = work.go("deliver", json!({"confirm":true}))?;
    work.tell(&doc, Some(&folder))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_step_is_explicit_and_confirmed() {
        let ask = |url, text, work, choose, confirm| Ask {
            url,
            text,
            work,
            choose,
            reject: None,
            provider: Some("codex"),
            model: None,
            effort: None,
            confirm,
        };
        let error = |a: Ask| run(&a).unwrap_err().to_string();
        assert!(error(ask(Some("a.it"), None, None, None, true)).starts_with("REQUEST_REQUIRED"));
        assert_eq!(
            error(ask(Some("a.it"), Some("x"), None, None, false)),
            "CONFIRM_REQUIRED"
        );
        assert_eq!(
            error(ask(None, Some("x"), Some("a:b"), Some("best"), true)),
            "ONE_STEP_AT_A_TIME"
        );
        assert_eq!(
            error(ask(None, None, Some("ab"), None, false)),
            "UNKNOWN_WORK"
        );
        let doc = json!({"boards":[{"id":"a"},{"id":"b"}],"chosen":"a"});
        assert_eq!(wanted(&doc, "1").unwrap(), Some(&json!("a")));
        assert_eq!(wanted(&doc, "best").unwrap(), None);
        assert!(
            wanted(&doc, "2")
                .unwrap_err()
                .to_string()
                .starts_with("ANOTHER_PROPOSAL_CHOSEN")
        );
        assert!(wanted(&doc, "3").is_err());
        let last = json!({"provider":"ollama","asked_model":"llava","effort":"max"});
        let mut later = ask(None, None, Some("a:b"), Some("1"), true);
        later.provider = None;
        assert_eq!(
            client(&later, &last).unwrap(),
            ("ollama", Some("llava"), Some("max"))
        );
        later.model = Some("other");
        assert_eq!(
            client(&later, &last).unwrap(),
            ("ollama", Some("other"), None)
        );
        later.model = None;
        later.provider = Some("codex");
        assert_eq!(client(&later, &last).unwrap(), ("codex", None, None));
        assert_eq!(address("esempio.it"), "https://esempio.it");
        assert_eq!(address("http://esempio.it"), "http://esempio.it");
    }
}
