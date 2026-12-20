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
        let (width, height) = changes::validated_png(bytes, 64 * 1024 * 1024)?;
        guard(
            width <= 8192 && height <= 8192 && width * height <= 16_000_000,
            "VISUAL_SIZE_LIMIT",
        )?;
        Ok((width, height))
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

impl Store {
    /// Bind one immutable implementation, one verification and the new session version atomically.
    pub fn start_studio_verification(
        &mut self,
        session: &str,
        revision: u32,
        mut config: Value,
        files: &BTreeMap<String, Vec<u8>>,
        update: impl FnOnce(&str) -> Result<Value>,
    ) -> Result<String> {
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
        tx.execute("INSERT INTO artifacts(run_id,id,digest,media,bytes) VALUES(?1,'source',?2,'application/vnd.design-harness.snapshot+json',?3)",params![run,sha,bytes.len() as i64])?;
        Self::write_studio(&tx, session, revision, &update(&run)?)?;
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
