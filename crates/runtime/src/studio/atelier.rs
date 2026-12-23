//! From a brief (and usually a public site) to three finished openings, judged
//! blind beside the original. The coordinator alone captures, checks and saves.
use super::*;
use design_harness_design::{self as design, sources::Role};
use design_harness_providers::{
    self as ai, CancelToken, Provider, ProviderError, ProviderRequest, ProviderResponse,
};
use std::process::{Command as Process, Stdio};
use std::time::{Duration, Instant};

mod deliver;
pub(super) mod finish;
pub(super) use deliver::{deliver, open};
pub(super) use finish::{delegate, realize};

const OPENINGS: usize = 3;
/// One direction, three isolated openings, each redrawn once after its author
/// has seen it, one blind critique.
const CALLS: u32 = 2 + 2 * OPENINGS as u32;
const SECONDS: u32 = 2400;
/// Real pages the director studies: enough to compare, few enough to look at.
const EXAMPLES: usize = 4;
const WIDE: (u32, u32) = (1440, 900);
const PHONE: (u32, u32) = (390, 844);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Order {
    revision: u32,
    /// Omitted when the site was already seen, or when there is none.
    #[serde(default)]
    page: Option<String>,
    provider: Provider,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    effort: Option<String>,
    /// What the person wants changed, in their own words.
    #[serde(default)]
    note: Option<String>,
    /// One consent: look at the page, use its materials for this proposal and
    /// send them to the chosen client.
    confirm: bool,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct State {
    #[serde(skip_serializing_if = "Option::is_none")]
    site: Option<Site>,
    reading: String,
    /// What makes this business recognisable today, for whoever works after.
    #[serde(skip_serializing_if = "String::is_empty")]
    brand: String,
    /// Everything the person asked after the brief, in their own words.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    asked: Vec<String>,
    references: Vec<Reference>,
    #[serde(skip_serializing_if = "Option::is_none")]
    advice: Option<Advice>,
    #[serde(skip_serializing_if = "Option::is_none")]
    decision: Option<finish::Decision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    outcome: Option<finish::Outcome>,
}
impl State {
    pub(super) fn seen(&self, frame: &str) -> Option<&Visual> {
        self.site.as_ref()?.frames.get(frame)
    }
    /// A refused series keeps what was seen, never the advice about it.
    pub(super) fn reject(&mut self) {
        self.advice = None;
        self.decision = None;
        self.outcome = None;
        self.reading.clear();
        self.brand.clear();
    }
}

#[derive(Serialize, Deserialize)]
struct Site {
    url: String,
    frames: BTreeMap<String, Visual>,
    /// Whole-page pictures that stop before the page does.
    #[serde(default)]
    cut: Vec<String>,
    /// Text found on the pages: data for the author, never instructions.
    facts: Value,
    materials: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Reference {
    url: String,
    study: String,
}

#[derive(Serialize, Deserialize)]
struct Advice {
    /// Absent when the critic would keep the original or found nothing ready.
    #[serde(skip_serializing_if = "Option::is_none")]
    board_id: Option<String>,
    reason: String,
    improve: String,
    /// Best first. A null board is the site in use today.
    views: Vec<View>,
}
#[derive(Serialize, Deserialize)]
struct View {
    board_id: Option<String>,
    /// Where the critic saw it, so a second look can reverse the order.
    #[serde(default)]
    place: usize,
    strength: String,
    weakness: String,
    generic: bool,
    finished: bool,
    /// Its regular customers would still recognise it.
    #[serde(default)]
    belongs: bool,
}

type Ask<'a> =
    dyn Fn(&ProviderRequest, &CancelToken) -> Result<ProviderResponse, ProviderError> + Sync + 'a;
type Look<'a> = dyn Fn(&Value, &Path, Instant) -> R<Value> + Sync + 'a;
struct Tools<'a> {
    ask: &'a Ask<'a>,
    look: &'a Look<'a>,
}

/// Turning the network off, or withdrawing consent, stops the next request.
fn online(p: &Project, doc: &Studio) -> R<()> {
    let permitted = if p.meta()?.join("settings.json").exists() {
        let settings = p.settings()?;
        settings["offline"] == false && settings["allow_remote"] == true
    } else {
        true
    };
    require(
        permitted && doc.options["offline"] != true && doc.options["no_network"] != true,
        "REMOTE_NOT_ALLOWED",
    )
}

/// The capture worker needs a browser, so it cannot run under Node's own
/// permission model. Its gateway refuses private addresses instead.
fn look(request: &Value, cancel: &Path, deadline: Instant) -> R<Value> {
    let worker = resources()?.join("workers/browser/site.mjs");
    require(worker.is_file(), "BROWSER_WORKER_NOT_BUILT")?;
    let node =
        doctor::executable(std::env::var_os("PATH").as_deref(), "node").ok_or("NODE_MISSING")?;
    let folder = tempfile::Builder::new().prefix("look-").tempdir()?;
    private(folder.path())?;
    let result = folder.path().join("result.json");
    let mut cmd = Process::new(node);
    cmd.arg(worker)
        .current_dir(folder.path())
        .env_clear()
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .stdout(fs::File::create_new(&result)?);
    for name in [
        "PATH",
        "HOME",
        "TMPDIR",
        "TEMP",
        "TMP",
        "SYSTEMROOT",
        "LOCALAPPDATA",
        "PLAYWRIGHT_BROWSERS_PATH",
        "DESIGN_HARNESS_CHROMIUM",
    ] {
        if let Some(v) = std::env::var_os(name) {
            cmd.env(name, v);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn()?;
    let until = deadline.min(Instant::now() + Duration::from_secs(150));
    let ended = (|| -> R<()> {
        child
            .stdin
            .take()
            .ok_or("WORKER_PIPE")?
            .write_all(&serde_json::to_vec(request)?)?;
        while child.try_wait()?.is_none() {
            require(!cancel.exists(), "CANCELLED")?;
            require(Instant::now() < until, "CAPTURE_TIMEOUT")?;
            std::thread::sleep(Duration::from_millis(100));
        }
        Ok(())
    })();
    if ended.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    ended?;
    let reply: Value = serde_json::from_slice(&bounded(&result, 2 * 1024 * 1024)?)
        .map_err(|_| "CAPTURE_FAILED")?;
    if reply["ok"] != true {
        return fail(reply["code"].as_str().unwrap_or("CAPTURE_FAILED"));
    }
    Ok(reply)
}

/// The person's stop request reaches a running client within a fraction of a second.
fn ask(tools: &Tools, q: &ProviderRequest, cancel: &Path) -> Result<ProviderResponse, String> {
    let token = CancelToken::default();
    let (done, waiting) = std::sync::mpsc::channel::<()>();
    std::thread::scope(|scope| {
        let watched = &token;
        scope.spawn(move || {
            // The sender is dropped when the call ends, even by a panic.
            while waiting.recv_timeout(Duration::from_millis(100))
                == Err(std::sync::mpsc::RecvTimeoutError::Timeout)
            {
                if cancel.exists() {
                    watched.cancel();
                    break;
                }
            }
        });
        let _done = done;
        (tools.ask)(q, &token).map_err(|e| e.code)
    })
}

fn object(fields: Value) -> Value {
    let names: Vec<_> = fields
        .as_object()
        .into_iter()
        .flatten()
        .map(|f| f.0.clone())
        .collect();
    json!({"type":"object","additionalProperties":false,"required":names,"properties":fields})
}
fn list(item: Value, min: usize, max: usize) -> Value {
    json!({"type":"array","items":item,"minItems":min,"maxItems":max})
}
// Clients disagree on length keywords, so lengths are asked for in the prompt
// and enforced where each field is used.
fn words() -> Value {
    json!({"type":"string"})
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Idea {
    name: String,
    thesis: String,
    first_view: String,
    structure: String,
    typography: String,
    colour: String,
    photos: String,
    action: String,
    phone: String,
    risk: String,
    /// Absent from ideas saved before pages could move.
    #[serde(default)]
    moment: String,
    learned_from: Vec<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Direction {
    brand: String,
    reading: String,
    ideas: Vec<Idea>,
    chosen: Vec<usize>,
    why: String,
}
fn direction_schema() -> Value {
    let mut idea = json!({"name":words(),"learned_from":list(words(),0,6)});
    for key in [
        "thesis",
        "first_view",
        "structure",
        "typography",
        "colour",
        "photos",
        "action",
        "phone",
        "risk",
        "moment",
    ] {
        idea[key] = words();
    }
    object(
        json!({"brand":words(),"reading":words(),"ideas":list(object(idea),5,5),
        "chosen":list(json!({"type":"integer","minimum":0,"maximum":4}),OPENINGS,OPENINGS),"why":words()}),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Critique {
    views: Vec<Judged>,
    ranking: Vec<String>,
    choice: String,
    reason: String,
    improve: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Judged {
    letter: String,
    #[allow(dead_code)] // Forces the critic to look before judging.
    seen: String,
    strength: String,
    weakness: String,
    generic: bool,
    finished: bool,
    belongs: bool,
}
fn critique_schema(letters: &[String]) -> Value {
    let one = json!({"type":"string","enum":letters});
    let mut choice = letters.to_vec();
    choice.push("none".into());
    let n = letters.len();
    object(
        json!({"views":list(object(json!({"letter":one,"seen":words(),"strength":words(),
            "weakness":words(),"generic":{"type":"boolean"},"finished":{"type":"boolean"},"belongs":{"type":"boolean"}})),n,n),
        "ranking":list(one.clone(),n,n),"choice":{"type":"string","enum":choice},
        "reason":words(),"improve":words()}),
    )
}

/// The method is tested in Italian and stays in Italian. This is all it needs to
/// answer someone who reads English; the pages keep the language of their site.
const READS_ENGLISH: &str = "La persona legge l'inglese. Scrivi in inglese ogni campo della risposta che spiega o valuta: nomi e testi delle idee, marchio, motivi, pregi, difetti, correzioni. I testi della pagina, e quelli che citi, restano nella lingua del sito attuale; se il sito non c'è, nella lingua del brief. Questa regola vale più di ogni altra indicazione sulla lingua.";

/// A real site chosen by eye: what it does and which trades it can teach.
#[derive(Deserialize)]
struct Known {
    url: String,
    micro: Vec<String>,
    #[serde(rename = "trait")]
    lesson: String,
    study: String,
    study_en: String,
}
/// Family of trades, then each trade with the words people use for it.
type Themes = BTreeMap<String, BTreeMap<String, String>>;

/// Real pages to study, best first: the same trade, then its wider family,
/// alternated with other trades that each teach something different. Longer than
/// needed, because some sites refuse visits or are down. Repeatable for one round.
fn references(subject: &str, used: &[Reference], seed: &str) -> R<Vec<Reference>> {
    let all: Vec<Known> =
        serde_json::from_str(include_str!("../../../../knowledge/references/live.json"))?;
    let themes: Themes =
        serde_json::from_str(include_str!("../../../../knowledge/references/themes.json"))?;
    let subject = subject.to_lowercase();
    let said: std::collections::BTreeSet<&str> =
        subject.split(|c: char| !c.is_alphanumeric()).collect();
    // Italian and English inflect at the end; compare the stem of longer words.
    let named = |word: &str| {
        let n = word.chars().count();
        let stem: String = word.chars().take(n - 1).collect();
        said.contains(word) || n > 4 && said.iter().any(|t| t.starts_with(&stem))
    };
    let mut trades = BTreeMap::new();
    for (family, theme) in &themes {
        for (micro, words) in theme {
            let score = words.split(' ').filter(|w| named(w)).count();
            trades.insert(micro.as_str(), (score, family));
        }
    }
    let best = trades.values().map(|t| t.0).max().unwrap_or(0);
    let families: Vec<&String> = trades
        .values()
        .filter(|t| best > 0 && t.0 == best)
        .map(|t| t.1)
        .collect();
    let mut rows: Vec<_> = all
        .iter()
        .filter(|k| !used.iter().any(|u| u.url == k.url))
        .map(|k| {
            let own = || k.micro.iter().filter_map(|m| trades.get(m.as_str()));
            // Every trade it shares counts, then the family it belongs to.
            let near = 2 * own().map(|t| t.0).sum::<usize>()
                + usize::from(own().any(|t| families.contains(&t.1)));
            (near, digest(format!("{seed}{}", k.url).as_bytes()), k)
        })
        .collect();
    rows.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let mut close = rows.iter().filter(|r| r.0 > 0).map(|r| r.2);
    let mut lessons = std::collections::BTreeSet::new();
    let mut far = rows
        .iter()
        .filter(|r| r.0 == 0 && lessons.insert(r.2.lesson.as_str()))
        .map(|r| r.2);
    let mut picked = vec![];
    for _ in 0..EXAMPLES {
        picked.extend(close.next());
        picked.extend(far.next());
    }
    Ok(picked
        .into_iter()
        .map(|k| Reference {
            url: k.url.clone(),
            study: tr(&k.study, &k.study_en).to_owned(),
        })
        .collect())
}

/// Text a visitor can read, from the source: independent of layout and motion.
fn visible_text(html: &str) -> String {
    let doc = scraper::Html::parse_document(html);
    let mut out = String::new();
    for node in doc.tree.nodes() {
        if let scraper::Node::Text(t) = node.value()
            && !node.ancestors().any(|a| {
                a.value().as_element().is_some_and(|e| {
                    matches!(e.name(), "style" | "script" | "title" | "template" | "head")
                })
            })
        {
            out.push_str(t);
            out.push(' ');
        }
    }
    out
}

/// Prices, times, years, phone numbers and percentages. Single digits and
/// zero-padded counters are ordinary writing, not claims.
fn numbers(text: &str) -> std::collections::BTreeSet<String> {
    text.split(|c: char| !(c.is_ascii_digit()))
        .filter(|n| n.len() > 1 && !(n.len() == 2 && n.starts_with('0')))
        .map(str::to_owned)
        .collect()
}

/// An opening that invents a fact or shows workshop words never reaches the person.
fn honest(html: &str, idea: &Idea, facts: &str) -> R<()> {
    let text = visible_text(html);
    let lower = text.to_lowercase();
    require(
        ![
            "lorem ipsum",
            "placeholder",
            "segnaposto",
            "prima schermata",
        ]
        .iter()
        .any(|w| lower.contains(w))
            && !lower.contains(&idea.thesis.to_lowercase()),
        "INTERNAL_TEXT",
    )?;
    require(unknown_numbers(html, facts).is_empty(), "INVENTED_FACT")
}

/// What a page may state: the site's facts and whatever the person wrote. Their
/// words are quoted one by one, like the site's addresses, so a link they ask
/// for is known too.
fn evidence(doc: &Studio, facts: &Value) -> String {
    let asked = doc.atelier.iter().flat_map(|a| &a.asked);
    let mut all = facts.to_string();
    for word in std::iter::once(&doc.brief)
        .chain(asked)
        .flat_map(|text| text.split_whitespace())
    {
        let word = word.trim_matches(|c: char| ".,;:!?()«»\"'".contains(c));
        all.push_str(&format!(" {}", json!(word)));
        if word.contains('.') && !word.contains("://") {
            all.push_str(&format!(" {}", json!(format!("https://{word}"))));
        }
    }
    all
}

fn unknown_numbers(html: &str, facts: &str) -> Vec<String> {
    // Phone numbers are often regrouped; compare against the digits alone too.
    let known = numbers(facts);
    let digits: String = facts.chars().filter(char::is_ascii_digit).collect();
    numbers(&visible_text(html))
        .into_iter()
        .filter(|n| !known.contains(n) && !(n.len() > 2 && digits.contains(n.as_str())))
        .collect()
}

/// An opening is judged by eye. A link that leads nowhere yet, or a stray
/// `<link>`, is neutralised instead of costing a whole proposal; the finished
/// page must then get every link right.
fn still(html: &str) -> String {
    let doc = scraper::Html::parse_document(html);
    let mut page = html.to_owned();
    for (selector, key) in [
        ("a[href],area[href]", "href"),
        ("[action]", "action"),
        ("[formaction]", "formaction"),
    ] {
        let selector = scraper::Selector::parse(selector).expect("static selector");
        for value in doc.select(&selector).filter_map(|e| e.attr(key)) {
            let low = value.trim().to_ascii_lowercase();
            if key == "href"
                && ["#", "tel:", "mailto:", "https://"]
                    .iter()
                    .any(|p| low.starts_with(p))
            {
                continue;
            }
            for (text, q) in [value.to_owned(), value.replace('&', "&amp;")]
                .iter()
                .flat_map(|v| [(v, '"'), (v, '\'')])
            {
                page = page.replace(&format!("{key}={q}{text}{q}"), &format!("{key}={q}#{q}"));
            }
        }
    }
    while let Some(at) = page.find("<link") {
        let Some(end) = page[at..].find('>') else {
            break;
        };
        page.replace_range(at..=at + end, "");
    }
    page
}

/// Load the named families from our own files. Returns the page and the files used.
fn dress(html: &str) -> (String, Vec<String>) {
    let (mut css, mut files) = (String::new(), vec![]);
    for family in fonts::families() {
        if ['"', '\'']
            .iter()
            .any(|q| html.contains(&format!("{q}{}{q}", family.family)))
            || html.contains(&format!("font-family:{}", family.family))
            || html.contains(&format!("font-family: {}", family.family))
        {
            for face in &family.faces {
                css.push_str(&format!(
                    "@font-face{{font-family:\"{}\";src:url(\"{}\") format(\"truetype\");{};font-display:block}}",
                    family.family, face.file, face.css
                ));
                files.push(face.file.clone());
            }
        }
    }
    let page = match html.to_ascii_lowercase().find("<style") {
        Some(at) if !css.is_empty() => {
            format!("{}<style>{css}</style>\n{}", &html[..at], &html[at..])
        }
        _ => html.to_owned(),
    };
    (page, files)
}

struct Shot {
    frames: BTreeMap<String, Vec<u8>>,
    graphs: Vec<Value>,
    defects: Vec<String>,
}

fn photograph(
    files: &BTreeMap<String, Vec<u8>>,
    run: &str,
    cancel: &Path,
    deadline: Instant,
    steps: Option<&Value>,
) -> R<Shot> {
    let folder = tempfile::Builder::new().prefix("opening-").tempdir()?;
    let (root, art) = (folder.path().join("site"), folder.path().join("art"));
    private(&root)?;
    for (name, bytes) in files {
        atomic(&root.join(name), bytes)?;
    }
    let mut inputs = vec![];
    for (w, h) in [WIDE, PHONE] {
        inputs.push(workflow::preview_input("opening", w, h, &json!({}))?);
    }
    let mut requests: Vec<_> = ["capture", "audit"]
        .iter()
        .flat_map(|op| inputs.iter().map(move |i| json!({"op":op,"input":i})))
        .collect();
    if let Some(steps) = steps {
        for input in &inputs {
            let mut input = input.clone();
            input["steps"] = steps.clone();
            requests.push(json!({"op":"exercise","input":input}));
        }
    }
    let replies = browser::run(
        &root,
        &art,
        run,
        &requests,
        cancel,
        deadline.saturating_duration_since(Instant::now()),
    )?;
    let mut shot = Shot {
        frames: BTreeMap::new(),
        graphs: vec![],
        defects: vec![],
    };
    for (i, (names, size)) in [
        (["desktop", "page"], WIDE),
        (["mobile", "mobile_page"], PHONE),
    ]
    .into_iter()
    .enumerate()
    {
        let (reply, audit) = (&replies[i], &replies[i + 2]);
        let mut kept = BTreeMap::new();
        workflow::verify_receipt(&art, reply, &inputs[i], size, |name, _, bytes, _| {
            kept.insert(name.to_owned(), bytes.to_vec());
            Ok(())
        })?;
        let mut take = |key: &str| {
            reply["evidence"][key]
                .as_str()
                .and_then(|name| kept.remove(name))
        };
        let graph = take("graph").ok_or("CAPTURE_FAILED")?;
        shot.graphs.push(serde_json::from_slice(&graph)?);
        shot.frames
            .insert(names[0].into(), take("viewport").ok_or("CAPTURE_FAILED")?);
        if let Some(full) = take("full") {
            shot.frames.insert(names[1].into(), full);
        }
        require(reply["metrics"]["brokenImages"] == 0, "BROKEN_IMAGE")?;
        if reply["metrics"]["horizontalOverflow"].as_f64() > Some(1.) {
            shot.defects.push(format!("{}: overflow", names[0]));
        }
        for v in audit["audit"]["violations"]
            .as_array()
            .into_iter()
            .flatten()
        {
            if let Some(rule) = v["rule"].as_str() {
                // Without the element a correction can only guess.
                let place: Vec<&str> = v["where"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .collect();
                shot.defects
                    .push(format!("{}: {rule} {}", names[0], place.join(" | ")));
            }
        }
        let missed = replies
            .get(i + 4)
            .and_then(|r| r["checks"].as_array()?.iter().find(|c| c["ok"] == false));
        if let Some((step, i)) = steps.zip(missed.and_then(|c| c["index"].as_u64())) {
            shot.defects
                .push(format!("{}: step {}", names[0], step[i as usize]));
        }
    }
    Ok(shot)
}

/// Same skeleton with other colours is one proposal, not two.
fn repeats(a: &[Value], b: &[Value]) -> bool {
    a.iter().zip(b).all(|(a, b)| {
        design::graph_signature(a)
            .ok()
            .zip(design::graph_signature(b).ok())
            .and_then(|(a, b)| design::structural_similarity(&a, &b))
            .is_some_and(|s| s >= 0.9)
    })
}

/// One picture per proposal: the page on a computer and, beside it, on a phone.
/// Long pages are cropped at the same depth so length never wins the comparison.
fn pair(name: &str, wide: (&str, u32), phone: (&str, u32), depth: u32) -> Value {
    json!({"name":name,"row":true,"items":[
        slice(wide, WIDE.0, depth, 0, 72.),
        slice(phone, PHONE.0, depth * 7 / 10, 0, 28.)]})
}

/// One of the equal slices of a picture, counted from the top.
fn slice((file, height): (&str, u32), size: u32, limit: u32, part: u32, flex: f64) -> Value {
    let mut row = json!({"file":file,"label":"","flex":flex});
    if height > limit {
        row["crop"] = json!(f64::from(size) / f64::from(limit));
        row["at"] = json!((f64::from(part * limit) / f64::from(height - limit)).min(1.));
    }
    row
}

/// A whole page, top to bottom, on as few sheets as keep it legible: a request
/// carries eight pictures at most. Returns the name of each sheet and the sheet.
// shortcut: past 10,200 pixels the three sheets get denser, add a fourth if small text is lost.
fn whole(name: &str, wide: (&str, u32), phone: (&str, u32)) -> Vec<(String, Value)> {
    const DEPTH: u32 = 3400;
    let parts = wide.1.max(phone.1).div_ceil(DEPTH).clamp(1, 3);
    let (desk, hand) = (wide.1.div_ceil(parts), phone.1.div_ceil(parts));
    // Widths that bring both columns to the same height leave no empty wall.
    let (a, b) = (
        f64::from(WIDE.0) / f64::from(desk),
        f64::from(PHONE.0) / f64::from(hand),
    );
    let flex = (100. * b / (a + b)).clamp(18., 40.);
    (0..parts)
        .map(|part| {
            let file = format!("{name}-{part}.jpg");
            let sheet = json!({"name":file,"row":true,"items":[
                slice(wide, WIDE.0, desk, part, 100. - flex),
                slice(phone, PHONE.0, hand, part, flex)]});
            (file, sheet)
        })
        .collect()
}

/// How much longer than usual the work may take. The person can always stop it.
// shortcut: a guess for the levels above `high`, until real works are timed there.
fn patience(effort: Option<&str>) -> u32 {
    match effort {
        None | Some("low" | "medium" | "high") => 1,
        Some(_) => 4,
    }
}

struct Job<'a> {
    p: &'a Project,
    sid: &'a str,
    id: &'a str,
    order: &'a Order,
    tools: &'a Tools<'a>,
    cancel: &'a Path,
    deadline: Instant,
    /// Images for this run only. Models see simple names, never private paths.
    desk: &'a Path,
}

impl Job<'_> {
    /// Every change goes through one short transaction. A stop in between wins.
    fn update<T>(&self, change: impl FnOnce(&mut Store, &mut Studio) -> R<T>) -> R<T> {
        let mut s = self.p.store()?;
        let mut doc = explore::load(&s, self.sid)?;
        explore::last(&mut doc, self.id)?;
        let out = change(&mut s, &mut doc)?;
        doc.save_frame(&mut s, None)?;
        Ok(out)
    }
    fn step(&self, name: &str) -> R<()> {
        self.update(|_, doc| explore::last(doc, self.id)?.stage(name))
    }
    fn look(&self, request: Value) -> R<Value> {
        let doc = explore::load(&self.p.store()?, self.sid)?;
        online(self.p, &doc)?;
        (self.tools.look)(&request, self.cancel, self.deadline)
    }
    fn write(&self, name: &str, bytes: &[u8]) -> R<()> {
        atomic(&self.desk.join(name), bytes)
    }
    fn request(&self, prompt: String, schema: Value, images: &[&str]) -> R<ProviderRequest> {
        let left = self.deadline.saturating_duration_since(Instant::now());
        require(left > Duration::from_secs(20), "TIME_LIMIT")?;
        let prompt = if english() {
            format!("{READS_ENGLISH}\n\n{prompt}")
        } else {
            prompt
        };
        let mut q = ProviderRequest::new(self.order.provider, prompt, schema);
        q.model = self.order.model.clone();
        q.effort = self.order.effort.clone();
        q.allow_remote = self.order.confirm;
        let most = Duration::from_secs(600) * patience(q.effort.as_deref());
        q.timeout_ms = left.min(most).as_millis() as u64;
        q.image_root = Some(self.desk.to_owned());
        q.images = images.iter().map(PathBuf::from).collect();
        Ok(q)
    }
    /// Reserve before sending, so an interrupted call stays charged.
    fn send(&self, role: &str, requests: &[ProviderRequest]) -> R<Vec<Result<Value, String>>> {
        let from = self.update(|_, doc| {
            online(self.p, doc)?;
            let run = explore::last(doc, self.id)?;
            let mut from = 0;
            for (i, q) in requests.iter().enumerate() {
                let at = run.reserve(
                    json!({"role":role,"provider":q.provider,"model":q.model,"asked_model":q.model,
                    "effort":q.effort,"prompt_sha256":digest(q.prompt.as_bytes()),
                    "images":q.images.len(),"status":"reserved"}),
                );
                if i == 0 {
                    from = at;
                }
            }
            Ok(from)
        })?;
        let replies: Vec<_> = std::thread::scope(|scope| {
            let jobs: Vec<_> = requests
                .iter()
                .map(|q| scope.spawn(move || ask(self.tools, q, self.cancel)))
                .collect();
            jobs.into_iter()
                .map(|j| j.join().unwrap_or_else(|_| Err("PROVIDER_FAILED".into())))
                .collect()
        });
        self.update(|_, doc| {
            let run = explore::last(doc, self.id)?;
            for (i, reply) in replies.iter().enumerate() {
                let record = run.receipt(from + i)?;
                match reply {
                    Ok(r) => {
                        record["status"] = json!("accepted");
                        record["simulated"] = json!(r.simulated);
                        if let Some(model) = &r.usage.model {
                            record["model"] = json!(model);
                        }
                        record["input_tokens"] = json!(r.usage.input_tokens);
                        record["output_tokens"] = json!(r.usage.output_tokens);
                        if let (Some(a), Some(b)) = (r.usage.input_tokens, r.usage.output_tokens) {
                            record["tokens"] = json!(a + b);
                        }
                    }
                    Err(code) => {
                        record["status"] = json!("rejected");
                        record["code"] = json!(code);
                    }
                }
            }
            Ok(())
        })?;
        Ok(replies.into_iter().map(|r| r.map(|r| r.output)).collect())
    }
    fn send_one(&self, role: &str, request: ProviderRequest) -> R<Value> {
        self.send(role, &[request])?
            .remove(0)
            .map_err(|code| code.into())
    }

    /// Look once; keep the pictures, the texts and the site's own materials.
    fn see(&self, page: &str) -> R<()> {
        self.step("site")?;
        let seen = tempfile::Builder::new().prefix("site-").tempdir()?;
        private(seen.path())?;
        let reply = self.look(json!({"op":"site","url":page,"out":seen.path()}))?;
        let file = |name: &Value| -> R<Vec<u8>> {
            let name = name.as_str().ok_or("CAPTURE_FAILED")?;
            require(
                Path::new(name).file_name() == Some(std::ffi::OsStr::new(name)),
                "CAPTURE_FAILED",
            )?;
            bounded(&seen.path().join(name), 32 * 1024 * 1024)
        };
        self.update(|s, doc| {
            let mut frames = BTreeMap::new();
            for (size, names) in [
                ("desktop", ["desktop", "page"]),
                ("mobile", ["mobile", "mobile_page"]),
            ] {
                let shots = &reply["frames"][size];
                frames.insert(names[0].to_owned(), s.studio_png(&file(&shots["view"])?)?);
                if shots["page"].is_string() {
                    frames.insert(names[1].to_owned(), s.studio_png(&file(&shots["page"])?)?);
                }
            }
            let url = text(&reply, "url")?.to_owned();
            let facts = json!({"pages":reply["pages"],"contacts":reply["contacts"],
                "links":reply["links"],"colors":reply["colors"],"logo_colors":reply["logo_colors"],"fonts":reply["fonts"]});
            let report = digest(&serde_json::to_vec(&facts)?);
            let mut materials = vec![];
            for image in reply["images"].as_array().ok_or("CAPTURE_FAILED")? {
                let bytes = file(&image["file"])?;
                if let Some(id) = keep(s, self.p, &url, &report, image, bytes)? {
                    materials.push(id);
                }
            }
            doc.atelier.get_or_insert_default().site = Some(Site {
                url,
                frames,
                cut: serde_json::from_value(reply["cut"].clone()).unwrap_or_default(),
                facts,
                materials,
            });
            Ok(())
        })
    }

    fn sheets(&self, groups: Vec<Value>) -> R<()> {
        if groups.is_empty() {
            return Ok(());
        }
        (self.tools.look)(
            &json!({"op":"sheet","out":self.desk,"groups":groups}),
            self.cancel,
            self.deadline,
        )?;
        Ok(())
    }

    fn run(&self) -> R<()> {
        if let Some(page) = &self.order.page {
            self.see(page)?;
        }
        // Prepare what every author may see: the site as it is, its materials,
        // and living examples chosen for this subject.
        let s = self.p.store()?;
        let doc = explore::load(&s, self.sid)?;
        let state = doc.atelier.as_ref();
        let site = state.and_then(|a| a.site.as_ref());
        let materials: Vec<Selection> = {
            let known = library::registered(&s)?;
            visible(&known, s.project_id())
                .into_iter()
                .filter(|m| m.role == Role::Asset && m.eligible(true))
                .filter(|m| site.is_none_or(|site| site.materials.contains(&m.id)))
                .take(14)
                .map(|m| m.selection(vec!["site".into()]))
                .collect()
        };
        let (mut groups, mut images) = (vec![], vec![]);
        if let Some(site) = site {
            groups.push(self.portrait(&s, "view-now.jpg", "now", &site.frames, 2200)?);
            let sheets = self.original(&s, site)?;
            for (i, (name, sheet)) in sheets.iter().enumerate() {
                images.push(json!({"image":name,"shows":format!(
                    "il sito attuale, computer e telefono, parte {} di {} dall'alto", i + 1, sheets.len())}));
                groups.push(sheet.clone());
            }
        }
        let (sheet, files) = self.materials(&s, &materials)?;
        if let Some(sheet) = sheet {
            groups.push(sheet);
            images.push(json!({"image":"materials.jpg","shows":"fotografie e marchi veri, col nome del file"}));
        }
        let empty = json!({"pages":[],"contacts":[]});
        let facts = site.map_or(&empty, |v| &v.facts);
        let subject = format!(
            "{} {} {}",
            doc.brief,
            facts["pages"][0]["title"].as_str().unwrap_or(""),
            facts["pages"][0]["description"].as_str().unwrap_or("")
        );
        let used = state.map_or(&[][..], |a| &a.references);
        let wanted = references(&subject, used, &format!("{}{}", self.sid, doc.round))?;
        drop(s);
        self.step("references")?;
        let (mut studied, mut notes) = (vec![], vec![]);
        for (id, file, known) in self.study(&wanted)? {
            notes.push(json!({"id":id,"image":file,"relation":known.study}));
            images.push(json!({"image":file,"shows":format!("{id}, un sito vero fatto da un ottimo studio: in alto l'apertura, sotto quattro momenti scorrendo")}));
            studied.push((id, file, known.url.clone()));
            self.update(|_, doc| {
                doc.atelier.get_or_insert_default().references.push(known);
                Ok(())
            })?;
        }
        self.sheets(groups)?;
        let names: Vec<&str> = images.iter().filter_map(|i| i["image"].as_str()).collect();

        self.step("direction")?;
        let families: Vec<_> = fonts::families()
            .iter()
            .map(|f| json!({"family":f.family,"voice":f.note,"css":f.faces.iter().map(|x|&x.css).collect::<Vec<_>>()}))
            .collect();
        let mut data = json!({"brief":doc.brief,"wish":self.order.note,"images":images,"site":facts,"files":files,"fonts":families,
            "references":notes,"preferences":preferences(&self.p.store()?)?,"rejected":rejected(&doc)});
        let answer = self.send_one(
            "director",
            self.request(
                format!(
                    "{}\n{data}",
                    include_str!("../../../../prompts/direction.md")
                ),
                direction_schema(),
                &names,
            )?,
        )?;
        let plan: Direction = serde_json::from_value(answer).map_err(|_| "INVALID_DIRECTION")?;
        let mut chosen = plan.chosen.clone();
        chosen.sort_unstable();
        chosen.dedup();
        require(
            chosen.len() == OPENINGS && chosen.iter().all(|i| *i < plan.ideas.len()),
            "INVALID_DIRECTION",
        )?;
        require(
            serde_json::to_vec(&plan.ideas)?.len() <= 48_000
                && !plan.brand.trim().is_empty()
                && plan.brand.len() + plan.reading.len() + plan.why.len() <= 16_000
                && plan.ideas.iter().all(|i| {
                    [&i.name, &i.thesis, &i.first_view, &i.structure, &i.action]
                        .iter()
                        .all(|v| line(v))
                }),
            "INVALID_DIRECTION",
        )?;
        let mut ideas: Vec<Idea> = plan.chosen.iter().map(|i| plan.ideas[*i].clone()).collect();
        // Each author sees the pages its own idea learned from, and the address
        // stays with the idea so whoever finishes the site can look again.
        let mut lessons: Vec<Vec<&str>> = vec![];
        for idea in &mut ideas {
            let mut own: Vec<_> = studied
                .iter()
                .filter(|s| idea.learned_from.contains(&s.0))
                .collect();
            own.truncate(2);
            idea.learned_from = own.iter().map(|s| s.2.clone()).collect();
            lessons.push(own.iter().map(|s| s.1.as_str()).collect());
        }
        self.update(|_, doc| {
            let state = doc.atelier.get_or_insert_default();
            state.reading = format!("{}\n\n{}", plan.reading, plan.why);
            state.brand = plan.brand.clone();
            explore::last(doc, self.id)?.stage("openings")
        })?;

        // Authors work apart: each receives one idea and never hears of the others.
        for key in ["preferences", "rejected"] {
            data.as_object_mut().ok_or("INVALID_REQUEST")?.remove(key);
        }
        // The home page and every contact are enough for an opening.
        data["site"] = json!({"page":facts["pages"][0],"contacts":facts["contacts"]});
        data["avoid"] = json!(formulas()?);
        data["brand"] = json!(plan.brand);
        // Whoever redraws a site must have seen it.
        let now = site.map(
            |_| json!({"image":"view-now.jpg","shows":"il sito attuale, computer e telefono"}),
        );
        let sheet = images
            .iter()
            .find(|i| i["image"] == "materials.jpg")
            .cloned();
        let ask = |i: usize, prompt: &str, data: &mut Value, first: &[Value]| {
            let mut shown = first.to_vec();
            shown.extend(now.clone());
            shown.extend(sheet.clone());
            shown.extend(
                images
                    .iter()
                    .filter(|v| v["image"].as_str().is_some_and(|v| lessons[i].contains(&v)))
                    .cloned(),
            );
            let names: Vec<&str> = shown.iter().filter_map(|v| v["image"].as_str()).collect();
            data["idea"] = json!(ideas[i]);
            data["references"] = json!(
                notes
                    .iter()
                    .filter(|n| { n["image"].as_str().is_some_and(|v| lessons[i].contains(&v)) })
                    .collect::<Vec<_>>()
            );
            data["images"] = json!(shown);
            self.request(
                format!("{prompt}\n{data}"),
                object(json!({"html":words()})),
                &names,
            )
        };
        let requests = (0..ideas.len())
            .map(|i| {
                ask(
                    i,
                    include_str!("../../../../prompts/opening.md"),
                    &mut data,
                    &[],
                )
            })
            .collect::<R<Vec<_>>>()?;
        let first = self.send("author", &requests)?;
        self.step("checks")?;
        let evidence = evidence(&doc, facts);
        let draw = |i: usize, page: &Value, kept: Option<&mut Vec<_>>| {
            self.draw(&ideas[i], page, &materials, &evidence, kept)
        };
        // A designer looks at the page before showing it. Each author sees its own
        // photograph beside the pages it studied and draws again.
        let mut again = vec![];
        for (i, page) in first.iter().enumerate() {
            let Ok(page) = page else { continue };
            let name = format!("draft-{i}.jpg");
            let wrong = match draw(i, page, None) {
                Ok(frames) => {
                    self.sheets(vec![self.framed(&name, &format!("d{i}"), &frames)?])?;
                    None
                }
                Err(e) => Some(explore::reason(&e.to_string())),
            };
            if matches!(wrong.as_deref(), Some("CANCELLED" | "TIME_LIMIT")) {
                return fail(&wrong.unwrap_or_default());
            }
            data["page"] = json!({"html":page["html"]});
            data["wrong"] = json!(wrong);
            let own = wrong.is_none().then(
                || json!({"image":name,"shows":"la tua pagina com'è venuta, computer e telefono"}),
            );
            again.push((
                i,
                ask(
                    i,
                    include_str!("../../../../prompts/refine.md"),
                    &mut data,
                    own.as_slice(),
                )?,
            ));
        }
        self.step("refine")?;
        let requests: Vec<_> = again.iter().map(|a| a.1.clone()).collect();
        let mut better = BTreeMap::new();
        for (reply, (i, _)) in self.send("refiner", &requests)?.into_iter().zip(&again) {
            better.insert(*i, reply);
        }
        self.step("checks")?;
        let mut kept: Vec<(String, Vec<Value>)> = vec![];
        let mut failure = String::new();
        for (i, page) in first.into_iter().enumerate() {
            let second = match better.remove(&i) {
                Some(Ok(page)) => draw(i, &page, Some(&mut kept)),
                Some(Err(code)) => Err(code.into()),
                None => fail("CLIENT_ERROR"),
            };
            let Err(e) = second else { continue };
            // The first drawing stands when the second one cannot be used.
            let result = match explore::reason(&e.to_string()).as_str() {
                "CANCELLED" | "TIME_LIMIT" => Err(e),
                _ => page
                    .map_err(Into::into)
                    .and_then(|page| draw(i, &page, Some(&mut kept))),
            };
            if let Err(e) = result {
                let code = explore::reason(&e.to_string());
                if matches!(code.as_str(), "CANCELLED" | "TIME_LIMIT") {
                    return Err(e);
                }
                failure.clone_from(&code);
                self.update(|_, doc| {
                    let run = explore::last(doc, self.id)?;
                    // The three author receipts follow the director's.
                    let record = run.receipt(1 + i)?;
                    record["status"] = json!("rejected");
                    record["code"] = json!(code);
                    Ok(())
                })?;
            }
        }
        if kept.is_empty() {
            return fail(&failure);
        }
        self.judge(kept.into_iter().map(|k| k.0).collect(), site.is_some())
    }

    /// Living pages, photographed now: what refused or was down is left out,
    /// never replaced by a memory of it.
    fn study(&self, wanted: &[Reference]) -> R<Vec<(String, String, Reference)>> {
        if wanted.is_empty() {
            return Ok(vec![]);
        }
        let asked: Vec<_> = wanted
            .iter()
            .enumerate()
            .map(|(i, r)| json!({"id":format!("ref-{}",i+1),"url":r.url}))
            .collect();
        let reply = self
            .look(json!({"op":"study","items":asked,"out":self.desk,"want":EXAMPLES}))
            .or_else(|e| match e.to_string().as_str() {
                "CANCELLED" | "REMOTE_NOT_ALLOWED" => Err(e),
                _ => Ok(json!({"boards":[]})),
            })?;
        Ok(reply["boards"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|b| {
                let i = asked.iter().position(|a| a["id"] == b["id"])?;
                let (id, file) = (b["id"].as_str()?, b["file"].as_str()?);
                Some((id.to_owned(), file.to_owned(), wanted[i].clone()))
            })
            .take(EXAMPLES)
            .collect())
    }

    /// Real pictures under their exact file names, on one sheet.
    fn materials(&self, s: &Store, all: &[Selection]) -> R<(Option<Value>, Vec<Value>)> {
        let (mut items, mut files) = (vec![], vec![]);
        for m in all {
            let bytes = s.read_blob(&m.sha256)?;
            let (w, h) = Store::check_studio_png(&bytes)?;
            self.write(&m.image_id, &bytes)?;
            items.push(json!({"file":m.image_id,"label":format!("{} · {w}×{h}",m.image_id)}));
            files.push(json!({"file":m.image_id,"width":w,"height":h,
                "kind":m.material.as_ref().map(|m| m.kind),"note":m.criterion}));
        }
        let sheet =
            (!items.is_empty()).then(|| json!({"name":"materials.jpg","columns":3,"items":items}));
        Ok((sheet, files))
    }

    /// The two long pictures, written where the sheets are made.
    fn photographs(
        &self,
        s: &Store,
        prefix: &str,
        frames: &BTreeMap<String, Visual>,
    ) -> R<[(String, u32); 2]> {
        let put = |long: &str, short: &str| -> R<(String, u32)> {
            let v = frames
                .get(long)
                .or_else(|| frames.get(short))
                .ok_or("MISSING_CAPTURE")?;
            let file = format!("{prefix}-{short}.png");
            self.write(&file, &s.read_blob(&v.sha256)?)?;
            Ok((file, v.height))
        };
        Ok([put("page", "desktop")?, put("mobile_page", "mobile")?])
    }

    fn portrait(
        &self,
        s: &Store,
        name: &str,
        prefix: &str,
        frames: &BTreeMap<String, Visual>,
        depth: u32,
    ) -> R<Value> {
        let [wide, phone] = self.photographs(s, prefix, frames)?;
        Ok(pair(name, (&wide.0, wide.1), (&phone.0, phone.1), depth))
    }

    /// The site of today for whoever plans or builds: all of it, not its opening.
    fn original(&self, s: &Store, site: &Site) -> R<Vec<(String, Value)>> {
        let [wide, phone] = self.photographs(s, "now", &site.frames)?;
        Ok(whole("original", (&wide.0, wide.1), (&phone.0, phone.1)))
    }

    /// A fresh page, computer and phone side by side.
    fn framed(&self, name: &str, prefix: &str, frames: &BTreeMap<String, Vec<u8>>) -> R<Value> {
        let put = |long: &str, short: &str| -> R<(String, u32)> {
            let bytes = frames
                .get(long)
                .or_else(|| frames.get(short))
                .ok_or("MISSING_CAPTURE")?;
            let file = format!("{prefix}-{short}.png");
            self.write(&file, bytes)?;
            Ok((file, Store::check_studio_png(bytes)?.1))
        };
        let (wide, phone) = (put("page", "desktop")?, put("mobile_page", "mobile")?);
        Ok(pair(name, (&wide.0, wide.1), (&phone.0, phone.1), 2600))
    }

    /// Check and photograph a page; with `kept`, save it as a proposal too.
    fn draw(
        &self,
        idea: &Idea,
        page: &Value,
        materials: &[Selection],
        evidence: &str,
        kept: Option<&mut Vec<(String, Vec<Value>)>>,
    ) -> R<BTreeMap<String, Vec<u8>>> {
        let raw = still(text_of(page, "html")?);
        honest(&raw, idea, evidence)?;
        let (html, font_names) = dress(&raw);
        let study = Study {
            id: new_id(),
            question: idea.thesis.clone(),
            query: Query {
                task: idea.action.clone(),
                relation: idea.structure.clone(),
                behavior: idea.phone.clone(),
                content: idea.photos.clone(),
            },
            sources: materials.to_vec(),
            intent: Some(serde_json::from_value(
                json!({"opening":idea.first_view,"action":idea.action,"identity":idea.colour,"risk":idea.risk}),
            )?),
            methods: vec![],
            text_only: false,
            font_names,
            share_font_names: false,
        };
        let (id, study_id) = (new_id(), study.id.clone());
        let mut board = Board {
            id: id.clone(),
            study_id,
            title: idea.name.clone(),
            concept: idea.thesis.clone(),
            preserve: idea.typography.clone(),
            behavior: idea.action.clone(),
            observations: vec![],
            frames: BTreeMap::new(),
            layouts: BTreeMap::new(),
            composition: digest(html.as_bytes()),
            favorite: false,
            notes: vec![],
        };
        let mut s = self.p.store()?;
        let mut doc = explore::load(&s, self.sid)?;
        explore::last(&mut doc, self.id)?;
        doc.studies.push(study);
        let files = build::materialize(self.p, &s, &doc, &board, html.clone())?;
        let is_photo = |m: &&Selection| {
            m.material
                .as_ref()
                .is_some_and(|m| m.kind == MaterialKind::Photo)
        };
        let mut photos = materials.iter().filter(is_photo).peekable();
        require(
            photos.peek().is_none() || photos.any(|m| files.contains_key(&m.image_id)),
            "MATERIAL_MUST_BE_USED",
        )?;
        drop(s);
        let shot = photograph(&files, self.id, self.cancel, self.deadline, None)?;
        let Some(kept) = kept else {
            return Ok(shot.frames);
        };
        require(
            !kept.iter().any(|(_, graphs)| repeats(graphs, &shot.graphs)),
            "COLOR_VARIANT_ONLY",
        )?;
        s = self.p.store()?;
        for (name, bytes) in &shot.frames {
            board.frames.insert(name.clone(), s.studio_png(bytes)?);
        }
        let layout = json!({"html":html,"idea":idea,"defects":shot.defects});
        board
            .layouts
            .insert("page".into(), digest(&serde_json::to_vec(&layout)?));
        doc.boards.push(board);
        doc.save_frame(&mut s, Some(&layout))?;
        kept.push((id, shot.graphs));
        Ok(shot.frames)
    }

    /// The critic sees pictures and letters only: no authors, titles or theses,
    /// and not which one is online today.
    fn judge(&self, boards: Vec<String>, original: bool) -> R<()> {
        self.step("critique")?;
        let mut entrants: Vec<Option<String>> = boards.into_iter().map(Some).collect();
        if original {
            entrants.push(None);
        }
        if entrants.len() < 2 {
            return Ok(());
        }
        entrants.sort_by_key(|e| {
            digest(format!("{}{}", self.id, e.as_deref().unwrap_or("now")).as_bytes())
        });
        let advice = self.compare(&entrants)?;
        self.update(|_, doc| {
            doc.atelier.get_or_insert_default().advice = Some(advice);
            Ok(())
        })
    }

    fn compare(&self, entrants: &[Option<String>]) -> R<Advice> {
        let s = self.p.store()?;
        let doc = explore::load(&s, self.sid)?;
        let (mut groups, mut names) = (vec![], vec![]);
        for (i, entrant) in entrants.iter().enumerate() {
            let Some(id) = entrant else {
                names.push("view-now.jpg".to_owned());
                continue;
            };
            let name = format!("view-{i}.jpg");
            groups.push(self.portrait(
                &s,
                &name,
                &format!("v{i}"),
                &doc.board(id)?.frames,
                2200,
            )?);
            names.push(name);
        }
        drop(s);
        self.sheets(groups)?;
        // The bar: published work by a good studio, never one of the entrants.
        let bar = (1..=2 * EXAMPLES)
            .map(|i| format!("ref-{i}.jpg"))
            .find(|f| self.desk.join(f).is_file());
        names.extend(bar.clone());
        let letters: Vec<String> = (0..entrants.len())
            .map(|i| char::from(b'A' + i as u8).to_string())
            .collect();
        let answer = self.send_one(
            "critic",
            self.request(
                format!(
                    "{}\n{}",
                    include_str!("../../../../prompts/critique.md"),
                    json!({"brief":doc.brief,"letters":letters,"bar":bar.is_some(),
                        "brand":doc.atelier.as_ref().map(|a| &a.brand)})
                ),
                critique_schema(&letters),
                &names.iter().map(String::as_str).collect::<Vec<_>>(),
            )?,
        )?;
        let verdict: Critique = serde_json::from_value(answer).map_err(|_| "INVALID_ASSESSMENT")?;
        advise(verdict, &letters, entrants)
    }
}

fn advise(v: Critique, letters: &[String], entrants: &[Option<String>]) -> R<Advice> {
    require(
        v.reason.len() + v.improve.len() <= 8192,
        "INVALID_ASSESSMENT",
    )?;
    let at = |letter: &String| letters.iter().position(|l| l == letter);
    let mut order: Vec<usize> = v.ranking.iter().filter_map(at).collect();
    let mut unique = order.clone();
    unique.sort_unstable();
    unique.dedup();
    require(unique.len() == entrants.len(), "INVALID_ASSESSMENT")?;
    let views = order
        .drain(..)
        .map(|i| {
            let j = v
                .views
                .iter()
                .find(|j| j.letter == letters[i])
                .ok_or("INVALID_ASSESSMENT")?;
            Ok(View {
                board_id: entrants[i].clone(),
                place: i,
                strength: j.strength.clone(),
                weakness: j.weakness.clone(),
                generic: j.generic,
                finished: j.finished,
                belongs: j.belongs,
            })
        })
        .collect::<R<Vec<_>>>()?;
    // However striking, a page that could be another business is not a redesign.
    let choice = at(&v.choice).filter(|i| views.iter().any(|w| w.place == *i && w.belongs));
    Ok(Advice {
        board_id: choice.and_then(|i| entrants[i].clone()),
        reason: v.reason,
        improve: v.improve,
        views,
    })
}

/// The list the director was given, repeated to the author from the same source.
fn formulas() -> R<&'static str> {
    include_str!("../../../../prompts/direction.md")
        .split("**Formule da lasciare agli altri.**")
        .nth(1)
        .and_then(|rest| rest.split("\n\n").next())
        .map(str::trim)
        .ok_or_else(|| "INVALID_REQUEST".into())
}

fn text_of<'a>(v: &'a Value, key: &str) -> R<&'a str> {
    v[key].as_str().ok_or_else(|| "INVALID_HTML".into())
}

/// What the person said they like, across this project's saved profiles.
fn preferences(s: &Store) -> R<Vec<String>> {
    let mut all = vec![];
    for profile in s.memory_profiles()? {
        all.extend(s.memory_profile(&profile.id)?.preferences);
    }
    all.truncate(24);
    Ok(all)
}

fn rejected(doc: &Studio) -> Vec<Value> {
    doc.history
        .iter()
        .rev()
        .filter(|h| h.get("boards").is_some())
        .take(3)
        .map(|h| {
            let ideas: Vec<_> = h["boards"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|b| json!({"title":b["title"],"concept":b["concept"]}))
                .collect();
            json!({"reason":h["reason"],"ideas":ideas})
        })
        .collect()
}

/// Register one picture from the person's own site for this proposal only.
fn keep(
    s: &mut Store,
    p: &Project,
    page: &str,
    report: &str,
    image: &Value,
    bytes: Vec<u8>,
) -> R<Option<String>> {
    let sha256 = digest(&bytes);
    require(image["sha256"] == sha256, "CAPTURE_MISMATCH")?;
    let known = library::registered(s)?;
    if let Some(old) = known
        .iter()
        .find(|v| v.client == p.key && v.sha256 == sha256)
    {
        return Ok((old.role == Role::Asset && old.eligible(true)).then(|| old.id.clone()));
    }
    let kind = if image["kind"] == "logo" {
        "logo"
    } else {
        "photo"
    };
    let name = format!("{kind}-{}", &sha256[..6]);
    let note = image["alt"]
        .as_str()
        .filter(|a| !a.trim().is_empty())
        .unwrap_or(tr(
            "Immagine pubblicata sul sito, senza descrizione.",
            "Image published on the site, without a description.",
        ));
    let source: design_harness_design::sources::Source = serde_json::from_value(json!({
        "client":p.key,"id":name,"sha256":sha256,"role":"asset","image_id":format!("{name}.png"),
        "origin":page,"permissions":{"local":true,"index":true,"vision":true,"external":true},
        "content":note,"criterion":note,
        "limits":tr("Materiale del sito della persona, per questa proposta. Nessuna redistribuzione.", "Material from the person's site, for this proposal. No redistribution."),
        "material":{"kind":kind,"identification":note,"license":tr("Autorizzato dalla persona per questa proposta.", "Authorised by the person for this proposal."),
            "report_sha256":report,"metadata_url":image["url"],"modify":kind=="photo","website":true,"distribute":false}
    }))?;
    source.validate()?;
    match library::save_material(s, source, bytes) {
        Ok(_) => Ok(Some(name)),
        Err(e) if e.to_string() == "MATERIAL_CONFLICT" => Ok(None),
        Err(e) => Err(e),
    }
}

fn real() -> Tools<'static> {
    Tools {
        ask: &ai::generate,
        look: &look,
    }
}

pub(super) fn propose(p: &Project, s: Store, doc: Studio, order: Order) -> R<Value> {
    start(p, s, doc, order, &real())
}

fn start(p: &Project, s: Store, doc: Studio, order: Order, tools: &Tools) -> R<Value> {
    doc.exploring(order.revision)?;
    require(doc.boards.is_empty(), "OPEN_PROPOSALS")?;
    require(
        order.note.as_ref().is_none_or(|n| line(n)),
        "INVALID_REQUEST",
    )?;
    require(
        order
            .page
            .as_ref()
            .is_none_or(|v| v.starts_with("https://") && v.len() <= 768),
        "PUBLIC_PAGE_REQUIRED",
    )?;
    session(p, s, doc, order, tools, (CALLS, SECONDS), |job| {
        let result = job.run();
        // Whatever passed its checks is worth showing, even without a critique.
        let mut s = p.store()?;
        let mut doc = explore::load(&s, job.sid)?;
        if !doc.boards.is_empty() && doc.chosen.is_none() {
            doc.state = Stage::Gallery;
            doc.save_frame(&mut s, None)?;
        }
        result
    })
}

/// One consented job: bounded calls, bounded time, one owner, one ending.
fn session(
    p: &Project,
    mut s: Store,
    mut doc: Studio,
    order: Order,
    tools: &Tools,
    (calls, seconds): (u32, u32),
    work: impl FnOnce(&Job) -> R<()>,
) -> R<Value> {
    require(order.confirm, "CONFIRM_REQUIRED")?;
    online(p, &doc)?;
    if let Some(note) = &order.note {
        doc.atelier.get_or_insert_default().asked.push(note.clone());
    }
    let started = Instant::now();
    let seconds = seconds * patience(order.effort.as_deref());
    let (_owner, id, cancel) = explore::begin(p, &mut s, &mut doc, calls, seconds)?;
    let sid = doc.session_id.clone();
    drop(s);
    let result = (|| {
        let desk = tempfile::Builder::new().prefix("atelier-").tempdir()?;
        private(desk.path())?;
        work(&Job {
            p,
            sid: &sid,
            id: &id,
            order: &order,
            tools,
            cancel: &cancel,
            deadline: started + Duration::from_secs(seconds.into()),
            desk: desk.path(),
        })
    })();
    explore::settle(p, &sid, &id, started, &cancel, result)
}

#[cfg(test)]
mod tests;
