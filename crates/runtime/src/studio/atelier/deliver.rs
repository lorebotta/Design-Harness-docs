//! The finished site as a folder the person can open, keep and hand over: the
//! page in `sito`, and beside it why it looks like this and what was checked.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::fmt::Write as _;

fn media(name: &str) -> R<&'static str> {
    Ok(match name.rsplit('.').next().unwrap_or("") {
        "html" => "text/html",
        "css" => "text/css",
        "png" => "image/png",
        "webp" => "image/webp",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => return fail("UNSUPPORTED_FILE"),
    })
}

fn files(s: &Store, doc: &Studio, run: &str) -> R<BTreeMap<String, Vec<u8>>> {
    build::source_snapshot(s, doc.version(run)?)?
        .files
        .into_iter()
        .map(|(name, hash)| Ok((name, s.read_blob(&hash.ok_or("SNAPSHOT_INCOMPLETE")?)?)))
        .collect()
}

/// Exact bytes of one saved version, for the isolated preview.
pub(in crate::studio) fn open(s: &Store, doc: &Studio, run: &str) -> R<Value> {
    let mut out = serde_json::Map::new();
    for (name, bytes) in files(s, doc, run)? {
        let media = media(&name)?;
        out.insert(name, json!({"media":media,"b64":STANDARD.encode(bytes)}));
    }
    Ok(json!({"run_id":run,"files":out}))
}

/// Colours, fonts and measures the page declares once in `:root`.
fn tokens(html: &str) -> Value {
    let root = html
        .split(":root")
        .nth(1)
        .and_then(|v| v.split('{').nth(1))
        .and_then(|v| v.split('}').next())
        .unwrap_or("");
    let mut out = json!({});
    for row in root.split(';') {
        let Some((name, value)) = row.split_once(':') else {
            continue;
        };
        let Some(name) = name.rsplit("--").next().map(str::trim).filter(|n| {
            row.contains("--")
                && !n.is_empty()
                && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        }) else {
            continue;
        };
        let value = value.trim();
        let hex = value.strip_prefix('#').filter(|h| h.len() == 6);
        let channel = |i: usize| {
            hex.and_then(|h| u8::from_str_radix(h.get(i..i + 2)?, 16).ok())
                .map(|v| f64::from(v) / 255.)
        };
        let split = value.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-'));
        let (kind, token) =
            if let (Some(r), Some(g), Some(b)) = (channel(0), channel(2), channel(4)) {
                (
                    "color",
                    json!({"colorSpace":"srgb","components":[r,g,b],"alpha":1}),
                )
            } else if let Some((n, unit)) = split
                .map(|i| value.split_at(i))
                .and_then(|(n, u)| Some((n.parse::<f64>().ok()?, u)))
                .filter(|(_, u)| matches!(*u, "px" | "rem"))
            {
                ("dimension", json!({"value":n,"unit":unit}))
            } else if value.starts_with(['"', '\'']) {
                let family: Vec<_> = value
                    .split(',')
                    .map(|f| f.trim().trim_matches(['"', '\'']))
                    .collect();
                ("fontFamily", json!(family))
            } else {
                continue;
            };
        let mut trial = out.clone();
        trial[kind][name] = json!({"$type":kind,"$value":token});
        // A value outside the shared format stays in the page only.
        if design::validate_design_tokens(&trial).is_ok() {
            out = trial;
        }
    }
    out
}

/// What each automatic check means to someone who does not write code.
pub(super) fn explain(check: &str) -> String {
    let (kind, width) = check.rsplit_once('-').unwrap_or((check, ""));
    let what = match kind {
        "flow" => "i passi di prova non arrivano in fondo",
        "axe-auto" => "il controllo di accessibilità trova un problema serio",
        "axe-reached" => "dopo i passi di prova l'accessibilità ha un problema serio",
        "render" => "qualcosa esce dal bordo, manca o dà errore",
        _ => return "la verifica non è arrivata in fondo".into(),
    };
    format!("a {width} px {what}")
}

fn notes(s: &Store, doc: &Studio, run: &str) -> R<(String, String)> {
    let board = doc.board(doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")?)?;
    // Projects made before page proposals have a drawing and no written idea.
    let idea: Option<Idea> = board
        .layouts
        .get("page")
        .map(|hash| {
            R::Ok(serde_json::from_value(
                s.studio_layout(hash)?["idea"].clone(),
            )?)
        })
        .transpose()?;
    let state = doc.atelier.as_ref();
    let mut d = format!(
        "# {}\n\nRichiesta: {}\n\n## L'idea\n\n{}\n\n",
        board.title, doc.brief, board.concept
    );
    if let Some(brand) = state.map(|a| &a.brand).filter(|b| !b.is_empty()) {
        write!(d, "## Il marchio, da conservare\n\n{brand}\n\n")?;
    }
    let sections = match &idea {
        Some(idea) => vec![
            ("Prima schermata", &idea.first_view),
            ("Struttura", &idea.structure),
            ("Caratteri", &idea.typography),
            ("Colori", &idea.colour),
            ("Fotografie", &idea.photos),
            ("Azione principale", &idea.action),
            ("Telefono", &idea.phone),
            ("Da tenere d'occhio", &idea.risk),
        ],
        None => vec![
            ("Da conservare", &board.preserve),
            ("Comportamento", &board.behavior),
        ],
    };
    for (title, body) in sections {
        write!(d, "## {title}\n\n{body}\n\n")?;
    }
    write!(d, "## Decisioni\n\n")?;
    match state.and_then(|v| v.decision.as_ref()) {
        Some(v) => writeln!(d, "- Scelta dall'harness su tua richiesta. {}", v.reason)?,
        None => writeln!(d, "- Proposta scelta da te.")?,
    }
    if let Some(advice) = state.and_then(|v| v.advice.as_ref()) {
        writeln!(d, "- Parere sulle proposte: {}", advice.reason)?;
    }
    for old in rejected(doc).iter().rev() {
        writeln!(
            d,
            "- Serie respinta: {}",
            old["reason"].as_str().unwrap_or("")
        )?;
    }
    for v in &doc.versions {
        if let Some((problem, preserve)) = v.finding() {
            writeln!(
                d,
                "- Correzione richiesta: {problem} Da conservare: {preserve}"
            )?;
        }
    }
    let references = state.map_or(&[][..], |v| &v.references);
    if !references.is_empty() {
        write!(d, "\n## Riferimenti studiati, mai copiati\n\n")?;
        for r in references {
            writeln!(d, "- <{}>: {}", r.url, r.study)?;
        }
    }
    d.push_str("\n## Per chi continua il lavoro\n\nColori, caratteri e misure ricorrenti sono variabili in `:root` nella pagina e in `design.tokens.json`. Cambiali lì, non nei singoli elementi. Le sezioni nuove devono nascere dall'idea qui sopra.\n");

    let measured = state
        .and_then(|v| v.outcome.as_ref())
        .filter(|o| o.run_id == run);
    let mut r = String::from("# Rapporto di consegna\n\n## Controlli eseguiti\n\n");
    r.push_str("Il sito è stato aperto in un browser a 320, 390, 768, 1024, 1440 e 1920 px. A ogni larghezza: passi di prova, immagini, errori, scorrimento orizzontale, regole automatiche di accessibilità WCAG A e AA.\n\n");
    match measured {
        Some(o) if o.checks.is_empty() => r.push_str("Esito: tutti superati.\n"),
        Some(o) => {
            r.push_str("Esito: restano questi difetti.\n\n");
            for c in &o.checks {
                writeln!(r, "- {}", explain(c))?;
            }
        }
        None => r.push_str("Esito: non disponibile per questa versione.\n"),
    }
    let (calls, tokens) = doc
        .explorations
        .iter()
        .flat_map(explore::Run::spent)
        .fold((0u32, 0u64), |(n, t), v| (n + 1, t + v));
    write!(
        r,
        "\n## Consumo\n\n{calls} richieste alla tua AI, {tokens} token dichiarati dal programma.\n"
    )?;
    r.push_str("\n## Cosa non è stato controllato\n\n- Il gusto: il parere viene da un'AI, il giudizio finale è tuo.\n- La pagina su telefoni veri, su Safari e Firefox e con lettori di schermo.\n- La verità di testi, prezzi e orari oltre a ciò che era già sul sito.\n- I diritti sulle fotografie: vengono dal tuo sito e restano sotto la tua responsabilità.\n\n## Per metterlo online\n\nCarica tutto il contenuto della cartella `sito`. Le altre pagine del sito attuale non sono state rifatte: i collegamenti portano ancora lì.\n");
    Ok((d, r))
}

/// Photographs weigh a tenth as WebP. Any trouble leaves the originals.
fn lighten(site: &mut BTreeMap<String, Vec<u8>>, tools: &Tools) -> R<()> {
    let folder = tempfile::Builder::new().prefix("deliver-").tempdir()?;
    let names: Vec<String> = site
        .keys()
        .filter(|n| n.ends_with(".png"))
        .cloned()
        .collect();
    for name in &names {
        atomic(&folder.path().join(name), &site[name])?;
    }
    if names.is_empty()
        || (tools.look)(
            &json!({"op":"webp","out":folder.path(),"files":names}),
            Path::new(""),
            Instant::now() + Duration::from_secs(60),
        )
        .is_err()
    {
        return Ok(());
    }
    let mut html = String::from_utf8(site["index.html"].clone())?;
    for name in names {
        let light = format!("{}.webp", name.trim_end_matches(".png"));
        let bytes = bounded(&folder.path().join(&light), 8 * 1024 * 1024)?;
        if bytes.len() < site[&name].len() {
            // Names carry a digest, so the text can only mean this file.
            html = html.replace(&name, &light);
            site.remove(&name);
            site.insert(light, bytes);
        }
    }
    site.insert("index.html".into(), html.into_bytes());
    Ok(())
}

fn destination(p: &Project) -> R<PathBuf> {
    let user = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(PathBuf::from)
        .filter(|v| v.is_absolute())
        .ok_or("EXPORT_FOLDER_REQUIRED")?;
    let known = registry(|rows| {
        let own = rows.iter().find(|r| r["id"] == p.key.as_str());
        let name = own.and_then(|r| r["name"].as_str()).unwrap_or("sito");
        Ok((name.to_owned(), false))
    })?;
    let name: String = known
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .take(60)
        .collect();
    let name = match name.trim_matches('-') {
        "" => "sito".to_owned(),
        v => v.to_owned(),
    };
    let base = user.join("Design Harness");
    fs::create_dir_all(&base)?;
    (1..500)
        .map(|n| {
            base.join(if n == 1 {
                name.clone()
            } else {
                format!("{name}-{n}")
            })
        })
        .find(|v| !v.exists())
        .ok_or_else(|| "EXPORT_DESTINATION_MUST_BE_NEW".into())
}

pub(in crate::studio) fn deliver(
    p: &Project,
    s: &Store,
    doc: &Studio,
    path: Option<PathBuf>,
) -> R<Value> {
    write_out(p, s, doc, path, &real())
}

pub(super) fn write_out(
    p: &Project,
    s: &Store,
    doc: &Studio,
    path: Option<PathBuf>,
    tools: &Tools,
) -> R<Value> {
    let run = doc.active_version.as_deref().ok_or("SITE_REQUIRED")?;
    let mut site = files(s, doc, run)?;
    let html = String::from_utf8(site["index.html"].clone())?;
    let (design_md, report) = notes(s, doc, run)?;
    for name in site.keys().cloned().collect::<Vec<_>>() {
        if name.ends_with(".ttf") {
            let hash = digest(&site[&name]);
            let (licence, text) = fonts::redistribution_notice(&name, &hash)?;
            site.insert(licence.to_owned(), text);
        }
    }
    lighten(&mut site, tools)?;
    let mut all: BTreeMap<String, Vec<u8>> = site
        .into_iter()
        .map(|(name, bytes)| (format!("sito/{name}"), bytes))
        .collect();
    all.insert("DESIGN.md".into(), design_md.into_bytes());
    all.insert("RAPPORTO.md".into(), report.into_bytes());
    all.insert(
        "design.tokens.json".into(),
        serde_json::to_vec_pretty(&tokens(&html))?,
    );
    let path = match path {
        Some(v) => v,
        None => destination(p)?,
    };
    export::write_new(&path, &all)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn root_variables_become_valid_tokens() {
        let v = tokens(
            "<style>:root{--ink:#102030;--space:24px;--title:\"Newsreader\", serif;--bad:clamp(1px,2vw,3px)}p{--no:#ffffff}</style>",
        );
        design::validate_design_tokens(&v).unwrap();
        assert_eq!(
            v["dimension"]["space"]["$value"],
            json!({"value":24.0,"unit":"px"})
        );
        assert_eq!(
            v["fontFamily"]["title"]["$value"],
            json!(["Newsreader", "serif"])
        );
        assert_eq!(v["color"].as_object().unwrap().len(), 1);
        assert!(v.to_string().find("bad").is_none());
        assert_eq!(
            explain("flow-320"),
            "a 320 px i passi di prova non arrivano in fondo"
        );
    }
}
