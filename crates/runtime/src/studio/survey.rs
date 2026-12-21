//! A public URL and its explicit scope. No project files, inherited credentials, queue or retry.
use super::*;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Report {
    page: String,
    sha256: String,
    items: Vec<Lead>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    unavailable: Vec<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Lead {
    kind: String,
    url: String,
    via: String,
}

fn allowed(p: &Project, doc: &Studio) -> R<()> {
    let settings = p.settings()?;
    let opted_in = if p.meta()?.join("settings.json").exists() {
        settings["offline"] == false && settings["online_research"] == true
    } else {
        doc.options["online_research"] == true
    };
    require(
        opted_in && doc.options["offline"] != true && doc.options["no_network"] != true,
        "RESEARCH_OFFLINE",
    )
}

enum Resource {
    Image,
    Page,
    Site,
}

fn fetch(p: &Project, doc: &Studio, url: &str, resource: Resource) -> R<Vec<u8>> {
    let worker = resources()?.join("apps/desktop");
    require(
        worker.join("research.mjs").is_file() && worker.join("node_modules/parse5").is_dir(),
        "RESEARCH_WORKER_MISSING",
    )?;
    let node =
        doctor::executable(std::env::var_os("PATH").as_deref(), "node").ok_or("NODE_MISSING")?;
    // Use a private, bounded result file. The child cannot open the project or
    // write to its working directory. No raw publisher markup is persisted.
    let folder = tempfile::Builder::new().prefix("research-").tempdir()?;
    private(folder.path())?;
    let result = folder.path().join("result.json");
    let mut cmd = Command::new(node);
    cmd.current_dir(worker)
        .env_clear()
        .args([
            "--permission",
            "--allow-net",
            "--allow-fs-read=.",
            "--max-old-space-size=128",
            "research.mjs",
        ])
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .stdout(fs::File::create_new(&result)?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
        cmd.env(
            "SystemRoot",
            std::env::var_os("SystemRoot").ok_or("SYSTEM_ROOT_MISSING")?,
        );
    }
    let mut request = json!({"url":url,"image":matches!(resource,Resource::Image)});
    if matches!(resource, Resource::Site) {
        request["site"] = json!(true);
    }
    let input = serde_json::to_vec(&request)?;
    allowed(p, doc)?;
    let mut child = cmd.spawn()?;
    let until = Instant::now()
        + Duration::from_secs(if matches!(resource, Resource::Site) {
            50
        } else {
            12
        });
    let status = (|| -> R<_> {
        child
            .stdin
            .take()
            .ok_or("RESEARCH_UNAVAILABLE")?
            .write_all(&input)?;
        loop {
            if let Some(status) = child.try_wait()? {
                return Ok(status);
            }
            allowed(p, doc)?;
            require(Instant::now() < until, "RESEARCH_TIMEOUT")?;
            std::thread::sleep(Duration::from_millis(80));
        }
    })();
    let status = status.inspect_err(|_| {
        let _ = child.kill();
        let _ = child.wait();
    })?;
    if status.code() == Some(2) {
        return fail("PUBLIC_PAGE_REQUIRED");
    }
    if status.code() == Some(3) {
        return fail("RESEARCH_ROBOTS");
    }
    require(status.success(), "RESEARCH_UNAVAILABLE")?;
    allowed(p, doc)?;
    bounded(
        &result,
        match resource {
            Resource::Image => 16 * 1024 * 1024,
            Resource::Page => 192 * 1024,
            Resource::Site => 768 * 1024,
        },
    )
}

fn check(report: &Report) -> R<()> {
    require(
        design_harness_core::valid_digest(&report.sha256)
            && report.page.starts_with("https://")
            && report.page.len() <= 768
            && report.unavailable.len() <= 3
            && report
                .unavailable
                .iter()
                .all(|u| u.starts_with("https://") && u.len() <= 768)
            && report.items.len() <= 180
            && report.items.iter().all(|i| {
                matches!(
                    i.kind.as_str(),
                    "logo"
                        | "photo"
                        | "social"
                        | "review"
                        | "placeholder"
                        | "graphic"
                        | "unverified"
                ) && i.url.starts_with("https://")
                    && i.url.len() <= 768
                    && i.via.len() <= 24
            }),
        "RESEARCH_UNAVAILABLE",
    )
}

pub(super) fn record(
    p: &Project,
    doc: &mut Studio,
    page: &str,
    confirm: bool,
    site: bool,
) -> R<()> {
    record_with(p, doc, page, confirm, site, fetch)
}

fn record_with(
    p: &Project,
    doc: &mut Studio,
    page: &str,
    confirm: bool,
    site: bool,
    read: impl FnOnce(&Project, &Studio, &str, Resource) -> R<Vec<u8>>,
) -> R<()> {
    allowed(p, doc)?;
    require(confirm, "RESEARCH_CONFIRM_REQUIRED")?;
    require(
        !page.is_empty() && page.len() <= 768,
        "PUBLIC_PAGE_REQUIRED",
    )?;
    let limit = if site { 4 } else { 1 };
    require(doc.surveys.len() + limit <= 16, "RESEARCH_LIMIT")?;
    let bytes = read(
        p,
        doc,
        page,
        if site { Resource::Site } else { Resource::Page },
    )?;
    let reports: Vec<Report> = if site {
        serde_json::from_slice(&bytes)?
    } else {
        vec![serde_json::from_slice(&bytes)?]
    };
    require(
        !reports.is_empty() && reports.len() <= limit,
        "RESEARCH_UNAVAILABLE",
    )?;
    allowed(p, doc)?;
    let before = doc.surveys.len();
    for report in reports {
        check(&report)?;
        if !doc
            .surveys
            .iter()
            .any(|r| r.page == report.page && r.sha256 == report.sha256)
        {
            doc.surveys.push(report);
        }
    }
    require(doc.surveys.len() > before, "RESEARCH_UNCHANGED")
}

pub(super) fn counts(doc: &Studio) -> BTreeMap<&str, usize> {
    let mut totals = BTreeMap::new();
    let mut seen = std::collections::BTreeSet::new();
    for item in doc.surveys.iter().flat_map(|report| &report.items) {
        if seen.insert((&item.url, &item.kind)) {
            *totals.entry(item.kind.as_str()).or_insert(0) += 1;
        }
    }
    totals
}

pub(super) fn image(
    p: &Project,
    doc: &Studio,
    page: &str,
    report: &str,
    url: &str,
    confirm: bool,
    as_kind: Option<MaterialKind>,
) -> R<Vec<u8>> {
    check_lead(doc, page, report, url, confirm, as_kind)?;
    fetch(p, doc, url, Resource::Image)
}

fn check_lead(
    doc: &Studio,
    page: &str,
    report: &str,
    url: &str,
    confirm: bool,
    as_kind: Option<MaterialKind>,
) -> R<()> {
    require(confirm, "RESEARCH_CONFIRM_REQUIRED")?;
    let item = doc
        .surveys
        .iter()
        .find(|r| r.page == page && r.sha256 == report)
        .and_then(|r| r.items.iter().find(|i| i.url == url))
        .ok_or("UNKNOWN_MATERIAL")?;
    require(
        matches!(
            item.kind.as_str(),
            "logo" | "photo" | "unverified" | "graphic"
        ),
        "UNKNOWN_MATERIAL",
    )?;
    if as_kind == Some(MaterialKind::Photo) {
        require(
            !doc.surveys
                .iter()
                .flat_map(|r| &r.items)
                .any(|i| i.url == url && i.kind == "logo"),
            "INVALID_MATERIAL",
        )?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Approval {
    id: String,
    kind: MaterialKind,
    identification: String,
    license: String,
    modify: bool,
    #[serde(default)]
    codex_vision: bool,
}

impl Approval {
    pub(super) fn kind(&self) -> MaterialKind {
        self.kind
    }

    pub(super) fn source(
        &self,
        client: &str,
        page: &str,
        report: &str,
        url: &str,
        sha256: &str,
    ) -> R<design_harness_design::sources::Source> {
        require(
            design_harness_core::valid_id(&self.id)
                && self.id.len() <= 64
                && !self.id.starts_with("open-")
                && design_harness_core::valid_digest(sha256)
                && [&self.identification, &self.license]
                    .iter()
                    .all(|v| !v.trim().is_empty() && v.chars().count() <= 1024),
            "INVALID_MATERIAL",
        )?;
        let usage = if self.modify {
            "Uso nel sito, modifica locale ammessa."
        } else {
            "Uso nel sito solo per intero. Nessuna modifica."
        };
        let limits = if self.codex_vision {
            format!(
                "{usage} Visione Codex solo con consenso per incarico. Nessuna redistribuzione."
            )
        } else {
            format!("{usage} Nessun invio o redistribuzione.")
        };
        let source: design_harness_design::sources::Source = serde_json::from_value(json!({
            "client":client,"id":self.id,"sha256":sha256,"role":"asset","image_id":format!("{}.png",self.id),
            "origin":page,"permissions":{"local":true,"index":true,"vision":true,"external":false},
            "content":self.identification,"criterion":self.identification,
            "limits":limits,
            "material":{"kind":self.kind,"identification":self.identification,"license":self.license,"report_sha256":report,
                "codex_vision":self.codex_vision,
                "metadata_url":url,"modify":self.modify,"website":true,"distribute":false}
        }))?;
        source.validate()?;
        Ok(source)
    }
}

impl Studio {
    pub(super) fn require_materials(&mut self, required: Vec<MaterialKind>) -> R<()> {
        for kind in required {
            if !self.required_materials.contains(&kind) {
                require(
                    self.studies.is_empty() && self.boards.is_empty(),
                    "REQUIRED_MATERIALS_LOCKED",
                )?;
                self.required_materials.push(kind);
            }
        }
        Ok(())
    }

    pub(super) fn include_materials(
        &self,
        s: &Store,
        sources: &mut Vec<Selection>,
        audience: library::Audience<'_>,
        text_only: bool,
    ) -> R<()> {
        for &kind in &self.required_materials {
            require(!text_only, "MATERIAL_REQUIRED")?;
            if sources
                .iter()
                .any(|a| a.material.as_ref().is_some_and(|m| m.kind == kind))
            {
                continue;
            }
            // One authorized original is unambiguous. Never guess which of
            // several photographs or marks the art director intends.
            let mut candidates = library::required_candidates(s, kind, audience)?;
            require(candidates.len() == 1, "MATERIAL_REQUIRED")?;
            require(sources.len() < 4, "SOURCE_SELECTION_LIMIT")?;
            sources.push(candidates.remove(0));
        }
        Ok(())
    }

    pub(super) fn check_usage(&self, study: &Study, used: impl Fn(&str) -> bool) -> R<()> {
        for &kind in &self.required_materials {
            require(
                study.sources.iter().any(|item| {
                    item.material.as_ref().is_some_and(|m| m.kind == kind) && used(&item.image_id)
                }),
                "MATERIAL_MUST_BE_USED",
            )?;
        }
        Ok(())
    }

    pub(super) fn check_layout(&self, study: &Study, layout: &Value) -> R<()> {
        let layers = layout["layers"].as_array().ok_or("LAYERS_REQUIRED")?;
        self.check_usage(study, |name| {
            layers.iter().any(|l| {
                let on_canvas = |pos: &str, size: &str| {
                    l[pos]
                        .as_i64()
                        .zip(l[size].as_i64())
                        .zip(layout[size].as_i64())
                        .is_some_and(|((x, w), max)| x < max && x.saturating_add(w) > 0)
                };
                l["type"] == "image"
                    && l["file"] == name
                    && on_canvas("x", "width")
                    && on_canvas("y", "height")
            })
        })
    }
}

#[cfg(test)]
#[path = "research_rights_tests.rs"]
mod rights_tests;
