use super::*;

impl Store {
    pub fn studio(&self, session: &str) -> Result<Option<Value>> {
        checked_id(session)?;
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT document FROM studios WHERE session_id=?1",
                [session],
                |r| r.get(0),
            )
            .optional()?;
        Ok(raw.map(|s| serde_json::from_str(&s)).transpose()?)
    }

    /// Check the version inside the transaction. A retried choice cannot start a second build.
    pub fn save_studio(&mut self, session: &str, expected: u32, doc: &Value) -> Result<()> {
        self.save_studio_frame(session, expected, doc, None)
    }

    pub fn studio_layout(&self, digest: &str) -> Result<Value> {
        checked_hash(digest)?;
        let data: String = self
            .conn
            .query_row(
                "SELECT layout FROM studio_layouts WHERE digest=?1",
                [digest],
                |row| row.get(0),
            )
            .optional()?
            .ok_or(Error::Guard("MISSING_LAYOUT"))?;
        guard(core::digest(data.as_bytes()) == digest, "LAYOUT_CHANGED")?;
        Ok(serde_json::from_str(&data)?)
    }

    pub fn save_studio_frame(
        &mut self,
        session: &str,
        expected: u32,
        doc: &Value,
        layout: Option<&Value>,
    ) -> Result<()> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        Self::write_studio(&tx, session, expected, doc)?;
        if let Some(layout) = layout {
            let data = serde_json::to_string(layout)?;
            guard(data.len() <= 512 * 1024, "BOARD_TOO_LARGE")?;
            let hash = core::digest(data.as_bytes());
            tx.execute(
                "INSERT INTO studio_layouts(digest,layout) VALUES (?1,?2) ON CONFLICT DO NOTHING",
                params![hash, data],
            )?;
            let stored: String = tx.query_row(
                "SELECT layout FROM studio_layouts WHERE digest=?1",
                [hash],
                |row| row.get(0),
            )?;
            guard(stored == data, "LAYOUT_CHANGED")?;
        }
        tx.commit()?;
        Ok(())
    }
    fn write_studio(tx: &Connection, session: &str, expected: u32, doc: &Value) -> Result<()> {
        checked_id(session)?;
        let serialized = serde_json::to_string(doc)?;
        guard(serialized.len() <= 8 * 1024 * 1024, "STUDIO_SIZE_LIMIT")?;
        let revision = expected
            .checked_add(1)
            .ok_or(Error::Guard("REVISION_OVERFLOW"))?;
        guard(
            doc["revision"].as_u64() == Some(revision.into()),
            "INVALID_REVISION",
        )?;
        if expected == 0 {
            let exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM sessions WHERE id=?1)",
                [session],
                |r| r.get(0),
            )?;
            guard(exists, "UNKNOWN_SESSION")?;
            let created = tx.execute("INSERT INTO studios(session_id,revision,document) VALUES(?1,1,?2) ON CONFLICT DO NOTHING", params![session,serialized])?;
            guard(created == 1, "STUDIO_ALREADY_OPEN")?;
            let brief = doc["brief"].as_str().ok_or(Error::Guard("INVALID_BRIEF"))?;
            tx.execute(
                "INSERT INTO messages(session_id,role,text,created) VALUES(?1,'user',?2,?3)",
                params![session, brief, now()],
            )?;
        } else {
            let changed = tx.execute(
                "UPDATE studios SET revision=?2,document=?3 WHERE session_id=?1 AND revision=?4",
                params![session, revision, serialized, expected],
            )?;
            guard(changed == 1, "STALE_STUDIO")?;
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct Visual {
    pub sha256: String,
    pub width: u32,
    pub height: u32,
}

impl Store {
    pub fn check_studio_png(bytes: &[u8]) -> Result<(u32, u32)> {
        guard(bytes.len() <= 32 * 1024 * 1024, "VISUAL_TOO_LARGE")?;
        // A whole page on a computer: 1440 pixels wide, as tall as Chromium can draw it.
        let (width, height) = changes::validated_png(bytes, 96 * 1024 * 1024)?;
        guard(
            width <= 8192 && height <= 16_384 && width * height <= 24_000_000,
            "VISUAL_SIZE_LIMIT",
        )?;
        Ok((width, height))
    }
    /// Fingerprint normalized pixel samples, not the PNG container. This detects
    /// equal captures despite palette, encoding or metadata differences; it is
    /// not a perceptual match, color-management or quality score.
    pub fn studio_capture_pixel_digest(bytes: &[u8], expected: (u32, u32)) -> Result<String> {
        Self::studio_pixel_digest_inner(bytes, expected, false)
    }
    /// Blinded stills have no known compositing backdrop. Reject any translucent
    /// normalized sample rather than interpreting it as an observable difference.
    pub fn studio_opaque_capture_pixel_digest(
        bytes: &[u8],
        expected: (u32, u32),
    ) -> Result<String> {
        Self::studio_pixel_digest_inner(bytes, expected, true)
    }
    fn studio_pixel_digest_inner(
        bytes: &[u8],
        expected: (u32, u32),
        opaque: bool,
    ) -> Result<String> {
        let invalid = Error::Guard("INVALID_STUDIO_PIXEL_CAPTURE");
        guard(bytes.len() <= 32 * 1024 * 1024, "VISUAL_TOO_LARGE")?;
        let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
        decoder.set_limits(png::Limits {
            bytes: 32 * 1024 * 1024,
        });
        decoder.set_transformations(png::Transformations::normalize_to_color8());
        decoder.set_ignore_text_chunk(true);
        decoder.set_ignore_iccp_chunk(true);
        let mut reader = decoder.read_info().map_err(|_| invalid)?;
        let info = reader.info();
        if opaque && info.bit_depth != png::BitDepth::Eight {
            return Err(Error::Guard("BLIND_CAPTURE_REQUIRES_ORIGINAL_EIGHT_BIT"));
        }
        let (width, height) = (info.width, info.height);
        guard(
            (width, height) == expected
                && width > 0
                && height > 0
                && width <= 8192
                && height <= 8192
                && width * height <= 16_000_000,
            "CONTINUITY_IMAGE_DIMENSIONS",
        )?;
        guard(info.animation_control.is_none(), "ANIMATED_CAPTURE")?;
        let size = reader.output_buffer_size();
        guard(size <= 4 * (width * height) as usize, "CAPTURE_SIZE_LIMIT")?;
        let mut pixels = vec![0; size];
        let frame = reader
            .next_frame(&mut pixels)
            .map_err(|_| Error::Guard("INVALID_STUDIO_PIXEL_CAPTURE"))?;
        reader
            .finish()
            .map_err(|_| Error::Guard("INVALID_STUDIO_PIXEL_CAPTURE"))?;
        guard(
            frame.bit_depth == png::BitDepth::Eight,
            "INVALID_STUDIO_PIXEL_CAPTURE",
        )?;
        let channels = match frame.color_type {
            png::ColorType::Grayscale => 1,
            png::ColorType::GrayscaleAlpha => 2,
            png::ColorType::Rgb => 3,
            png::ColorType::Rgba => 4,
            png::ColorType::Indexed => return Err(Error::Guard("INVALID_STUDIO_PIXEL_CAPTURE")),
        };
        let count = (width * height) as usize;
        guard(
            frame.buffer_size() == count * channels && frame.buffer_size() <= pixels.len(),
            "INVALID_STUDIO_PIXEL_CAPTURE",
        )?;
        let mut canonical = Vec::with_capacity(count * 4 + 8);
        canonical.extend_from_slice(&width.to_be_bytes());
        canonical.extend_from_slice(&height.to_be_bytes());
        for p in pixels[..frame.buffer_size()].chunks_exact(channels) {
            let rgba = match channels {
                1 => [p[0], p[0], p[0], 255],
                2 if p[1] == 0 => [0; 4],
                2 => [p[0], p[0], p[0], p[1]],
                3 => [p[0], p[1], p[2], 255],
                4 if p[3] == 0 => [0; 4],
                4 => [p[0], p[1], p[2], p[3]],
                _ => unreachable!("bounded by normalized color type"),
            };
            if opaque && rgba[3] != 255 {
                return Err(Error::Guard("TRANSLUCENT_BLIND_CAPTURE"));
            }
            canonical.extend_from_slice(&rgba);
        }
        Ok(core::digest(&canonical))
    }

    pub fn studio_png(&self, bytes: &[u8]) -> Result<Visual> {
        let (width, height) = Self::check_studio_png(bytes)?;
        let sha256 = self.write_blob(bytes)?;
        self.conn.execute("INSERT INTO studio_media(digest,width,height) VALUES (?1,?2,?3) ON CONFLICT DO NOTHING", params![sha256,width,height])?;
        Ok(Visual {
            sha256,
            width,
            height,
        })
    }

    pub fn add_visual_source(&mut self, source: &Value, bytes: &[u8]) -> Result<Visual> {
        self.add_visual_source_with_original(source, bytes, None)
    }

    pub fn add_visual_source_with_original(
        &mut self,
        source: &Value,
        bytes: &[u8],
        original: Option<&[u8]>,
    ) -> Result<Visual> {
        guard(
            match original {
                Some(data) => {
                    (1..=16 * 1024 * 1024).contains(&data.len())
                        && source["original"]["sha256"] == core::digest(data)
                        && match source["original"]["format"].as_str() {
                            Some("jpeg" | "webp") => true,
                            Some("png") => {
                                source["material"]["codex_vision"] == true
                                    && Self::check_studio_png(data).is_ok()
                            }
                            _ => false,
                        }
                }
                None => source.get("original").is_none(),
            },
            "SOURCE_CHANGED",
        )?;
        let id = source["id"]
            .as_str()
            .ok_or(Error::Guard("INVALID_SOURCE_ID"))?;
        guard(
            source["sha256"] == core::digest(bytes) && source["client"] == self.identity,
            "SOURCE_CHANGED",
        )?;
        let exists: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM visual_sources WHERE id=?1)",
            [id],
            |r| r.get(0),
        )?;
        guard(!exists, "DUPLICATE_SOURCE")?;
        let visual = self.studio_png(bytes)?;
        if let Some(data) = original {
            self.write_blob(data)?;
        }
        self.conn.execute(
            "INSERT INTO visual_sources(id,digest,record) VALUES (?1,?2,?3)",
            params![id, visual.sha256, source.to_string()],
        )?;
        Ok(visual)
    }

    /// Withdraw this channel only; existing content, provenance and local-use rights are unchanged.
    /// The caller must name the reviewed original and its working digest. A variant cannot revoke
    /// its parent by surprise. Variants are one level deep by design and share their parent's rights.
    pub fn revoke_web_vision(&mut self, id: &str, digest: &str) -> Result<usize> {
        checked_id(id)?;
        checked_hash(digest)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let raw: String = tx
            .query_row(
                "SELECT record FROM visual_sources WHERE id=?1 AND digest=?2",
                params![id, digest],
                |row| row.get(0),
            )
            .optional()?
            .ok_or(Error::Guard("MATERIAL_CHANGED"))?;
        let source: Value = serde_json::from_str(&raw)?;
        guard(
            source["client"] == self.identity && source["id"] == id && source["sha256"] == digest,
            "SOURCE_CORRUPT",
        )?;
        guard(
            source.get("derivation").is_none(),
            "SOURCE_ORIGINAL_REQUIRED",
        )?;
        guard(
            source["role"] == "asset" && source["material"]["report_sha256"].is_string(),
            "WEB_MATERIAL_REQUIRED",
        )?;
        // Never introduce an authorization. Removing the optional flag is its false representation.
        let changed = tx.execute(
            "UPDATE visual_sources SET record=json_remove(record,'$.material.codex_vision')
             WHERE json_extract(record,'$.client')=?1 AND json_extract(record,'$.material.codex_vision')=1
               AND ((id=?2 AND digest=?3) OR
                    (json_extract(record,'$.derivation.parent_id')=?2 AND
                     json_extract(record,'$.derivation.parent_sha256')=?3))",
            params![self.identity,id,digest],
        )?;
        tx.commit()?;
        Ok(changed)
    }

    pub fn visual_sources(&self) -> Result<Vec<Value>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id,digest,record FROM visual_sources ORDER BY id")?;
        let mut rows = stmt.query([])?;
        let mut result = Vec::new();
        while let Some(row) = rows.next()? {
            let item: Value = serde_json::from_str(&row.get::<_, String>(2)?)?;
            guard(
                item["id"] == row.get::<_, String>(0)?
                    && item["sha256"] == row.get::<_, String>(1)?
                    && item["client"] == self.identity,
                "SOURCE_CORRUPT",
            )?;
            result.push(item);
        }
        Ok(result)
    }
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct StudioCapture {
    pub sha256: String,
    pub route: String,
    pub state: String,
    pub viewport: String,
}

/// A fresh delegated promotion needs its full verification reserve at commit. A recheck
/// uses only the time left in the existing reservation; neither can extend it.
#[derive(Clone, Copy)]
pub struct StudioVerificationWindow {
    pub deadline: i64,
    pub minimum_remaining_seconds: u32,
}
impl StudioVerificationWindow {
    fn check_now(&self, effective_deadline: i64) -> Result<()> {
        let current = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| Error::Guard("INVALID_SYSTEM_CLOCK"))?;
        self.check(effective_deadline, current)
    }

    fn check(&self, effective_deadline: i64, current: std::time::Duration) -> Result<()> {
        // Deadlines are stored as an absolute second. Do not truncate the clock:
        // 119.999 seconds left is not a full 120-second reserve.
        let remaining = u64::try_from(effective_deadline)
            .ok()
            .map(std::time::Duration::from_secs)
            .and_then(|deadline| deadline.checked_sub(current));
        if self.minimum_remaining_seconds == 0 {
            guard(remaining.is_some_and(|time| !time.is_zero()), "TIME_LIMIT")
        } else {
            guard(
                remaining.is_some_and(|time| {
                    time >= std::time::Duration::from_secs(u64::from(
                        self.minimum_remaining_seconds,
                    ))
                }),
                "DELEGATION_FINAL_RESERVE_UNAVAILABLE",
            )
        }
    }
}

impl Store {
    /// Bind one immutable implementation, one verification and the new session version atomically.
    pub fn start_studio_verification(
        &mut self,
        session: &str,
        revision: u32,
        config: Value,
        files: &BTreeMap<String, Vec<u8>>,
        update: impl FnOnce(&str) -> Result<Value>,
    ) -> Result<String> {
        self.start_studio_verification_before(session, revision, config, files, None, update)
    }

    /// Advance into the already reserved deadline; never restart the budget
    /// when a delegated comparison hands off its selected private snapshot.
    pub fn start_studio_verification_before(
        &mut self,
        session: &str,
        revision: u32,
        mut config: Value,
        files: &BTreeMap<String, Vec<u8>>,
        window: Option<StudioVerificationWindow>,
        update: impl FnOnce(&str) -> Result<Value>,
    ) -> Result<String> {
        if let Some(w) = window {
            w.check_now(w.deadline)?;
        }
        guard(
            files.contains_key("index.html") && files.len() <= 128,
            "INVALID_STATIC_BUNDLE",
        )?;
        let mut snapshot = Snapshot {
            project_id: self.identity.clone(),
            files: BTreeMap::new(),
        };
        let mut size = 0;
        for (path, bytes) in files {
            changes::validate_path(path)?;
            size += bytes.len();
            guard(
                size <= 32 * 1024 * 1024 && bytes.len() <= 8 * 1024 * 1024,
                "SNAPSHOT_TOO_LARGE",
            )?;
            snapshot
                .files
                .insert(path.clone(), Some(self.write_blob(bytes)?));
        }
        let bytes = serde_json::to_vec(&snapshot)?;
        let sha = self.write_blob(&bytes)?;
        config["studio_snapshot"]["digest"] = json!(sha);
        let input_hash = core::digest(&serde_json::to_vec(&config)?);
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let run = Self::insert_run(
            &tx,
            session,
            Mode::Verify,
            Profile::Studio,
            &input_hash,
            &config,
        )?;
        let effective = if let Some(w) = window {
            Some(tx.query_row(
                "UPDATE runs SET deadline=MIN(deadline,?1) WHERE id=?2 RETURNING deadline",
                params![w.deadline, run],
                |r| r.get::<_, i64>(0),
            )?)
        } else {
            None
        };
        tx.execute("INSERT INTO artifacts(run_id,id,digest,media,bytes) VALUES(?1,'source',?2,'application/vnd.design-harness.snapshot+json',?3)",params![run,sha,bytes.len() as i64])?;
        Self::write_studio(&tx, session, revision, &update(&run)?)?;
        // After hashing/materializing and updating the tentative Studio row, gate the
        // actual effective (possibly shorter) run deadline. An error rolls back all rows.
        if let (Some(w), Some(effective)) = (window, effective) {
            w.check_now(effective)?;
        }
        tx.commit()?;
        Ok(run)
    }

    pub fn studio_captures(&self, run: &str) -> Result<Vec<StudioCapture>> {
        let mut stmt=self.conn.prepare("SELECT DISTINCT b.digest,b.route,b.state,b.viewport
            FROM bindings b JOIN artifacts a ON a.run_id=b.run_id AND a.digest=b.digest
            JOIN artifacts snap ON snap.run_id=b.run_id AND snap.id='source' AND snap.digest=b.snapshot
            JOIN evidence_owners o ON o.run_id=b.run_id AND o.artifact=a.id AND o.candidate=b.candidate AND o.snapshot=b.snapshot
            WHERE b.run_id=?1 AND a.media='image/png' AND a.id GLOB b.candidate || '-shot-*' ORDER BY b.viewport")?;
        Ok(stmt
            .query_map([run], |r| {
                Ok(StudioCapture {
                    sha256: r.get(0)?,
                    route: r.get(1)?,
                    state: r.get(2)?,
                    viewport: r.get(3)?,
                })
            })?
            .collect::<std::result::Result<_, _>>()?)
    }
}

const STUDIO_AUDIT_BYTES: u64 = 256 * 1024;
const STUDIO_AUDIT_RULES: usize = 32;

/// Only the locally saved, automatically detected finding; no page content or selector.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StudioAuditFinding {
    rule: String,
    impact: String,
    count: u64,
}

fn opening_subject<'a>(
    body: &'a Value,
    candidate: &str,
    capture: &StudioCapture,
) -> Option<(&'a str, &'a str)> {
    let subject = &body["subject"];
    let viewport = &subject["viewport"];
    let (width, height) = (viewport["width"].as_u64()?, viewport["height"].as_u64()?);
    let route = subject["finalRouteSha256"].as_str()?;
    let browser = subject["browser"].as_str()?.trim();
    if body["ready"] != true
        || subject["candidate"] != candidate
        || subject["route"] != capture.route
        || subject["state"] != capture.state
        || !(1..=8192).contains(&width)
        || !(1..=8192).contains(&height)
        || format!("{width}x{height}") != capture.viewport
        || viewport["dpr"].as_f64() != Some(1.0)
        || subject
            .get("reduced_motion")
            .is_some_and(|motion| motion.as_bool() != Some(false))
        || !core::valid_digest(route)
        || browser.is_empty()
        || browser.len() > 64
    {
        return None;
    }
    Some((route, browser))
}

fn opening_pair_matches(
    audit: &Value,
    render: &Value,
    candidate: &str,
    capture: &StudioCapture,
    shot_bytes: u64,
) -> bool {
    let Some(subject) = opening_subject(audit, candidate, capture) else {
        return false;
    };
    let viewport_png = format!("{}.png", capture.sha256);
    if opening_subject(render, candidate, capture) != Some(subject)
        || render["evidence"]["viewport"] != viewport_png
        || !render["flowPassed"].is_null()
        || render.get("audit").is_some()
    {
        return false;
    }
    let Some(artifacts) = render["artifacts"].as_array() else {
        return false;
    };
    let mut references = artifacts.iter().filter(|a| a["id"] == viewport_png);
    let Some(first) = references.next() else {
        return false;
    };
    first["sha256"] == capture.sha256
        && first["media"] == "image/png"
        && first["size"].as_u64() == Some(shot_bytes)
        // The worker can emit one identical file for the viewport and full page.
        && references.all(|other| other == first)
}

fn opening_findings(
    body: &Value,
    candidate: &str,
    capture: &StudioCapture,
) -> Option<Vec<StudioAuditFinding>> {
    opening_subject(body, candidate, capture)?;
    let stored = body["audit"]["violations"].as_array()?;
    if stored.len() > STUDIO_AUDIT_RULES {
        return None;
    }
    let mut findings = Vec::with_capacity(stored.len());
    let mut rules = BTreeSet::new();
    for row in stored {
        let finding: StudioAuditFinding = serde_json::from_value(row.clone()).ok()?;
        if finding.rule.is_empty()
            || finding.rule.len() > 64
            || !finding
                .rule
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            || !matches!(
                finding.impact.as_str(),
                "critical" | "serious" | "moderate" | "minor"
            )
            || !(1..=10000).contains(&finding.count)
            || !rules.insert(finding.rule.clone())
        {
            return None;
        }
        findings.push(finding);
    }
    Some(findings)
}

impl Store {
    /// Consult only the opening audit of one already scoped Studio version. The
    /// proof is optional: older, removed or ambiguous evidence cannot be inferred.
    pub fn studio_opening_audit(
        &self,
        run: &str,
        session: &str,
        board: &str,
        entry: &str,
        capture: &StudioCapture,
    ) -> Result<Option<Vec<StudioAuditFinding>>> {
        let r = self.run(run)?;
        let source = &r.config["studio_snapshot"];
        if r.session_id != session
            || r.state != RunState::Completed
            || r.verdict != Some(Verdict::Fail)
            || source["board_id"] != board
            || source["entry"] != entry
            || self.evidence_purge(run)?.is_some()
        {
            return Ok(None);
        }
        let Some(snapshot) = source["digest"].as_str() else {
            return Ok(None);
        };
        let mut stmt = self.conn.prepare(
            "WITH shot_owner AS (
                 SELECT b.candidate,b.snapshot,b.route,b.state,b.viewport,a.bytes AS shot_bytes
                 FROM bindings b
                 JOIN candidates c ON c.run_id=b.run_id AND c.id=b.candidate AND c.snapshot='source'
                 JOIN artifacts snap ON snap.run_id=c.run_id AND snap.id=c.snapshot AND snap.digest=b.snapshot
                 JOIN artifacts a ON a.run_id=b.run_id AND a.digest=b.digest
                 JOIN evidence_owners o ON o.run_id=b.run_id AND o.artifact=a.id
                        AND o.candidate=b.candidate AND o.snapshot=b.snapshot
                 WHERE b.run_id=?1 AND b.snapshot=?2 AND b.route=?3 AND b.state=?4 AND b.viewport=?5
                       AND b.digest=?6 AND a.media='image/png' AND a.id GLOB c.id || '-shot-*'
                 LIMIT 2
             )
             SELECT b.candidate,a.id GLOB b.candidate || '-render-*' AS is_render,b.digest,a.bytes,s.shot_bytes
             FROM shot_owner s JOIN bindings b ON b.run_id=?1 AND b.candidate=s.candidate
                  AND b.snapshot=s.snapshot AND b.route=s.route AND b.state=s.state AND b.viewport=s.viewport
             JOIN artifacts a ON a.run_id=b.run_id AND a.digest=b.digest
             JOIN evidence_owners o ON o.run_id=b.run_id AND o.artifact=a.id
                  AND o.candidate=b.candidate AND o.snapshot=b.snapshot
             WHERE (SELECT COUNT(*) FROM shot_owner)=1 AND a.media='application/json'
                   AND (a.id GLOB b.candidate || '-audit-*' OR a.id GLOB b.candidate || '-render-*')
             LIMIT 3",
        )?;
        let rows = stmt
            .query_map(
                params![
                    run,
                    snapshot,
                    capture.route,
                    capture.state,
                    capture.viewport,
                    capture.sha256
                ],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, bool>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, i64>(3)?,
                        r.get::<_, i64>(4)?,
                    ))
                },
            )?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let [first, second] = rows.as_slice() else {
            return Ok(None);
        };
        if first.1 == second.1 || first.0 != second.0 || first.4 != second.4 {
            return Ok(None);
        }
        let (render, audit) = if first.1 {
            (first, second)
        } else {
            (second, first)
        };
        let size = |n: i64| u64::try_from(n).map_err(|_| Error::Guard("STUDIO_AUDIT_SIZE"));
        let read = |hash: &str, bytes: i64| -> Result<Value> {
            let bytes = size(bytes)?;
            guard(
                (1..=STUDIO_AUDIT_BYTES).contains(&bytes),
                "STUDIO_AUDIT_SIZE",
            )?;
            let raw = self.read_blob_limited(hash, STUDIO_AUDIT_BYTES)?;
            guard(
                u64::try_from(raw.len()).ok() == Some(bytes),
                "STUDIO_AUDIT_SIZE",
            )?;
            Ok(serde_json::from_slice(&raw)?)
        };
        let rendered = read(&render.2, render.3)?;
        let audited = read(&audit.2, audit.3)?;
        if !opening_pair_matches(&audited, &rendered, &audit.0, capture, size(audit.4)?) {
            return Ok(None);
        }
        Ok(opening_findings(&audited, &audit.0, capture))
    }
}

#[cfg(test)]
mod opening_audit_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_ready_exact_opening_yields_bounded_rule_metadata() {
        let shot = StudioCapture {
            sha256: "0".repeat(64),
            route: "/".into(),
            state: "ready".into(),
            viewport: "390x844".into(),
        };
        let report = json!({
            "ready":true, "subject":{"candidate":"v-a","route":"/","state":"ready","browser":"159.0.1","finalRouteSha256":core::digest(b"/"),
                "viewport":{"width":390,"height":844,"dpr":1.0}, "reduced_motion":false},
            "audit":{"violations":[{"rule":"label-content-name-mismatch","impact":"serious","count":3}]},
            "checks":[{"unrelated":"private"}]
        });
        let result = opening_findings(&report, "v-a", &shot).unwrap();
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            report["audit"]["violations"]
        );
        assert!(opening_findings(&report, "v-b", &shot).is_none());
        for (changes, value) in [
            ("/subject/route", json!("/elsewhere")),
            ("/subject/state", json!("after_action")),
            ("/subject/reduced_motion", json!(true)),
            ("/subject/viewport/width", json!(320)),
            ("/subject/viewport/dpr", json!(2)),
            ("/ready", json!(false)),
            ("/audit/violations/0/rule", json!("<script>")),
            ("/audit/violations/0/count", json!(0)),
            ("/audit/violations/0/count", json!(10001)),
            ("/audit/violations/0/impact", json!("undefined")),
            ("/audit/violations", json!([])),
        ] {
            let mut other = report.clone();
            *other.pointer_mut(changes).unwrap() = value;
            if changes == "/audit/violations" {
                assert!(opening_findings(&other, "v-a", &shot).unwrap().is_empty());
            } else {
                assert!(
                    opening_findings(&other, "v-a", &shot).is_none(),
                    "{changes}"
                );
            }
        }
        let mut other = report.clone();
        let same = other["audit"]["violations"][0].clone();
        other["audit"]["violations"]
            .as_array_mut()
            .unwrap()
            .push(same);
        assert!(opening_findings(&other, "v-a", &shot).is_none());
        other["audit"]["violations"][0]["selector"] = json!("#private");
        let _ = other["audit"]["violations"].as_array_mut().unwrap().pop();
        assert!(opening_findings(&other, "v-a", &shot).is_none());
    }
    fn opening_subject_fixture(candidate: &str, final_route: &str) -> Value {
        json!({"candidate":candidate,"route":"/","state":"ready","browser":"159.0.1",
            "finalRouteSha256":final_route,"viewport":{"width":390,"height":844,"dpr":1.0}})
    }

    #[test]
    fn exact_shot_owner_and_final_route_are_required_even_at_the_same_viewport() -> Result<()> {
        let root = tempfile::tempdir()?;
        let project = root.path().join("project");
        std::fs::create_dir(&project)?;
        let mut s = Store::open(&root.path().join("vaults"), &project)?;
        let sid = s.add_session("synthetic binding proof")?;
        s.save_studio(
            &sid,
            0,
            &json!({"revision":1,"brief":"Synthetic binding proof"}),
        )?;
        let html = b"<p>Synthetic evidence, not a browser run.</p>";
        let entry = core::digest(html);
        let run = s.start_studio_verification(
            &sid,
            1,
            json!({"studio_snapshot":{"board_id":"board","entry":entry}}),
            &BTreeMap::from([("index.html".into(), html.to_vec())]),
            |_| Ok(json!({"revision":2})),
        )?;
        s.conn.execute(
            "UPDATE runs SET state='completed',verdict='FAIL' WHERE id=?1",
            [&run],
        )?;
        s.candidate(&run, "a", None, "source", None)?;
        s.candidate(&run, "b", None, "source", None)?;
        let mut put = |owner: &str, id: &str, media: &str, bytes: &[u8]| -> Result<String> {
            let hash = s.put_artifact(&run, id, media, bytes)?;
            s.bind_evidence(&run, owner, id, "/", "ready", "390x844")?;
            Ok(hash)
        };
        // Byte tokens for the stored PNG role. This is a scope test, not decoding or UI.
        let token = b"fixture-a";
        let a = put("a", "a-shot-1", "image/png", token)?;
        let shot = StudioCapture {
            sha256: a.clone(),
            route: "/".into(),
            state: "ready".into(),
            viewport: "390x844".into(),
        };
        let final_route = core::digest(b"/landed");
        let audit = |owner: &str, route: &str| {
            json!({"ready":true,"subject":opening_subject_fixture(owner,route),
            "audit":{"violations":[{"rule":"link-name","impact":"serious","count":1}]}})
        };
        let filename = format!("{a}.png");
        let item = json!({"id":filename,"sha256":a,"media":"image/png","size":token.len()});
        let render = json!({"ready":true,"subject":opening_subject_fixture("a",&final_route),
            "evidence":{"viewport":filename,"full":filename},"artifacts":[item,item]});
        put(
            "a",
            "a-render-1",
            "application/json",
            &serde_json::to_vec(&render)?,
        )?;
        put(
            "b",
            "b-audit-1",
            "application/json",
            &serde_json::to_vec(&audit("b", &final_route))?,
        )?;
        let read = |s: &Store, shot: &StudioCapture| {
            s.studio_opening_audit(&run, &sid, "board", &entry, shot)
        };
        assert!(
            read(&s, &shot)?.is_none(),
            "must not borrow the singleton audit from B"
        );
        let mut wrong_shot = shot.clone();
        wrong_shot.sha256 = core::digest(b"not the displayed PNG");
        assert!(read(&s, &wrong_shot)?.is_none());
        let mut wrong_png = render.clone();
        wrong_png["evidence"]["viewport"] = json!(format!("{}.png", wrong_shot.sha256));
        assert!(!opening_pair_matches(
            &audit("a", &final_route),
            &wrong_png,
            "a",
            &shot,
            token.len() as u64
        ));

        let other_route = core::digest(b"/another");
        let wrong_audit = audit("a", &other_route);
        assert!(!opening_pair_matches(
            &wrong_audit,
            &render,
            "a",
            &shot,
            token.len() as u64
        ));
        let own = serde_json::to_vec(&audit("a", &final_route))?;
        s.put_artifact(&run, "a-audit-1", "application/json", &own)?;
        s.bind_evidence(&run, "a", "a-audit-1", "/", "ready", "390x844")?;
        assert_eq!(read(&s, &shot)?.unwrap()[0].rule, "link-name");
        s.put_artifact(&run, "b-shot-1", "image/png", token)?;
        s.bind_evidence(&run, "b", "b-shot-1", "/", "ready", "390x844")?;
        assert!(
            read(&s, &shot)?.is_none(),
            "exact PNG with two legitimate owners is ambiguous"
        );
        Ok(())
    }
}

#[cfg(test)]
mod pixel_tests {
    use super::*;

    #[test]
    fn continuity_pixel_digest_ignores_png_metadata_and_sample_encoding() {
        fn picture(kind: png::ColorType, bytes: &[u8], note: &str) -> Vec<u8> {
            let mut out = Vec::new();
            let mut encoder = png::Encoder::new(&mut out, 1, 1);
            encoder.set_color(kind);
            encoder
                .add_text_chunk("Comment".into(), note.into())
                .unwrap();
            let mut writer = encoder.write_header().unwrap();
            writer.write_image_data(bytes).unwrap();
            writer.finish().unwrap();
            out
        }
        let a = picture(png::ColorType::Rgb, &[7, 42, 212], "note-a");
        let b = picture(png::ColorType::Rgba, &[7, 42, 212, 255], "note-b");
        let c = picture(png::ColorType::Rgb, &[7, 42, 211], "note-c");
        let visual = |png: &[u8]| Store::studio_capture_pixel_digest(png, (1, 1)).unwrap();
        assert_ne!(a, b);
        assert_eq!(visual(&a), visual(&b));
        assert_ne!(visual(&a), visual(&c));
        assert!(Store::studio_capture_pixel_digest(&a, (2, 1)).is_err());
    }
}

#[cfg(test)]
mod delegation_window_tests {
    use super::*;

    #[test]
    fn exact_reserve_boundary_and_recheck_cannot_use_an_expired_deadline() {
        let w = StudioVerificationWindow {
            deadline: 1000,
            minimum_remaining_seconds: 120,
        };
        let seconds = std::time::Duration::from_secs;
        let nano = std::time::Duration::from_nanos(1);
        assert!(w.check(w.deadline, seconds(880)).is_ok());
        assert!(matches!(
            w.check(w.deadline, seconds(880) + nano),
            Err(Error::Guard("DELEGATION_FINAL_RESERVE_UNAVAILABLE"))
        ));
        let recheck = StudioVerificationWindow {
            minimum_remaining_seconds: 0,
            ..w
        };
        assert!(recheck.check(w.deadline, seconds(1000) - nano).is_ok());
        for current in [1000, 1001, u64::MAX] {
            assert!(matches!(
                recheck.check(w.deadline, seconds(current)),
                Err(Error::Guard("TIME_LIMIT"))
            ));
        }
    }

    #[test]
    fn shorter_run_cap_rolls_back_tentative_promotion_and_keeps_original_deadline() -> Result<()> {
        let root = tempfile::tempdir()?;
        let project = root.path().join("project");
        std::fs::create_dir(&project)?;
        let vault = root.path().join("vaults");
        let mut s = Store::open(&vault, &project)?;
        let sid = s.add_session("synthetic")?;
        let original = json!({"revision":1,"brief":"Synthetic","chosen":null});
        s.save_studio(&sid, 0, &original)?;
        let files = BTreeMap::from([("index.html".into(), b"<p>synthetic</p>".to_vec())]);
        let w = StudioVerificationWindow {
            deadline: now() + 240,
            minimum_remaining_seconds: 120,
        };
        let reached = std::cell::Cell::new(false);
        let short = s.start_studio_verification_before(
            &sid,
            1,
            json!({"limits":{"minutes":1}}),
            &files,
            Some(w),
            |id| {
                reached.set(true);
                Ok(json!({"revision":2,"chosen":"synthetic","run":id}))
            },
        );
        assert!(
            reached.get(),
            "the transaction must reach the tentative update"
        );
        assert!(matches!(
            short,
            Err(Error::Guard("DELEGATION_FINAL_RESERVE_UNAVAILABLE"))
        ));
        drop(s);
        let mut s = Store::open(&vault, &project)?;
        assert_eq!(s.studio(&sid)?, Some(original));
        assert!(s.runs(&sid)?.is_empty());
        for query in [
            "SELECT count(*) FROM artifacts",
            "SELECT count(*) FROM events",
        ] {
            assert_eq!(s.conn.query_row(query, [], |r| r.get::<_, i64>(0))?, 0);
        }
        let run =
            s.start_studio_verification_before(&sid, 1, json!({}), &files, Some(w), |run| {
                Ok(json!({"revision":2,"chosen":"synthetic","run":run}))
            })?;
        let recheck = StudioVerificationWindow {
            minimum_remaining_seconds: 0,
            ..w
        };
        let second =
            s.start_studio_verification_before(&sid, 2, json!({}), &files, Some(recheck), |run| {
                Ok(json!({"revision":3,"chosen":"synthetic","run":run}))
            })?;
        for id in [&run, &second] {
            assert_eq!(
                s.conn
                    .query_row("SELECT deadline FROM runs WHERE id=?1", [id], |r| r
                        .get::<_, i64>(0))?,
                w.deadline
            );
        }
        assert_eq!(s.studio(&sid)?.unwrap()["run"], second);
        assert_eq!(s.runs(&sid)?.len(), 2);
        Ok(())
    }
}

#[cfg(test)]
mod whole_page_tests {
    use super::*;

    #[test]
    fn a_whole_page_fits_and_an_unreasonable_one_does_not() {
        let png = |width: u32, height: u32| {
            let mut out = vec![];
            let mut encoder = png::Encoder::new(&mut out, width, height);
            encoder.set_color(png::ColorType::Grayscale);
            encoder.set_depth(png::BitDepth::One);
            let mut writer = encoder.write_header().unwrap();
            let row = width.div_ceil(8) as usize;
            writer
                .write_image_data(&vec![0; row * height as usize])
                .unwrap();
            writer.finish().unwrap();
            out
        };
        for (width, height) in [(1440, 16_000), (390, 10_173)] {
            let read = Store::check_studio_png(&png(width, height)).unwrap();
            assert_eq!(read, (width, height));
        }
        for (width, height) in [(390, 16_385), (8193, 10), (2000, 16_000)] {
            assert!(Store::check_studio_png(&png(width, height)).is_err());
        }
    }
}
