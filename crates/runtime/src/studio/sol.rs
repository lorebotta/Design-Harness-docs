//! Explicit synthetic trials only. This module is absent in application builds.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use design_harness_providers::sol as codex;
use std::time::{Duration, Instant};

#[test]
fn plan_cannot_override_project_revocation() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("settings.json");
    let cancel = temp.path().join("stop-work");
    let mut options =
        json!({"allow_remote":true,"offline":false,"provider":"codex","model":codex::MODEL});
    assert!(!interrupted(&cancel));
    crate::put(&path, &options).unwrap();
    assert!(!interrupted(&cancel));
    for (field, value) in [
        ("offline", json!(true)),
        ("allow_remote", json!(false)),
        ("provider", json!("claude")),
        ("model", json!("another")),
    ] {
        let mut changed = options.clone();
        changed[field] = value;
        crate::put(&path, &changed).unwrap();
        assert!(interrupted(&cancel), "{field}");
    }
    std::fs::write(&path, "{").unwrap();
    assert!(interrupted(&cancel));
    options["model"] = json!("");
    crate::put(&path, &options).unwrap();
    assert!(!interrupted(&cancel));
    std::fs::write(&cancel, []).unwrap();
    assert!(interrupted(&cancel));
}

// A fresh synthetic profile has an explicit per-session opt-in and no saved
// project settings. Any later project-level restriction takes precedence.
fn interrupted(cancel: &Path) -> bool {
    if cancel.try_exists().unwrap_or(true) {
        return true;
    }
    let Some(dir) = cancel.parent() else {
        return true;
    };
    let file = dir.join("settings.json");
    match file.try_exists() {
        Ok(false) => false,
        Ok(true) => !crate::get(&file).is_ok_and(|settings| {
            settings["allow_remote"] == true
                && settings["offline"] == false
                && settings["provider"] == "codex"
                && (settings["model"].is_null()
                    || settings["model"] == ""
                    || settings["model"] == codex::MODEL)
        }),
        Err(_) => true,
    }
}

pub(super) fn infer(job: &Value, deadline: Instant, cancel: &Path) -> R<Value> {
    require(
        job["model"] == codex::MODEL && job["effort"] == codex::EFFORT,
        "CODEX_MODEL_CHANGED",
    )?;
    let sentinel = cancel.to_owned();
    let result = codex::trial(Some(job.clone()), deadline, move || interrupted(&sentinel))
        .map_err(|e| e.code)?;
    require(!interrupted(cancel), "CODEX_CANCELLED")?;
    require(
        result["ordinary_usage_after"] == true,
        "CODEX_PLAN_UNAVAILABLE",
    )?;
    Ok(result)
}

fn sample(x: u32, y: u32) -> Vec<u8> {
    board_render::render(
        &json!({"width":512,"height":512,"layers":[
            {"type":"rect","x":0,"y":0,"width":512,"height":512,"fill":"#fcfcfc"},
            {"type":"rect","x":x,"y":y,"width":96,"height":96,"fill":"#0062cd"}
        ]}),
        &BTreeMap::new(),
    )
    .unwrap()
}

#[test]
#[ignore = "explicit two-turn Codex ChatGPT plan trial on synthetic PNGs"]
fn vision() {
    let dir = tempfile::tempdir().unwrap();
    let deadline = Instant::now() + Duration::from_secs(180);
    let cancel = dir.path().join("cancel");
    let a = sample(56, 360);
    let b = sample(360, 56);
    for (first, second, expected) in [
        (&a, &b, ["bottom left", "top right"]),
        (&b, &a, ["top right", "bottom left"]),
    ] {
        let job = json!({"model":codex::MODEL,"effort":codex::EFFORT,"images":[STANDARD.encode(first),STANDARD.encode(second)],
           "prompt":r#"Look at the two PNG files in the exact order supplied. For each, locate the only coloured square in one corner. Return only the JSON object {"positions":["...","..."]} in input order. Use bottom left, bottom right, top left or top right."#});
        let reply = infer(&job, deadline, &cancel).unwrap();
        let data: Value = serde_json::from_str(text(&reply, "text").unwrap()).unwrap();
        assert_eq!(data, json!({"positions":expected}));
        assert_eq!(reply["model"], codex::MODEL);
        assert_eq!(reply["effort"], codex::EFFORT);
        assert_eq!(reply["images"], 2);
        eprintln!(
            "{}",
            json!({"model":reply["model"],"effort":reply["effort"],"positions":expected,
            "input":reply["input_tokens"],"output":reply["output_tokens"],"ordinary_usage_after":reply["ordinary_usage_after"]})
        );
    }
}
pub(super) fn direct(packet: &Value) -> String {
    let assets = packet["references"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["role"] == "asset")
        .map(|r| json!({"id":r["id"],"content":r["content"],"material":r["material"]}))
        .collect::<Vec<_>>();
    let data = json!({"brief":packet["brief"],"max_studies":packet["max_studies"],"references":assets,
        "fonts":packet["fonts"],"site_fonts":packet["site_fonts"],"required_materials":packet["required_materials"]});
    format!(
        "{}\nProtocollo per la prova. Il coordinatore ha già legato l'incarico alla versione. Ometti assignment. Restituisci SOLO un oggetto JSON con l'unica chiave studies. Usa methods vuoto, uno o più nomi dall'elenco fonts e nessun id ripetuto. Rispondi in italiano.\n{data}",
        include_str!("../../../../prompts/director.md")
    )
}

pub(super) fn prepare(
    job: &mut Value,
    role: &str,
    doc: &Studio,
    s: &Store,
    extend: Option<&frames::Target>,
    study_id: Option<&str>,
) -> R<()> {
    let prompt = job["prompt"].as_str().ok_or("INVALID_PROMPT")?;
    let mut prompt = prompt.to_owned();
    if let Some(target) = extend {
        let board = doc.board(&target.id)?;
        // A mobile reflow shares the opening's content. A subsequent state
        // must be composed from the observed screen and the visitor's action.
        if target.frame == "mobile" {
            let source = s.studio_layout(board.layouts.get("desktop").ok_or("MISSING_LAYOUT")?)?;
            prompt.push_str(&format!("\nLivelli originali del desktop come dati. Ricomponi la vista richiesta, preservando testi, gerarchia e contrasto.\n{source}"));
        }
    } else if let Some(key) = study_id {
        let st = doc.study(key)?;
        require(!st.text_only, "TEXT_ONLY_STUDY")?;
        prompt.push('\n');
        prompt.push_str(include_str!("../../../../prompts/board.md"));
        prompt.push_str(r#"
L'oggetto JSON deve avere esattamente title, concept, preserve, behavior (quattro stringhe), observations (array con una voce per ogni riferimento, chiavi id, detail, decision) e layout. Il titolo interno della tavola non deve comparire sul sito. Ogni osservazione deve indicare un elemento effettivamente visibile. Non trascrivere appunti interni."#);
    }
    if matches!(role, "author" | "extension") {
        prompt.push_str(r##"
Il formato di layout è {"width":W,"height":H,"layers":[...]}. Dimensioni in pixel. Ogni livello è un oggetto e ammette SOLTANTO le chiavi indicate, anche quelle dichiarate comuni. Un riquadro ha chiavi x,y,width,height intere, dimensioni positive. Usa i seguenti tipi.
- type "rect", riquadro e fill.
- type "path", d e fill. Solo tracciati M L Q C Z assoluti, coordinate esplicite dopo ogni comando.
- type "image", riquadro, file (nome image_id dell'asset), fit "contain".
- type "text", riquadro, fill, font (nome del file completo), size (corpo intero desiderato), minSize (intero da 16 a size), text (una riga), align (left, center o right); lang facoltativo (es. bg), solo se la lingua di quel testo è esplicita nel brief o nel materiale autorizzato, altrimenti omettilo.
Fill è un colore esadecimale #RRGGBB. Includi un fondo. Il testo inizia nella parte alta del suo riquadro, il font si riduce solo se necessario. Non lasciare che alcun testo, marchio o immagine venga tagliato o coperto dai livelli successivi. Non aggiungere pulsanti privi di funzione. Il contrasto deve rendere visibili i due campioni. Usa fino a 40 livelli. Nessun Markdown o testo fuori dal JSON."##);
    } else if role == "reviewer" {
        prompt.push_str("\nRispondi con un oggetto JSON di quattro chiavi stringa: evidence, effect, verdict (variant oppure distinct), next_question.");
    }
    require(prompt.len() <= 32768, "CONTEXT_SIZE_LIMIT")?;
    job["prompt"] = json!(prompt);
    job["model"] = json!(codex::MODEL);
    job["effort"] = json!(codex::EFFORT);
    Ok(())
}

pub(super) fn reply(output: &Value, job: &Value, input: u64, generated: u64) -> R<Value> {
    require(
        output["model"] == codex::MODEL
            && output["effort"] == codex::EFFORT
            && output["images"] == job["images"].as_array().ok_or("INVALID_IMAGES")?.len()
            && output["ordinary_usage_after"] == true
            && input > 0
            && generated > 0
            && generated <= job["max_new_tokens"].as_u64().unwrap_or(0)
            && input.saturating_add(generated) <= 65536,
        "CODEX_PROTOCOL",
    )?;
    let response = output["text"].as_str().ok_or("CODEX_PROTOCOL")?;
    require(response.len() <= 256 * 1024, "OUTPUT_LIMIT")?;
    serde_json::from_str(response).map_err(|_| "LOCAL_INVALID_ANSWER".into())
}

fn import_samples(p: &Project) {
    let mut store = p.store().unwrap();
    for (name, png) in [("logo", sample(56, 360)), ("photo", sample(360, 56))] {
        let record:design_harness_design::sources::Source=serde_json::from_value(json!({
            "client":p.key,"id":name,"image_id":format!("{name}.png"),"role":"asset",
            "origin":"Test sintetico", "sha256":digest(&png),
            "content":format!("Campione sintetico {name}"),"criterion":"Preservare il rapporto con i margini",
            "limits":"Intero, senza modifiche.","permissions":{"local":true,"index":true,"vision":true,"external":true},
            "material":{"kind":name,"identification":format!("Campione sintetico {name}"),
               "metadata_url":format!("https://example.org/{name}"),"license":"Solo per la prova sintetica",
               "modify":false,"website":true,"distribute":false}
        })).unwrap();
        record.validate().unwrap();
        library::save_material(&mut store, record, png).unwrap();
    }
}

fn run(p: &Project, sid: &str, mut req: Value) -> Value {
    let doc = dispatch(p, sid, &json!({"action":"get"})).unwrap();
    req["action"] = json!("explore");
    req["revision"] = doc["revision"].clone();
    req["engine"] = json!("codex_sol");
    req["max_seconds"] = json!(600);
    req["max_new_tokens"] = json!(16384);
    let result = dispatch(p, sid, &req).unwrap();
    let run = result["explorations"].as_array().unwrap().last().unwrap();
    eprintln!("{run}");
    export_frames(p, sid, run);
    assert!(result["chosen"].is_null());
    assert_eq!(result["versions"], json!([]));
    result
}

fn export_frames(p: &Project, sid: &str, run: &Value) {
    for r in run["receipts"].as_array().unwrap() {
        if r["status"] != "accepted" {
            continue;
        }
        assert_eq!(r["model"], codex::MODEL);
        assert_eq!(r["effort"], codex::EFFORT);
        if r["frame"].is_null() {
            continue;
        }
        let pic = dispatch(
            p,
            sid,
            &json!({"action":"picture","id":r["board_id"],"frame":r["frame"]}),
        )
        .unwrap();
        assert_eq!(pic["sha256"], r["frame_sha256"]);
        let home = PathBuf::from(std::env::var_os("DESIGN_HARNESS_HOME").unwrap());
        let bytes = STANDARD.decode(pic["png"].as_str().unwrap()).unwrap();
        assert_eq!(digest(&bytes), pic["sha256"]);
        let folder = home.join("frames");
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join(format!(
            "{}-{}.png",
            r["board_id"].as_str().unwrap(),
            r["frame"].as_str().unwrap()
        ));
        if file.exists() {
            assert_eq!(std::fs::read(file).unwrap(), bytes);
        } else {
            std::fs::File::create_new(file)
                .unwrap()
                .write_all(&bytes)
                .unwrap();
        }
    }
}

const BRIEF: &str = "Mostra di stampe «Carta e inchiostro», domenica alle 17. Il visitatore deve poter scegliere una stampa e guardare il formato. Due prove disponibili: Prima tiratura, 20 × 30 cm, e Seconda tiratura, 50 × 70 cm. Usa il marchio e la fotografia allegati. Sono due campioni grafici sintetici per verificare il flusso. Il sito è in italiano.";

// Resume only the two exact, already generated openings of a synthetic trial.
// The external sender cannot supply a replacement brief, source or layout.
#[test]
#[ignore = "explicit continuation of a synthetic Codex trial"]
fn resume_after_openings() {
    let token: Value =
        serde_json::from_str(&std::env::var("DESIGN_HARNESS_TRIAL_OPENINGS").unwrap()).unwrap();
    let p = crate::project(id(&token, "project_id").unwrap()).unwrap();
    let sid = id(&token, "session_id").unwrap();
    let result = dispatch(&p, sid, &json!({"action":"get"})).unwrap();
    assert_eq!(result["brief"], BRIEF);
    assert_eq!(result["explorations"].as_array().unwrap().len(), 1);
    assert_eq!(result["explorations"][0]["status"], "completed");
    assert_eq!(result["explorations"][0]["request"]["engine"], "codex_sol");
    assert_eq!(result["boards"].as_array().unwrap().len(), 2);
    assert!(result["chosen"].is_null());
    assert_eq!(result["history"], json!([]));
    let expected = [digest(&sample(56, 360)), digest(&sample(360, 56))];
    for (i, b) in result["boards"].as_array().unwrap().iter().enumerate() {
        assert_eq!(b["frames"]["desktop"]["sha256"], token["frames"][i]);
        let receipt = &result["explorations"][0]["receipts"][i + 1];
        assert_eq!(receipt["frame_sha256"], token["frames"][i]);
        assert_eq!(receipt["board_id"], b["id"]);
        assert_eq!(receipt["model"], codex::MODEL);
        assert_eq!(receipt["effort"], codex::EFFORT);
        assert_eq!(b["notes"], json!([]));
        let selected = &result["studies"][i]["sources"];
        assert_eq!(selected.as_array().unwrap().len(), 2);
        for hash in &expected {
            assert!(
                selected
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|a| a["sha256"] == *hash)
            );
        }
    }
    export_frames(&p, sid, &result["explorations"][0]);
    finish(&p, sid, &result);
}

fn fresh_trial() {
    if std::env::var("DESIGN_HARNESS_CODEX_TRIAL").as_deref() != Ok("gpt-6.2-sol:high") {
        panic!("Explicit trial required");
    }
    fresh_home();
}

fn fresh_home() {
    let home = PathBuf::from(std::env::var_os("DESIGN_HARNESS_HOME").unwrap());
    assert!(home.is_absolute() && home.file_name().unwrap() == "synthetic-sol" && !home.exists());
}

#[test]
#[ignore = "explicit Codex ChatGPT plan trial on a fresh synthetic study"]
fn studio_trial() {
    fresh_trial();
    let p = crate::register("Prova sintetica", None).unwrap();
    let sid = p.store().unwrap().add_session("Prova").unwrap();
    import_samples(&p);
    open(&p,&sid,BRIEF,Mode::Create,&json!({"allow_remote":true,"offline":false,"required_materials":["logo","photo"],"limits":{"calls":5}})).unwrap();
    let result = run(&p, &sid, json!({"max_calls":3,"max_studies":2}));
    finish(&p, &sid, &result);
}

// A simulated client action in a disposable integration test. The app has no
// automatic choice and this selection must never enter a human score.
#[test]
#[ignore = "explicit synthetic build with a simulated selection, up to seven Codex calls"]
fn build_trial() {
    fresh_trial();
    let (p, sid) = build_project(7);
    let mut result = run(&p, &sid, json!({"max_calls":3,"max_studies":2}));
    assert_eq!(result["boards"].as_array().unwrap().len(), 2);
    let first = result["boards"][0]["id"].clone();
    for frame in ["mobile", "interior", "interaction"] {
        result = run(
            &p,
            &sid,
            json!({"max_calls":1,"max_studies":0,"extend":{"id":first,"frame":frame}}),
        );
        assert!(result["boards"][0]["frames"][frame].is_object());
    }
    implement_choice(&p, &sid, result);
}

fn build_project(calls: usize) -> (Project, String) {
    let title = match calls {
        0 => "Verifica offline · scelta simulata",
        1 => "Tavole sintetiche salvate · scelta simulata",
        _ => "Prova sintetica · scelta simulata",
    };
    let p = crate::register(title, None).unwrap();
    let sid = p.store().unwrap().add_session("Prova di sviluppo").unwrap();
    import_samples(&p);
    let mut options =
        json!({"allow_remote":calls>0,"offline":calls==0,"required_materials":["logo","photo"]});
    if calls > 0 {
        options["limits"] = json!({"calls":calls});
    }
    let opened = open(&p, &sid, BRIEF, Mode::Create, &options).unwrap();
    let steps = json!([
        {"action":"click","role":"radio","name":"Prima tiratura"},
        {"action":"expectText","role":"status","name":"Formato scelto","value":"20 × 30 cm"},
        {"action":"click","role":"radio","name":"Seconda tiratura"},
        {"action":"expectText","role":"status","name":"Formato scelto","value":"50 × 70 cm"},
        {"action":"click","role":"radio","name":"Prima tiratura"},
        {"action":"expectText","role":"status","name":"Formato scelto","value":"20 × 30 cm"}
    ]);
    dispatch(
        &p,
        &sid,
        &json!({"action":"plan","revision":opened["revision"],"steps":steps}),
    )
    .unwrap();
    (p, sid)
}

// Original synthetic output of Build, saved without IDs, paths, receipts or
// credentials. Repaint from the layers on this machine and check every PNG.
// The replay never opens an existing project or charges a new authoring turn.
fn replay(p: &Project, sid: &str) -> Value {
    let fixture: Value = serde_json::from_str(include_str!("sol-views.json")).unwrap();
    let cases = fixture["proposals"].as_array().unwrap();
    let mut state = dispatch(p, sid, &json!({"action":"get"})).unwrap();
    for (i, sample) in cases.iter().enumerate() {
        let mut research = sample["study"].clone();
        research["action"] = json!("research");
        research["revision"] = state["revision"].clone();
        state = dispatch(p, sid, &research).unwrap();
        let mut compose = sample["board"].clone();
        compose["action"] = json!("compose");
        compose["study_id"] = state["studies"][i]["id"].clone();
        compose["revision"] = state["revision"].clone();
        compose["layout"] = sample["views"]["desktop"]["layout"].clone();
        state = dispatch(p, sid, &compose).unwrap();
        for (frame, view) in sample["views"].as_object().unwrap() {
            if frame != "desktop" {
                state = dispatch(
                    p,
                    sid,
                    &json!({"action":"extend","revision":state["revision"],
                    "id":state["boards"][i]["id"],"frame":frame,"layout":view["layout"]}),
                )
                .unwrap();
            }
            assert_eq!(
                state["boards"][i]["frames"][frame]["sha256"],
                view["sha256"]
            );
        }
    }
    assert_eq!(state["explorations"], json!([]));
    assert!(state["chosen"].is_null());
    state
}

#[test]
#[ignore = "explicit one-turn development test on five saved synthetic frames"]
fn develop_trial() {
    fresh_trial();
    let (p, sid) = build_project(1);
    let state = replay(&p, &sid);
    implement_choice(&p, &sid, state);
}

fn replay_child() -> bool {
    if std::env::var_os("HARNESS_REPLAY_SUBTEST").is_none() {
        let home = tempfile::tempdir().unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--ignored",
                "--exact",
                std::thread::current().name().unwrap(),
            ])
            .env("DESIGN_HARNESS_HOME", home.path())
            .env("HARNESS_REPLAY_SUBTEST", "1")
            .status()
            .unwrap();
        assert!(status.success());
        return false;
    }
    true
}

#[test]
#[ignore = "requires compositor, synthetic return, no model"]
fn reject_external_resource() {
    if !replay_child() {
        return;
    }
    let (p, sid) = build_project(1);
    let result = replay(&p, &sid);
    let first = &result["boards"][0]["id"];
    let state = dispatch(
        &p,
        &sid,
        &json!({"action":"choose","id":first,"revision":result["revision"]}),
    )
    .unwrap();
    for action in [
        json!({"inspect":"missing","viewport":"390x844"}),
        json!({"revise":"missing"}),
    ] {
        let s = p.store().unwrap();
        let state: Studio = serde_json::from_value(s.studio(&sid).unwrap().unwrap()).unwrap();
        let request=serde_json::from_value(json!({"revision":state.revision,"develop":action,
           "engine":"codex_sol","max_calls":1,"max_studies":0,"max_new_tokens":1024,"max_seconds":60})).unwrap();
        let err = explore::start(&p, s, state, request, |_, _, _| {
            panic!("rejected before dispatch")
        })
        .unwrap_err();
        assert_eq!(err.to_string(), "VERSION_NOT_ACTIVE");
    }
    let s = p.store().unwrap();
    let doc = serde_json::from_value(s.studio(&sid).unwrap().unwrap()).unwrap();
    let req = serde_json::from_value(json!({"revision":state["revision"],"develop":first,
        "engine":"codex_sol","max_calls":1,"max_studies":0,"max_new_tokens":1024,"max_seconds":60}))
    .unwrap();
    let rejected=explore::start(&p,s,doc,req,|input,_,_|{
        assert_eq!(input["images"].as_array().unwrap().len(),4);
        Ok(json!({"model":codex::MODEL,"effort":codex::EFFORT,"images":4,"ordinary_usage_after":true,
         "input_tokens":800,"output_tokens":30,"text":json!({"html":"<html><img src='https://example.invalid/blocked.png'></html>"}).to_string()}))
    }).unwrap();
    assert_eq!(rejected["explorations"][0]["reason"], "EXTERNAL_RESOURCE");
    assert_eq!(rejected["versions"], json!([]));
    assert_eq!(rejected["chosen"], *first);
    assert!(!rejected.to_string().contains("blocked.png"));
}

#[test]
#[ignore = "offline replay of an actual synthetic HTML answer and its original plan"]
fn verify_saved_trial() {
    fresh_home();
    let (p, sid) = build_project(0);
    saved_site(&p, &sid);
}

fn saved_site(p: &Project, sid: &str) -> Value {
    let state = replay(p, sid);
    let selected = choose_first(p, sid, state);
    let fixture: Value = serde_json::from_str(include_str!("sol-views.json")).unwrap();
    let code = &fixture["implementation"];
    assert_eq!(
        digest(code["html"].as_str().unwrap().as_bytes()),
        code["sha256"]
    );
    let built = dispatch(
        p,
        sid,
        &json!({"action":"implement","revision":selected["revision"],
        "board_id":selected["chosen"],"html":code["html"]}),
    )
    .unwrap();
    assert_eq!(built["explorations"], json!([]));
    check_version(&built, &selected["chosen"], &code["sha256"]);
    built
}

#[test]
#[ignore = "explicit synthetic comparison, at most one diagnosis and one revision"]
fn review_trial() {
    fresh_trial();
    let (p, sid) = build_project(2);
    let built = saved_site(&p, &sid);
    let revised = dispatch(&p, &sid, &review_command(&built)).unwrap();
    check_review(&p, &sid, &built, &revised);
}

fn review_command(built: &Value) -> Value {
    json!({"action":"explore","revision":built["revision"],
        "develop":{"inspect":built["active_version"],"viewport":"390x844","revise_on_diagnosis":true},
        "engine":"codex_sol","max_calls":2,"max_studies":0,"max_new_tokens":16384,"max_seconds":900})
}

fn check_review(p: &Project, sid: &str, built: &Value, revised: &Value) {
    let parent = &built["active_version"];
    let viewport = "390x844";
    let run = revised["explorations"].as_array().unwrap().last().unwrap();
    eprintln!("{run}");
    assert_eq!(run["status"], "completed");
    let receipt = &run["receipts"][0];
    assert_eq!(receipt["role"], "inspector");
    assert_eq!(receipt["images"], 2);
    assert_eq!(&receipt["run_id"], parent);
    let before = &revised["versions"][0];
    let mut unchanged = before.clone();
    unchanged["diagnosis"] = Value::Null;
    assert_eq!(unchanged, built["versions"][0]);
    if receipt["verdict"] == "keep" || receipt["verdict"] == "insufficient" {
        if receipt["verdict"] == "insufficient" {
            assert!(receipt["missing"].as_str().is_some_and(line));
        }
        assert!(before["diagnosis"].is_null());
        assert_eq!(run["receipts"].as_array().unwrap().len(), 1);
        assert_eq!(revised["versions"].as_array().unwrap().len(), 1);
        return;
    }
    assert_eq!(receipt["verdict"], "revise");
    assert_eq!(before["diagnosis"]["author"], "agent");
    assert_eq!(before["diagnosis"]["sha256"], receipt["attachments"][1]);
    assert_eq!(run["receipts"].as_array().unwrap().len(), 2);
    let revision = &run["receipts"][1];
    assert_eq!(revision["role"], "reviser");
    assert_eq!(revision["images"], 2);
    assert_eq!(revision["attachments"], receipt["attachments"]);
    assert_eq!(revised["versions"].as_array().unwrap().len(), 2);
    let after = &revised["versions"][1];
    assert_eq!(&after["parent"], parent);
    assert_eq!(after["board_id"], before["board_id"]);
    assert_eq!(after["sha256"], revision["entry_sha256"]);
    assert_ne!(after["sha256"], before["sha256"]);
    assert_eq!(after["technical"], "PASS");
    assert!(after["personal"].is_null() && after["professional"].is_null());
    assert_eq!(after["captures"].as_array().unwrap().len(), 6);
    let images = dispatch(
        p,
        sid,
        &json!({"action":"compare","run_id":after["run_id"],"viewport":viewport}),
    )
    .unwrap();
    assert_eq!(images["before"]["sha256"], receipt["attachments"][1]);
    eprintln!(
        "{}",
        json!({"before":images["before"]["sha256"],"after":images["after"]["sha256"]})
    );
}

#[test]
#[ignore = "requires compositor and browser, synthetic returns only"]
fn replay_review() {
    if !replay_child() {
        return;
    }
    let (p, sid) = build_project(3);
    let built = saved_site(&p, &sid);
    // Use the ordinary preparation and permission checks with a local test double.
    let run = |cmd: Value, infer: fn(&Value, Instant, &Path) -> R<Value>| {
        let s = p.store().unwrap();
        let mut state: Studio = serde_json::from_value(s.studio(&sid).unwrap().unwrap()).unwrap();
        build::refresh(&s, &mut state).unwrap();
        let Command::Explore(req) = serde_json::from_value(cmd).unwrap() else {
            unreachable!()
        };
        explore::start(&p, s, state, req, infer)
    };
    for (field, val, reason) in [
        ("viewport", json!("320x720"), "NO_MATCHING_OPENING"),
        ("revise_on_diagnosis", json!(false), "STUDY_BUDGET"),
    ] {
        let mut cmd = review_command(&built);
        cmd["develop"][field] = val;
        assert_eq!(
            run(cmd, |_, _, _| panic!("premature inference"))
                .unwrap_err()
                .to_string(),
            reason
        );
    }
    let kept = run(review_command(&built), |job, _, _| {
        assert!(!job["prompt"].as_str().unwrap().contains("<html"));
        assert_eq!(job["max_new_tokens"], 2048);
        simulated_answer(json!({"verdict":"keep"}))
    })
    .unwrap();
    check_review(&p, &sid, &built, &kept);
    let revised = run(review_command(&kept), replay_review_turn).unwrap();
    check_review(&p, &sid, &kept, &revised);
    assert_eq!(revised["versions"].as_array().unwrap().len(), 2);
    let exhausted = run(review_command(&revised), |_, _, _| panic!("over budget")).unwrap_err();
    assert_eq!(exhausted.to_string(), "CALL_LIMIT");
}

fn replay_review_turn(job: &Value, _: Instant, _: &Path) -> R<Value> {
    let prompt = job["prompt"].as_str().unwrap();
    let data: Value = serde_json::from_str(prompt.lines().last().unwrap()).unwrap();
    assert_eq!(job["images"].as_array().unwrap().len(), 2);
    if let Some(html) = data["html"].as_str() {
        assert_eq!(job["max_new_tokens"], 16384);
        assert_eq!(data["diagnosis"]["problem"], "Fasce vuote");
        // Exact one-line CSS delta returned in the synthetic Review trial.
        let after = html.replacen(
            ".photo img{display:block;width:100%;",
            ".photo img{display:block;width:100%;height:auto;",
            1,
        );
        assert_eq!(
            digest(after.as_bytes()),
            "a9ba4ee9b2a5d6de307bbde8172b833ce9e290b11971e48eb337cbf73b87474d"
        );
        simulated_answer(json!({"html":after}))
    } else {
        assert!(data.get("steps").is_none() && data.get("diagnosis").is_none());
        simulated_answer(
            json!({"verdict":"revise","problem":"Fasce vuote","effect":"Serve scorrere","preserve":"Foto intera"}),
        )
    }
}

fn simulated_answer(answer: Value) -> R<Value> {
    Ok(
        json!({"model":codex::MODEL,"effort":codex::EFFORT,"images":2,"ordinary_usage_after":true,
         "input_tokens":800,"output_tokens":30,"text":answer.to_string()}),
    )
}

#[test]
#[ignore = "synthetic website rights and existing model response, no external client"]
fn website_consent() {
    if !replay_child() {
        return;
    }
    let p = crate::register("Prova permessi", None).unwrap();
    let mut store = p.store().unwrap();
    let sid = store.add_session("Prova sul sito").unwrap();
    let mut permits = vec![];
    for (id, kind, allowed, png) in [
        ("logo", "logo", true, sample(56, 360)),
        ("photo", "photo", true, sample(360, 56)),
        ("private", "photo", false, sample(140, 90)),
        ("other", "photo", true, sample(200, 40)),
    ] {
        let approval: survey::Approval = serde_json::from_value(json!({"id":id,"kind":kind,
            "identification":format!("Risorsa {id}"),"license":"NOTE_PRIVATE","modify":false,
            "codex_vision":allowed}))
        .unwrap();
        let source = approval
            .source(
                &p.key,
                "https://original.example.org/",
                &digest(b"page"),
                &format!("https://original.example.org/{id}.png"),
                &digest(&png),
            )
            .unwrap();
        let saved = library::save_material(&mut store, source, png).unwrap();
        permits.push(json!({"id":id,"sha256":saved["sha256"]}));
    }
    drop(store);
    let opened = open(
        &p,
        &sid,
        BRIEF,
        Mode::Create,
        &json!({"required_materials":["photo","logo"],
        "offline":false,"allow_remote":true,"limits":{"calls":3}}),
    )
    .unwrap();
    assert_eq!(opened["missing_materials"], json!([]));
    let generic = dispatch(
        &p,
        &sid,
        &json!({"action":"commission","scope":{"external":true,"max_studies":1}}),
    )
    .unwrap();
    assert_eq!(generic["missing_materials"], json!(["photo", "logo"]));
    let run = |grants: Value, revision: &Value, advance: Option<&Value>| {
        let s = p.store().unwrap();
        let state = serde_json::from_value(s.studio(&sid).unwrap().unwrap()).unwrap();
        let request = if let Some(id) = advance {
            json!({"engine":"codex_sol","revision":revision,"max_calls":1,"max_studies":0,"max_new_tokens":2048,
              "max_seconds":90,"extend":{"id":id,"frame":"mobile"},"codex_materials":grants})
        } else {
            json!({"engine":"codex_sol","revision":revision,"max_calls":2,"max_studies":1,"max_new_tokens":2048,
               "max_seconds":90,"codex_materials":grants})
        };
        explore::start(
            &p,
            s,
            state,
            serde_json::from_value(request).unwrap(),
            website_turn,
        )
    };
    for grants in [
        json!([permits[0], permits[2]]),
        json!([permits[0], permits[0]]),
        json!([{"id":"photo","sha256":permits[0]["sha256"]}]),
    ] {
        assert_eq!(
            run(grants, &opened["revision"], None)
                .unwrap_err()
                .to_string(),
            "CODEX_MATERIAL_DENIED"
        );
    }
    for grants in [json!([]), json!([permits[1]])] {
        assert_eq!(
            run(grants, &opened["revision"], None)
                .unwrap_err()
                .to_string(),
            "MATERIAL_REQUIRED"
        );
    }
    let result = run(json!(&permits[..2]), &opened["revision"], None).unwrap();
    // The next task would send a composite containing both images.
    // The first task's permissions must not be inherited.
    for grants in [json!([]), json!([permits[0]])] {
        let err = run(
            grants,
            &result["revision"],
            Some(&result["boards"][0]["id"]),
        )
        .unwrap_err();
        assert_eq!(err.to_string(), "REFERENCE_NO_LONGER_ELIGIBLE");
    }
    let run = &result["explorations"][0];
    assert_eq!(run["status"], "completed", "{run}");
    assert_eq!(
        run["receipts"][1]["attachments"],
        json!([permits[0]["sha256"], permits[1]["sha256"]])
    );
    let case: Value = serde_json::from_str(include_str!("sol-views.json")).unwrap();
    assert_eq!(
        result["boards"][0]["frames"]["desktop"]["sha256"],
        case["proposals"][0]["views"]["desktop"]["sha256"]
    );
    assert_eq!(result["versions"], json!([]));
    let id = &result["studies"][0]["id"];
    let denied = dispatch(
        &p,
        &sid,
        &json!({"action":"context","id":id,"external":true}),
    )
    .unwrap_err();
    assert_eq!(denied.to_string(), "REFERENCE_NO_LONGER_ELIGIBLE");
}

fn website_turn(job: &Value, _: Instant, _: &Path) -> R<Value> {
    let input = job["prompt"].as_str().unwrap();
    for private in [
        "NOTE_PRIVATE",
        "original.example.org",
        "Risorsa other",
        "Risorsa private",
    ] {
        assert!(!input.contains(private));
    }
    assert!(input.contains("Risorsa logo") && input.contains("Risorsa photo"));
    let fixture: Value = serde_json::from_str(include_str!("sol-views.json")).unwrap();
    let sample = &fixture["proposals"][0];
    if job["images"].as_array().unwrap().is_empty() {
        let mut study = sample["study"].clone();
        study.as_object_mut().unwrap().remove("share_font_names");
        study["methods"] = json!([]);
        study["intent"] = json!({"opening":"Invito","action":"Selezione","identity":"Marchio","risk":"Contrasto"});
        let mut result = simulated_answer(json!({"studies":[study]}))?;
        result["images"] = json!(0);
        Ok(result)
    } else {
        let mut answer = sample["board"].clone();
        answer["layout"] = sample["views"]["desktop"]["layout"].clone();
        simulated_answer(answer)
    }
}

fn choose_first(p: &Project, sid: &str, result: Value) -> Value {
    let first = result["boards"][0]["id"].clone();
    let selected = dispatch(
        p,
        sid,
        &json!({"action":"choose","id":first,"revision":result["revision"]}),
    )
    .unwrap();
    assert_eq!(selected["versions"], json!([]));
    selected
}

fn implement_choice(p: &Project, sid: &str, result: Value) {
    let selected = choose_first(p, sid, result);
    let first = &selected["chosen"];
    let built=dispatch(p,sid,&json!({"action":"explore","revision":selected["revision"],"develop":first,
        "engine":"codex_sol","max_calls":1,"max_studies":0,"max_new_tokens":16384,"max_seconds":600})).unwrap();
    let run = built["explorations"].as_array().unwrap().last().unwrap();
    eprintln!("{run}");
    assert_eq!(run["status"], "completed");
    assert_eq!(run["receipts"][0]["images"], 4);
    check_version(&built, first, &run["receipts"][0]["entry_sha256"]);
}

fn check_version(built: &Value, first: &Value, entry: &Value) {
    let v = &built["versions"][0];
    eprintln!(
        "{}",
        json!({"technical":v["technical"],"captures":v["captures"].as_array().map(Vec::len)})
    );
    assert_eq!(built["versions"].as_array().unwrap().len(), 1);
    assert_eq!(&v["board_id"], first);
    assert_eq!(&v["sha256"], entry);
    assert_eq!(v["personal"], Value::Null);
    assert_eq!(v["professional"], Value::Null);
    assert_eq!(v["technical"], "PASS");
    assert_eq!(v["captures"].as_array().unwrap().len(), 6);
}

fn finish(p: &Project, sid: &str, result: &Value) {
    let boards = result["boards"].as_array().unwrap();
    assert!(!boards.is_empty());
    assert_eq!(result["explorations"][0]["receipts"][0]["role"], "director");
    for board in boards {
        assert_eq!(board["observations"].as_array().unwrap().len(), 2);
    }
    let first = &boards[0]["id"];
    if boards.len() == 2 {
        let reviewed = run(
            p,
            sid,
            json!({"max_calls":1,"max_studies":0,"review":[first,boards[1]["id"]]}),
        );
        assert_eq!(reviewed["contrasts"][0]["author"], "agent");
    }
    let extended = run(
        p,
        sid,
        json!({"max_calls":1,"max_studies":0,"extend":{"id":first,"frame":"mobile"}}),
    );
    assert_eq!(
        extended["boards"][0]["frames"]["desktop"],
        boards[0]["frames"]["desktop"]
    );
    assert_eq!(extended["boards"][0]["frames"]["mobile"]["width"], 390);
    assert_eq!(extended["explorations"][0]["status"], "completed");
}

// Two isolated studies, identical author instructions. Only the pixels of a
// non-reusable inspiration change. No side is named in the model's input.
#[test]
#[ignore = "explicit two-call Codex ChatGPT plan trial on a mirrored reference"]
fn reference_trial() {
    fresh_trial();
    let mut measurements = vec![];
    for x in [56, 360] {
        let p = crate::register("Prova del riferimento", None).unwrap();
        let sid = p.store().unwrap().add_session("Prova").unwrap();
        let png = sample(x, 208);
        let hash = digest(&png);
        let source = serde_json::from_value(json!({
            "client":p.key,"id":"esempio","image_id":"esempio.png","role":"inspiration",
            "origin":"Test sintetico","sha256":hash,"content":"Composizione astratta",
            "criterion":"Rapporto fra pieno e spazio libero","limits":"Solo studio. Non riprodurre né incorporare.",
            "permissions":{"local":true,"index":true,"vision":true,"external":true}
        })).unwrap();
        library::save_material(&mut p.store().unwrap(), source, png).unwrap();
        let brief = "Apertura per la mostra di incisioni «Margine», sabato alle 18. Azione «Vedi le opere». Scrivi il titolo Margine su un livello text dedicato. Il resto della composizione è libero.";
        open(
            &p,
            &sid,
            brief,
            Mode::Create,
            &json!({"allow_remote":true,"offline":false,"limits":{"calls":1}}),
        )
        .unwrap();
        let study = dispatch(&p, &sid, &json!({"action":"research","revision":1,"query":{"relation":"spazio"},
            "question":"Come usare per il titolo la metà della tavola lasciata libera nel riferimento, reinterpretando il peso del segno senza copiarlo? Il riquadro completo del titolo deve stare interamente nella metà libera.",
            "source_ids":["esempio"]})).unwrap();
        let result = run(
            &p,
            &sid,
            json!({"max_calls":1,"max_studies":1,"study_id":study["studies"][0]["id"]}),
        );
        let receipt = &result["explorations"][0]["receipts"][0];
        assert_eq!(receipt["status"], "accepted");
        assert_eq!(receipt["attachments"], json!([hash]));
        let store = p.store().unwrap();
        let board = &result["boards"][0];
        assert_eq!(board["observations"][0]["id"], "esempio");
        let mut layout = store
            .studio_layout(board["layouts"]["desktop"].as_str().unwrap())
            .unwrap();
        assert_eq!(layout["width"], 1440);
        let mut files = BTreeMap::new();
        let layers = layout["layers"].as_array_mut().unwrap();
        let mut titles = vec![];
        for (i, l) in layers.iter().enumerate() {
            assert_ne!(l["type"], "image");
            if l["type"] == "text" {
                let font = text(l, "font").unwrap();
                files.insert(font.to_owned(), fonts::load(&store, font, false).unwrap());
                if text(l, "text")
                    .unwrap()
                    .trim()
                    .eq_ignore_ascii_case("Margine")
                {
                    titles.push(i);
                }
            }
        }
        assert_eq!(titles.len(), 1);
        let title = layers.remove(titles[0]);
        let without = board_render::render(&layout, &files).unwrap();
        assert_ne!(digest(&without), receipt["frame_sha256"], "Invisible title");
        let left = title["x"].as_f64().unwrap();
        let right = left + title["width"].as_f64().unwrap();
        eprintln!(
            "{}",
            json!({"marker_x":x,"title_bounds":[left,right],"observation":board["observations"][0]})
        );
        measurements.push((receipt["prompt_sha256"].clone(), left, right));
    }
    assert!(measurements[0].0.is_string());
    assert_eq!(measurements[0].0, measurements[1].0);
    assert!(measurements[0].1 >= 720.0 && measurements[1].2 <= 720.0);
}
