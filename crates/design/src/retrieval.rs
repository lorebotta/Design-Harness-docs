use crate::{Catalog, Signature, features, structural_similarity};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

type Terms = BTreeSet<String>;
pub(crate) fn terms(s: &str) -> Terms {
    const STOP: &[&str] = &[
        "a",
        "the",
        "for",
        "on",
        "or",
        "and",
        "is",
        "my",
        "to",
        "can",
        "with",
        "that",
        "it",
        "into",
        "be",
        "make",
        "no",
        "without",
        "una",
        "per",
        "come",
        "dal",
        "del",
        "dei",
        "che",
        "nel",
        "della",
        "delle",
        "le",
        "la",
        "con",
        "gli",
        "sul",
        "una",
        "uno",
        "senza",
        "voglio",
        "creare",
        "fai",
        "app",
        "website",
        "site",
        "sito",
        "interfaccia",
        "interface",
        "page",
        "pagina",
        "from",
        "see",
    ];
    let mut t = Terms::new();
    for w in s
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() > 1 && w.len() < 65)
        .take(256)
    {
        let word = w.to_lowercase();
        if STOP.contains(&word.as_str()) {
            continue;
        }
        let syn = match word.as_str() {
            "fotografo" | "fotografi" | "fotografia" | "fotografico" | "fotografici"
            | "photographer" | "shoots" | "shoot" => "photography",
            "agenda" | "orari" | "calendario" | "appointment" | "appuntamento" | "appuntamenti"
            | "schedule" | "calendar" => "scheduling",
            "prossimo" | "prossima" | "upcoming" => "next",
            "cercare" | "trovare" | "trova" => "find",
            "pagare" | "pagamento" | "pagamenti" => "checkout",
            "negozio" | "shop" | "ecommerce" => "commerce",
            "ordini" | "ordina" => "order",
            "variante" | "varianti" | "variants" => "variant",
            "filtri" | "filtrare" | "filters" => "filter",
            "indirizzo" | "indirizzi" => "address",
            "progetto" | "progetti" => "project",
            "tastiera" => "keyboard",
            "accessibilità" | "accessibile" => "accessibility",
            "revisione" | "confrontare" | "confronta" => "compare",
            "orario" | "tempo" => "time",
            "prezzo" | "prezzi" => "price",
            "modulo" | "moduli" => "form",
            "prenotare" | "prenotazione" | "prenotazioni" | "reservation" => "booking",
            "vuoto" | "vuota" | "vuoti" => "empty",
            "errore" | "errori" => "error",
            "carrello" => "cart",
            "lettura" | "leggi" | "leggere" => "read",
            "articolo" | "articoli" => "article",
            "tabella" | "tabelle" => "table",
            "transazione" | "transazioni" => "transactions",
            "galleria" | "gallerie" => "gallery",
            "prodotti" | "prodotto" => "product",
            "servizi" => "service",
            "architettura" => "architecture",
            "tessuti" => "material",
            _ => "",
        };
        if !syn.is_empty() {
            t.insert(syn.to_string());
        }
        t.insert(word);
    }
    t
}
pub(crate) fn overlap(a: &Terms, b: &Terms) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.;
    }
    a.intersection(b).count() as f64 / (a.len() as f64 * b.len() as f64).sqrt()
}
fn visual(a: &[f64], b: &[f64]) -> Option<f64> {
    (a.len() == 32 && b.len() == 32 && a.iter().chain(b).all(|v| (0.0..=1.0).contains(v)))
        .then(|| 1. - a.iter().zip(b).map(|(x, y)| (x - y).abs()).sum::<f64>() / 32.)
}
pub struct Query<'a> {
    pub goal: &'a str,
    pub limit: usize,
    pub family: Option<&'a str>,
    pub language: Option<&'a str>,
    pub structure: Option<&'a Signature>,
    pub appearance: Option<&'a [f64]>,
}
impl<'a> Query<'a> {
    pub fn new(goal: &'a str, limit: usize) -> Self {
        Self {
            goal,
            limit,
            family: None,
            language: None,
            structure: None,
            appearance: None,
        }
    }
}
#[derive(Clone, Debug, Serialize)]
pub struct SourceHit {
    pub id: String,
    pub origin: String,
    pub title: String,
    pub task: String,
    pub role: String,
    pub family: String,
    pub rights: String,
    pub transfer: String,
    pub avoid: String,
    pub retest: String,
    pub visual_status: String,
    pub channels: BTreeMap<String, usize>,
    pub relevance: f64,
    /// Both IDs resolve only within the installed owned seed; never URLs to arbitrary HTML.
    pub screenshot: Option<String>,
    pub graph: Option<String>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Research {
    pub positive: Vec<SourceHit>,
    pub counterexamples: Vec<SourceHit>,
    pub gaps: Vec<String>,
    pub professional_evidence: bool,
    pub text_channel: String,
}
impl Catalog {
    pub fn research(&self, goal: &str, limit: usize) -> Research {
        self.research_with_ranks(Query::new(goal, limit), None, None)
    }
    /// FTS ranks must be from the same validated catalog. Pass None for bounded token fallback, Some(empty) for a query with zero FTS hits.
    pub fn research_with_ranks(
        &self,
        q: Query<'_>,
        pos: Option<&[String]>,
        neg: Option<&[String]>,
    ) -> Research {
        let qt = terms(q.goal);
        let mut out = Research {
            positive: vec![],
            counterexamples: vec![],
            gaps: vec![],
            professional_evidence: false,
            text_channel: if pos.is_some() && neg.is_some() {
                "fts5"
            } else {
                "bounded_token_overlap"
            }
            .into(),
        };
        if q.limit == 0 || qt.is_empty() {
            out.gaps.push("EMPTY_QUERY".into());
            return out;
        }
        let max = q.limit.clamp(1, 6);
        for negative in [false, true] {
            let fts = if negative { neg } else { pos };
            type Candidate<'a> = (&'a Value, Terms, Option<Vec<f64>>);
            let mut universe: Vec<Candidate> = vec![];
            let mut scores: Vec<[Option<f64>; 4]> = vec![];
            for r in &self.rows {
                if (r["role"] == "negative") != negative {
                    continue;
                }
                let s = &r["structure"];
                if q.family.is_some_and(|x| s["family"] != x)
                    || q.language.is_some_and(|x| s["language"] != x)
                {
                    continue;
                }
                let id = r["id"].as_str().unwrap();
                let tags = s["tags"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join(" ");
                let functional = terms(&format!("{} {}", r["task"].as_str().unwrap(), tags));
                let textset = terms(&format!(
                    "{} {} {}",
                    s["title"].as_str().unwrap(),
                    tags,
                    r["summary"].as_str().unwrap()
                ));
                let text = match fts {
                    Some(ids) => ids
                        .iter()
                        .position(|i| i == id)
                        .map(|i| 1. / ((i + 1) as f64)),
                    None => Some(overlap(&qt, &textset)).filter(|n| *n > 0.),
                };
                let task = Some(overlap(&qt, &functional)).filter(|n| *n > 0.);
                let signature = self.signals.get(id);
                let vs = features(&s["visual_features"]);
                let graph = q
                    .structure
                    .zip(signature)
                    .and_then(|(a, b)| structural_similarity(a, b))
                    .filter(|n| *n > 0.);
                let app = q
                    .appearance
                    .zip(vs.as_ref())
                    .and_then(|(a, b)| visual(a, b))
                    .filter(|n| *n > 0.);
                if [text, task, graph, app].iter().all(Option::is_none) {
                    continue;
                }
                universe.push((r, functional, vs));
                scores.push([text, task, graph, app]);
            }
            let mut rrf = vec![0.; universe.len()];
            let mut channels = vec![BTreeMap::new(); universe.len()];
            for (col, (name, weight)) in [
                ("text", 1.),
                ("task", 2.),
                ("structure", 2.),
                ("appearance", 1.),
            ]
            .into_iter()
            .enumerate()
            {
                let mut ranked = (0..universe.len())
                    .filter(|i| scores[*i][col].is_some())
                    .collect::<Vec<_>>();
                ranked.sort_by(|i, j| {
                    scores[*j][col]
                        .unwrap()
                        .total_cmp(&scores[*i][col].unwrap())
                        .then_with(|| {
                            universe[*i].0["id"]
                                .as_str()
                                .cmp(&universe[*j].0["id"].as_str())
                        })
                });
                let mut last = None;
                let mut rank = 0;
                for (i, key) in ranked.into_iter().enumerate() {
                    if scores[key][col] != last {
                        rank = i + 1;
                        last = scores[key][col]
                    }
                    rrf[key] += weight / (60. + rank as f64);
                    channels[key].insert(name.to_string(), rank);
                }
            }
            let top = rrf.iter().copied().fold(0., f64::max);
            if top <= 0. {
                continue;
            }
            let mut selected: Vec<usize> = vec![];
            let mut origins = BTreeSet::new();
            let mut hashes = BTreeSet::new();
            let want = if negative {
                usize::from(max >= 2)
            } else {
                if max >= 2 { max - 1 } else { max }
            };
            let mut primary_family: Option<String> = None;
            for _ in 0..want {
                let candidate = (0..universe.len())
                    .filter(|i| {
                        let r = universe[*i].0;
                        !origins.contains(r["origin"].as_str().unwrap())
                            && !hashes.contains(r["digest"].as_str().unwrap())
                    })
                    .max_by(|i, j| {
                        let score = |k: usize| {
                            let row = &universe[k];
                            let mut redundancy: f64 = 0.;
                            for ix in &selected {
                                let other = &universe[*ix];
                                let sem = overlap(&row.1, &other.1);
                                let sig = self
                                    .signals
                                    .get(row.0["id"].as_str().unwrap())
                                    .zip(self.signals.get(other.0["id"].as_str().unwrap()))
                                    .and_then(|(a, b)| structural_similarity(a, b));
                                let sim = if let Some(g) = sig {
                                    (sem + g) / 2.
                                } else {
                                    sem
                                };
                                redundancy = redundancy.max(sim);
                            }
                            0.7 * rrf[k] / top - 0.3 * redundancy
                        };
                        score(*i).total_cmp(&score(*j)).then_with(|| {
                            universe[*j].0["id"]
                                .as_str()
                                .cmp(&universe[*i].0["id"].as_str())
                        })
                    });
                let Some(ix) = candidate else { break };
                let r = universe[ix].0;
                let s = &r["structure"];
                let v = |obj: &Value, k: &str| obj[k].as_str().unwrap_or("").to_string();
                let family = v(s, "family");
                let relative_role = if negative {
                    "negative"
                } else if primary_family.as_ref().is_some_and(|f| f != &family) {
                    "cross_domain"
                } else {
                    "direct"
                };
                if primary_family.is_none() {
                    primary_family = Some(family.clone());
                }
                let hit = SourceHit {
                    id: v(r, "id"),
                    origin: v(r, "origin"),
                    title: v(s, "title"),
                    task: v(r, "task"),
                    role: relative_role.into(),
                    family,
                    rights: v(r, "rights"),
                    transfer: if s["transfer"].is_string() {
                        v(s, "transfer")
                    } else {
                        v(s, "use")
                    },
                    avoid: v(s, "avoid"),
                    retest: v(s, "retest"),
                    visual_status: v(s, "visual_status"),
                    channels: channels[ix].clone(),
                    relevance: rrf[ix] / top,
                    screenshot: s["captures"].as_array().and_then(|a| {
                        a.iter()
                            .find_map(|c| c["screenshot"].as_str().map(str::to_string))
                    }),
                    graph: s["observed_graph"].as_str().map(str::to_string),
                };
                if negative {
                    out.counterexamples.push(hit)
                } else {
                    out.positive.push(hit)
                }
                origins.insert(r["origin"].as_str().unwrap());
                hashes.insert(r["digest"].as_str().unwrap());
                selected.push(ix);
            }
        }
        if out.positive.is_empty() {
            out.gaps.push("NO_RELEVANT_POSITIVE".into())
        }
        if !out.positive.iter().any(|r| r.role == "cross_domain") {
            out.gaps.push("NO_RELEVANT_CROSS_DOMAIN".into())
        }
        if out.counterexamples.is_empty() {
            out.gaps.push("NO_RELEVANT_COUNTEREXAMPLE".into())
        }
        out.gaps.push("NO_AUTHORIZED_PROFESSIONAL_CAPTURE".into());
        out
    }
}
