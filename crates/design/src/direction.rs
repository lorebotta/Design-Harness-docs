use crate::{Result, digest, good_id};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Requirement {
    pub id: String,
    pub fact: String,
    pub evidence: String,
    pub check: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProductBrief {
    pub goal: String,
    pub locale: String,
    pub audience: Option<String>,
    pub primary_flow: Vec<String>,
    pub requirements: Vec<Requirement>,
    pub assumptions: Vec<String>,
    pub unknowns: Vec<String>,
    pub invariants: Vec<String>,
}
impl ProductBrief {
    pub fn from_goal(goal: &str) -> Result<Self> {
        let goal = goal.trim();
        if goal.is_empty() || goal.len() > 16 * 1024 {
            return Err("BRIEF_LENGTH".into());
        }
        Ok(Self {
            goal: goal.into(),
            locale: "it-IT".into(),
            audience: None,
            primary_flow: vec![],
            requirements: vec![],
            assumptions: vec![],
            unknowns: vec![],
            invariants: vec![],
        })
    }
    pub fn validate(&self) -> Result<()> {
        if self.goal.trim().is_empty()
            || self.primary_flow.is_empty()
            || self.primary_flow.len() > 24
            || self.requirements.is_empty()
            || self.requirements.len() > 64
        {
            return Err("INCOMPLETE_PRODUCT_CONTRACT".into());
        }
        let mut seen = BTreeSet::new();
        for r in &self.requirements {
            if !good_id(&r.id)
                || !seen.insert(&r.id)
                || [&r.fact, &r.evidence, &r.check]
                    .iter()
                    .any(|s| s.trim().is_empty())
            {
                return Err("UNTRACEABLE_REQUIREMENT".into());
            }
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Layout {
    Sequence,
    Split,
    Collection,
    Editorial,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Presentation {
    List,
    Table,
    Story,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Navigation {
    Anchors,
    ContentsFirst,
    Inline,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Interaction {
    Details,
    Expanded,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DirectionTokens {
    pub background: String,
    pub ink: String,
    pub accent: String,
    pub font: String,
    pub space: u8,
}
impl Default for DirectionTokens {
    fn default() -> Self {
        Self {
            background: "#faf9f7".into(),
            ink: "#202124".into(),
            accent: "#234e68".into(),
            font: "system".into(),
            space: 16,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    pub id: String,
    pub title: String,
    pub body: String,
    pub meta: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Section {
    pub id: String,
    pub title: String,
    pub entries: Vec<Entry>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Concept {
    pub id: String,
    pub title: String,
    pub thesis: String,
    pub primary_task: String,
    pub mobile: String,
    pub layout: Layout,
    pub navigation: Navigation,
    pub presentation: Presentation,
    pub interaction: Interaction,
    pub risk: String,
    pub omissions: Vec<String>,
    pub references: Vec<String>,
    #[serde(default)]
    pub tokens: DirectionTokens,
    pub sections: Vec<Section>,
}
fn text_ok(s: &str, n: usize) -> bool {
    !s.trim().is_empty()
        && s.len() <= n
        && !s
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t' | '\r'))
}
fn hex(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
}
fn rgb(s: &str) -> [u8; 3] {
    [
        u8::from_str_radix(&s[1..3], 16).unwrap(),
        u8::from_str_radix(&s[3..5], 16).unwrap(),
        u8::from_str_radix(&s[5..7], 16).unwrap(),
    ]
}
fn itemmap(c: &Concept) -> BTreeMap<String, (&str, &str, &str)> {
    c.sections
        .iter()
        .flat_map(|s| &s.entries)
        .map(|e| {
            (
                e.id.clone(),
                (e.title.as_str(), e.body.as_str(), e.meta.as_str()),
            )
        })
        .collect()
}
fn dimensions(c: &Concept) -> [String; 5] {
    [
        format!("{:?}", c.layout),
        format!("{:?}", c.navigation),
        format!("{:?}", c.presentation),
        format!("{:?}", c.interaction),
        c.sections
            .iter()
            .flat_map(|s| &s.entries)
            .map(|e| e.id.as_str())
            .collect::<Vec<_>>()
            .join("|"),
    ]
}
impl Concept {
    pub fn validate(&self) -> Result<()> {
        if !good_id(&self.id)
            || [
                &self.title,
                &self.thesis,
                &self.primary_task,
                &self.mobile,
                &self.risk,
            ]
            .iter()
            .any(|s| !text_ok(s, 1024))
            || self.sections.is_empty()
            || self.sections.len() > 48
            || self.omissions.len() > 32
            || self.references.len() > 16
        {
            return Err("CONCEPT_FIELDS".into());
        }
        if ![
            &self.tokens.ink,
            &self.tokens.accent,
            &self.tokens.background,
        ]
        .iter()
        .all(|s| hex(s))
            || !["system", "serif", "mono"].contains(&self.tokens.font.as_str())
            || !(4..=36).contains(&self.tokens.space)
        {
            return Err("INVALID_DESIGN_TOKENS".into());
        }
        let mut seen = BTreeSet::new();
        let mut total = 0;
        for s in &self.sections {
            if !good_id(&s.id)
                || !text_ok(&s.title, 360)
                || !seen.insert(s.id.clone())
                || s.entries.len() > 128
            {
                return Err("INVALID_SECTION".into());
            }
            for e in &s.entries {
                total += 1;
                if !good_id(&e.id)
                    || !seen.insert(e.id.clone())
                    || !text_ok(&e.title, 512)
                    || e.body.len() > 8192
                    || e.meta.len() > 512
                {
                    return Err("INVALID_ENTRY".into());
                }
            }
        }
        if total == 0 || total > 384 {
            return Err("INVALID_CONTENT_COUNT".into());
        }
        Ok(())
    }
    /// Changing colors or type alone is never a distinct alternative.
    pub fn validate_set(cs: &[Concept]) -> Result<()> {
        if !(2..=8).contains(&cs.len()) {
            return Err("NEED_2_TO_8_CONCEPTS".into());
        }
        let mut ids = BTreeSet::new();
        for c in cs {
            c.validate()?;
            if !ids.insert(&c.id) {
                return Err("DUPLICATE_CONCEPT_ID".into());
            }
        }
        let content = itemmap(&cs[0]);
        for (i, c) in cs.iter().enumerate() {
            if itemmap(c) != content {
                return Err("UNEQUAL_COMPARISON_CONTENT".into());
            }
            let a = dimensions(c);
            for other in &cs[..i] {
                let b = dimensions(other);
                if a.iter().zip(b).filter(|(x, y)| *x != y).count() < 2 {
                    return Err("INSUFFICIENT_STRUCTURAL_DIVERSITY".into());
                }
            }
        }
        Ok(())
    }
}
fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}
fn colors(s: &str) -> Value {
    let rgb = rgb(s);
    json!({"$type":"color","$value":{"colorSpace":"srgb","components":rgb.map(|c|c as f64/255.),"alpha":1}})
}
#[derive(Clone, Debug, Serialize)]
pub struct EditableCandidate {
    pub html: String,
    pub css: String,
    pub tokens: Value,
    pub content: Value,
    pub rationale: String,
    pub snapshot_digest: String,
}
/// Safe portable document from data, not a way to inject web code. Project-specific code and
/// dynamic actions belong to the separately scoped implementation phase, never invented here.
pub fn render_candidate(c: &Concept) -> Result<EditableCandidate> {
    c.validate()?;
    let font = match c.tokens.font.as_str() {
        "serif" => "Georgia, serif",
        "mono" => "ui-monospace, monospace",
        _ => "system-ui, sans-serif",
    };
    let tokens = json!({"color":{"ink":colors(&c.tokens.ink),"paper":colors(&c.tokens.background),"accent":colors(&c.tokens.accent)},"space":{"base":{"$type":"dimension","$value":{"value":c.tokens.space,"unit":"px"}}}});
    let mut css = format!(
        ":root {{--ink:{};--paper:{};--accent:{};--space:{}px;font-family:{};color:var(--ink);background:var(--paper)}}\n",
        c.tokens.ink, c.tokens.background, c.tokens.accent, c.tokens.space, font
    );
    css.push_str(include_str!("preview.css"));
    let mut nav = String::new();
    if !matches!(c.navigation, Navigation::Inline) {
        nav.push_str("<nav aria-label=\"Indice\"><ul>");
        for s in &c.sections {
            nav.push_str(&format!(
                "<li><a href=\"#s-{}\">{}</a></li>",
                s.id,
                esc(&s.title)
            ))
        }
        nav.push_str("</ul></nav>")
    }
    let mut body = String::new();
    for s in &c.sections {
        body.push_str(&format!(
            "<section id=\"s-{}\" aria-labelledby=\"h-{}\"><h2 id=\"h-{}\">{}</h2>",
            s.id,
            s.id,
            s.id,
            esc(&s.title)
        ));
        if matches!(c.presentation, Presentation::Table) {
            body.push_str("<div class=\"table-scroll\" tabindex=\"0\"><table><thead><tr><th scope=\"col\">Voce</th><th scope=\"col\">Dettaglio</th></tr></thead><tbody>")
        } else if matches!(c.presentation, Presentation::List) {
            body.push_str("<ul class=\"entries\">")
        }
        for e in &s.entries {
            let title = esc(&e.title);
            let detail = esc(&e.body);
            let meta = esc(&e.meta);
            let id = format!("e-{}", e.id);
            let content = if matches!(c.interaction, Interaction::Details) && !e.body.is_empty() {
                format!("<details><summary>{title}</summary><p>{detail}</p></details>")
            } else {
                format!("<strong>{title}</strong><p>{detail}</p>")
            };
            match c.presentation {
                Presentation::Table => body.push_str(&format!(
                    "<tr id=\"{id}\"><th scope=\"row\">{content}</th><td>{meta}</td></tr>"
                )),
                Presentation::List => body.push_str(&format!(
                    "<li id=\"{id}\">{content}<small>{meta}</small></li>"
                )),
                Presentation::Story => body.push_str(&format!(
                    "<article id=\"{id}\">{content}<small>{meta}</small></article>"
                )),
            }
        }
        if matches!(c.presentation, Presentation::Table) {
            body.push_str("</tbody></table></div>")
        } else if matches!(c.presentation, Presentation::List) {
            body.push_str("</ul>")
        }
        body.push_str("</section>");
    }
    let title = esc(&c.title);
    let h = format!("<header><h1>{title}</h1></header>");
    let html = format!(
        "<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>{title}</title><link rel=\"stylesheet\" href=\"style.css\"></head><body><a class=\"skip\" href=\"#main\">Vai al contenuto</a><div class=\"shell\">{}<main id=\"main\" tabindex=\"-1\" class=\"{}\">{body}</main></div></body></html>",
        if matches!(c.navigation, Navigation::ContentsFirst) {
            format!("{nav}{h}")
        } else {
            format!("{h}{nav}")
        },
        match c.layout {
            Layout::Sequence => "sequence",
            Layout::Split => "split",
            Layout::Collection => "collection",
            Layout::Editorial => "editorial",
        }
    );
    let snapshot_digest = digest(format!("{html}\0{css}").as_bytes());
    Ok(EditableCandidate {
        html,
        css,
        tokens,
        content: serde_json::to_value(&c.sections).map_err(|e| e.to_string())?,
        rationale: format!("{}\n\nMobile: {}\nRischio: {}", c.thesis, c.mobile, c.risk),
        snapshot_digest,
    })
}
