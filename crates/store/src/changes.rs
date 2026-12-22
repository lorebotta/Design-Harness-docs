use super::*;
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {
    pub project_id: String,
    pub files: BTreeMap<String, Option<String>>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangeResult {
    pub journal: String,
    pub changed: Vec<String>,
}
/// Durable SQLite state, not a guarantee about current source files.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JournalState {
    Prepared,
    Applied,
    Conflict,
    Reverted,
}
impl JournalState {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Prepared => "prepared",
            Self::Applied => "applied",
            Self::Conflict => "conflict",
            Self::Reverted => "reverted",
        }
    }
    fn parse(s: &str) -> Result<Self> {
        match s {
            "prepared" => Ok(Self::Prepared),
            "applied" => Ok(Self::Applied),
            "conflict" => Ok(Self::Conflict),
            "reverted" => Ok(Self::Reverted),
            _ => Err(Error::Guard("CORRUPT_JOURNAL_STATE")),
        }
    }
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JournalKind {
    Apply,
    Restore,
    #[default]
    Legacy,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalStatus {
    pub id: String,
    pub state: JournalState,
    pub kind: JournalKind,
    pub source_journal: Option<String>,
    /// A retry will still check the actual project and may give a conflict.
    pub can_resume: bool,
    /// Capability hint; conflict checks are mandatory at the time of an undo.
    pub can_undo: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Change {
    path: String,
    before: Option<String>,
    after: Option<String>,
    slot: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Journal {
    project: String,
    changes: Vec<Change>,
    #[serde(default)]
    kind: JournalKind,
    #[serde(default)]
    source_journal: Option<String>,
    #[serde(default)]
    reverts_source: bool,
}
pub(super) fn validated_png(bytes: &[u8], max_bytes: usize) -> Result<(u32, u32)> {
    // Limit both decoder internals and its output to avoid accidental oversized captures.
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_limits(png::Limits {
        bytes: 32 * 1024 * 1024,
    });
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    let mut reader = decoder
        .read_info()
        .map_err(|_| Error::Guard("INVALID_VISUAL_CAPTURE"))?;
    let info = reader.info();
    guard(
        (1..=16_384).contains(&info.width)
            && (1..=16_384).contains(&info.height)
            && reader.output_buffer_size() <= max_bytes,
        "CAPTURE_SIZE_LIMIT",
    )?;
    guard(info.animation_control.is_none(), "ANIMATED_CAPTURE")?;
    let dimensions = (info.width, info.height);
    let mut out = vec![0; reader.output_buffer_size()];
    reader
        .next_frame(&mut out)
        .map_err(|_| Error::Guard("INVALID_VISUAL_CAPTURE"))?;
    reader
        .finish()
        .map_err(|_| Error::Guard("INVALID_VISUAL_CAPTURE"))?;
    Ok(dimensions)
}
pub(super) fn validate_path(path: &str) -> Result<()> {
    guard(
        !path.is_empty()
            && path.len() < 2048
            && !path.contains(['\\', ':', '\0'])
            && !path.chars().any(|c| c.is_control()),
        "UNSAFE_PATH",
    )?;
    for part in path.split('/') {
        let k = part.to_lowercase();
        guard(
            !part.is_empty()
                && !part.starts_with('.')
                && !part.ends_with(['.', ' '])
                && !matches!(
                    k.as_str(),
                    "node_modules"
                        | "target"
                        | "credentials"
                        | "id_rsa"
                        | "id_ed25519"
                        | "ntuser.dat"
                )
                && !k.ends_with(".pem")
                && !k.ends_with(".key")
                && !k.ends_with(".p12"),
            "PROTECTED_PATH",
        )?;
    }
    Ok(())
}
// Pin directories by descriptor on Linux. No-follow plus NOREPLACE prevents an intervening
// path swap, and stage the old inode before proving its digest. Never overwrite conflicts.
#[cfg(target_os = "linux")]
mod secure {
    use super::*;
    use rustix::fd::OwnedFd;
    use rustix::fs::{Mode, OFlags, RenameFlags, mkdirat, open, openat, renameat_with};
    fn err(e: rustix::io::Errno) -> Error {
        std::io::Error::from_raw_os_error(e.raw_os_error()).into()
    }
    fn parent(root: &Path, path: &str, create: bool) -> Result<Option<(OwnedFd, String)>> {
        validate_path(path)?;
        let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::DIRECTORY | OFlags::CLOEXEC;
        let mut fd = open(root, flags, Mode::empty()).map_err(err)?;
        let mut pieces = path.split('/').peekable();
        while let Some(p) = pieces.next() {
            if pieces.peek().is_none() {
                return Ok(Some((fd, p.to_owned())));
            }
            fd = match openat(&fd, p, flags, Mode::empty()) {
                Ok(f) => f,
                Err(rustix::io::Errno::NOENT) if create => {
                    match mkdirat(&fd, p, Mode::from_bits_truncate(0o755)) {
                        Ok(()) | Err(rustix::io::Errno::EXIST) => {}
                        Err(e) => return Err(err(e)),
                    };
                    openat(&fd, p, flags, Mode::empty()).map_err(err)?
                }
                Err(rustix::io::Errno::NOENT) => return Ok(None),
                Err(e) => return Err(err(e)),
            };
            match rustix::fs::statat(&fd, ".git", rustix::fs::AtFlags::SYMLINK_NOFOLLOW) {
                Ok(_) => return Err(Error::Guard("NESTED_REPOSITORY")),
                Err(rustix::io::Errno::NOENT) => {}
                Err(e) => return Err(err(e)),
            }
        }
        Err(Error::Guard("UNSAFE_PATH"))
    }
    fn read_at(fd: &OwnedFd, name: &str) -> Result<Option<Vec<u8>>> {
        let d = match openat(
            fd,
            name,
            OFlags::RDONLY | OFlags::NONBLOCK | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        ) {
            Ok(d) => d,
            Err(rustix::io::Errno::NOENT) => return Ok(None),
            Err(e) => return Err(err(e)),
        };
        let file = File::from(d);
        let m = file.metadata()?;
        guard(
            m.is_file() && m.len() <= 32 * 1024 * 1024,
            "UNSUPPORTED_TARGET",
        )?;
        let mut bytes = Vec::new();
        file.take(32 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
        guard(bytes.len() <= 32 * 1024 * 1024, "TARGET_TOO_LARGE")?;
        Ok(Some(bytes))
    }
    pub(super) fn read(root: &Path, path: &str) -> Result<Option<Vec<u8>>> {
        match parent(root, path, false)? {
            Some((fd, n)) => read_at(&fd, &n),
            None => Ok(None),
        }
    }
    fn rename(fd: &OwnedFd, a: &str, b: &str) -> Result<()> {
        renameat_with(fd, a, fd, b, RenameFlags::NOREPLACE).map_err(err)
    }
    pub(super) fn apply(
        root: &Path,
        backup_root: &Path,
        c: &Change,
        desired: Option<&[u8]>,
    ) -> Result<()> {
        checked_id(&c.slot)?;
        let before = c.before.as_deref();
        let after = c.after.as_deref();
        let pair = parent(root, &c.path, after.is_some())?;
        let Some((fd, name)) = pair else {
            return guard(before.is_none() && after.is_none(), "TARGET_CONFLICT");
        };
        let current = read_at(&fd, &name)?.map(|b| core::digest(&b));
        let stage = format!(".design-harness-{}-before", c.slot);
        let prepared = format!(".design-harness-{}-new", c.slot);
        let backup = open(
            backup_root,
            OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::DIRECTORY | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(err)?;
        guard(
            before.is_none()
                || rustix::fs::fstat(&fd).map_err(err)?.st_dev
                    == rustix::fs::fstat(&backup).map_err(err)?.st_dev,
            "CROSS_DEVICE_APPLY_UNSUPPORTED",
        )?;
        let saved = read_at(&backup, &stage)?.map(|b| core::digest(&b));
        // Idempotent continuation on replay; do not overwrite a third-party file in either slot.
        if current.as_deref() == after {
            return Ok(());
        }
        if current.as_deref() != before {
            guard(
                current.is_none() && saved.as_deref() == before && saved.is_some(),
                "TARGET_CONFLICT",
            )?
        }
        if let Some(d) = desired {
            guard(
                Some(core::digest(d)).as_deref() == after,
                "CORRUPT_PROPOSAL",
            )?;
            match read_at(&fd, &prepared)? {
                Some(old) => guard(old == d, "TEMP_CONFLICT")?,
                None => {
                    let mut f = File::from(
                        openat(
                            &fd,
                            prepared.as_str(),
                            OFlags::WRONLY
                                | OFlags::CREATE
                                | OFlags::EXCL
                                | OFlags::NOFOLLOW
                                | OFlags::CLOEXEC,
                            Mode::from_bits_truncate(0o600),
                        )
                        .map_err(err)?,
                    );
                    if current.is_some() {
                        use std::os::unix::fs::PermissionsExt;
                        let m = rustix::fs::statat(
                            &fd,
                            name.as_str(),
                            rustix::fs::AtFlags::SYMLINK_NOFOLLOW,
                        )
                        .map_err(err)?;
                        f.set_permissions(std::fs::Permissions::from_mode(m.st_mode & 0o777))?;
                    }
                    f.write_all(d)?;
                    f.sync_all()?
                }
            }
        }
        if before.is_some() && current.is_some() {
            guard(saved.is_none(), "BACKUP_CONFLICT")?;
            renameat_with(
                &fd,
                name.as_str(),
                &backup,
                stage.as_str(),
                RenameFlags::NOREPLACE,
            )
            .map_err(err)?;
            rustix::fs::fsync(&backup).map_err(err)?;
            rustix::fs::fsync(&fd).map_err(err)?;
            if read_at(&backup, &stage)?
                .as_deref()
                .map(core::digest)
                .as_deref()
                != before
            {
                let _ = renameat_with(
                    &backup,
                    stage.as_str(),
                    &fd,
                    name.as_str(),
                    RenameFlags::NOREPLACE,
                );
                return Err(Error::Guard("EXTERNAL_EDIT_PRESERVED"));
            }
        }
        if after.is_some() {
            rename(&fd, &prepared, &name)?
        }
        rustix::fs::fsync(&fd).map_err(err)?;
        guard(
            read_at(&fd, &name)?.as_deref().map(core::digest).as_deref() == after,
            "POSTCONDITION_FAILED",
        )
    }
}
#[cfg(not(target_os = "linux"))]
mod secure {
    use super::*;
    pub(super) fn read(root: &Path, path: &str) -> Result<Option<Vec<u8>>> {
        validate_path(path)?;
        let mut p = root.to_owned();
        for part in path.split('/') {
            p.push(part);
            match std::fs::symlink_metadata(&p) {
                Ok(m) => guard(!m.is_symlink(), "UNSAFE_PATH")?,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                Err(e) => return Err(e.into()),
            }
        }
        guard(
            p.canonicalize()?.starts_with(root)
                && p.is_file()
                && p.metadata()?.len() <= 32 * 1024 * 1024,
            "UNSUPPORTED_TARGET",
        )?;
        Ok(Some(std::fs::read(p)?))
    }
    pub(super) fn apply(_: &Path, _: &Path, _: &Change, _: Option<&[u8]>) -> Result<()> {
        Err(Error::Guard("NATIVE_APPLY_UNVERIFIED"))
    }
}
impl Store {
    /// Bounded no-follow read for the application’s explicitly scoped static asset resolver.
    pub fn read_source_file(&self, relative: &str) -> Result<Option<Vec<u8>>> {
        validate_path(relative)?;
        secure::read(&self.project, relative)
    }
    /// Reuse verified, immutable blob identities in this project; never write into project_root.
    pub fn copy_snapshot(
        &mut self,
        old_run: &str,
        old_id: &str,
        new_run: &str,
        new_id: &str,
    ) -> Result<Snapshot> {
        self.guard_unpurged(new_run)?;
        self.guard_unpurged(old_run)?;
        let s = self.snapshot(old_run, old_id)?;
        self.store_snapshot(new_run, new_id, s.files)
    }
    pub fn replace_entry(
        &mut self,
        run: &str,
        baseline_id: &str,
        new_id: &str,
        bytes: &[u8],
    ) -> Result<Snapshot> {
        self.guard_unpurged(run)?;
        let mut s = self.snapshot(run, baseline_id)?;
        guard(
            s.files.contains_key("index.html") && bytes.len() <= 8 * 1024 * 1024,
            "INVALID_STATIC_ENTRY",
        )?;
        s.files
            .insert("index.html".into(), Some(self.write_blob(bytes)?));
        self.store_snapshot(run, new_id, s.files)
    }
    /// A small allowlisted, byte-preserving snapshot of user files (including absent paths).
    pub fn save_snapshot(&mut self, run: &str, id: &str, paths: &[String]) -> Result<Snapshot> {
        self.guard_unpurged(run)?;
        guard(
            !paths.is_empty() && paths.len() <= 256,
            "BAD_SNAPSHOT_SCOPE",
        )?;
        let mut files = BTreeMap::new();
        let mut size = 0usize;
        for p in paths {
            validate_path(p)?;
            guard(!files.contains_key(p), "DUPLICATE_PATH")?;
            let h = if let Some(b) = secure::read(&self.project, p)? {
                size += b.len();
                guard(size <= 128 * 1024 * 1024, "SNAPSHOT_TOO_LARGE")?;
                Some(self.write_blob(&b)?)
            } else {
                None
            };
            files.insert(p.clone(), h);
        }
        self.store_snapshot(run, id, files)
    }
    pub fn proposed_snapshot(
        &mut self,
        run: &str,
        id: &str,
        files: &BTreeMap<String, Option<Vec<u8>>>,
    ) -> Result<Snapshot> {
        self.guard_unpurged(run)?;
        guard(
            !files.is_empty() && files.len() <= 256,
            "BAD_SNAPSHOT_SCOPE",
        )?;
        let mut result = BTreeMap::new();
        let mut size = 0;
        for (p, v) in files {
            validate_path(p)?;
            let h = if let Some(bytes) = v {
                size += bytes.len();
                guard(
                    bytes.len() <= 32 * 1024 * 1024 && size <= 128 * 1024 * 1024,
                    "SNAPSHOT_TOO_LARGE",
                )?;
                Some(self.write_blob(bytes)?)
            } else {
                None
            };
            result.insert(p.clone(), h);
        }
        self.store_snapshot(run, id, result)
    }
    fn store_snapshot(
        &mut self,
        run: &str,
        id: &str,
        files: BTreeMap<String, Option<String>>,
    ) -> Result<Snapshot> {
        let s = Snapshot {
            project_id: self.identity.clone(),
            files,
        };
        self.put_artifact(
            run,
            id,
            "application/vnd.design-harness.snapshot+json",
            &serde_json::to_vec(&s)?,
        )?;
        Ok(s)
    }
    pub fn snapshot(&self, run: &str, id: &str) -> Result<Snapshot> {
        let s: Snapshot = serde_json::from_slice(&self.artifact(run, id)?)?;
        guard(s.project_id == self.identity, "FOREIGN_SNAPSHOT")?;
        for (p, v) in &s.files {
            validate_path(p)?;
            if let Some(h) = v {
                self.read_blob(h)?;
            }
        }
        Ok(s)
    }
    pub fn candidate(
        &mut self,
        run: &str,
        id: &str,
        parent: Option<&str>,
        snapshot: &str,
        graph: Option<&str>,
    ) -> Result<()> {
        self.guard_unpurged(run)?;
        checked_id(id)?;
        self.snapshot(run, snapshot)?;
        if let Some(g) = graph {
            self.artifact(run, g)?;
        }
        self.conn.execute(
            "INSERT INTO candidates(run_id,id,parent,snapshot,graph) VALUES(?1,?2,?3,?4,?5)",
            params![run, id, parent, snapshot, graph],
        )?;
        Ok(())
    }
    pub fn best(&self, run: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT id FROM candidates WHERE run_id=?1 AND is_best=1",
                [run],
                |r| r.get(0),
            )
            .optional()?)
    }
    /// Under this existing Store's guard, does exactly one chosen assessment
    /// candidate reference the full requested snapshot? Does not issue a PASS
    /// or read a path; callers still verify state, bytes and scope separately.
    pub fn best_snapshot_is(&self, run: &str, digest: &str) -> Result<bool> {
        checked_id(run)?;
        checked_hash(digest)?;
        let (chosen, matches): (i64, i64) = self.conn.query_row(
            concat!(
                "SELECT COUNT(*),COUNT(CASE WHEN a.digest=?2 AND a.media=?3 THEN 1 END) ",
                "FROM candidates c LEFT JOIN artifacts a ON a.run_id=c.run_id AND a.id=c.snapshot ",
                "WHERE c.run_id=?1 AND c.is_best=1"
            ),
            params![run, digest, "application/vnd.design-harness.snapshot+json"],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok(chosen == 1 && matches == 1)
    }

    /// Only a deterministic, final, proved assessment may mark the release candidate PASS.
    pub fn finalize_assessment(&mut self, assessment: &core::Assessment) -> Result<core::Decision> {
        let a = assessment;
        let run = &a.candidate.run_id;
        let r = self.run(run)?;
        guard(
            r.state == RunState::Running && r.phase == core::Phase::Report,
            "NOT_REPORT_PHASE",
        )?;
        let (sid,sd):(String,String)=self.conn.query_row("SELECT c.snapshot,a.digest FROM candidates c JOIN artifacts a ON c.run_id=a.run_id AND c.snapshot=a.id WHERE c.run_id=?1 AND c.id=?2",params![run,a.candidate.candidate_id],|r|Ok((r.get(0)?,r.get(1)?)))?;
        self.snapshot(run, &sid)?;
        guard(sd == a.candidate.snapshot, "WRONG_SNAPSHOT")?;
        for e in a
            .checks
            .iter()
            .chain(&a.regressions)
            .filter_map(|c| c.proof.as_ref())
            .chain(
                [
                    &a.gates.reviewed_sources,
                    &a.gates.independent_review,
                    &a.gates.decisive_comparison,
                    &a.gates.technical_verification,
                    &a.gates.compared_reference,
                ]
                .into_iter()
                .flatten(),
            )
        {
            guard(e.binds(&a.candidate), "FOREIGN_EVIDENCE")?;
            for h in &e.artifacts {
                let bound:bool=self.conn.query_row("SELECT EXISTS(SELECT 1 FROM bindings WHERE run_id=?1 AND candidate=?2 AND snapshot=?3 AND digest=?4)",params![run,e.candidate_id,e.snapshot,h],|r|r.get(0))?;
                guard(bound, "UNBOUND_EVIDENCE")?;
                self.read_blob(h)?;
            }
        }
        if let Some(pair) = &a.gates.compared_reference {
            self.check_comparison_images(run, &a.candidate, pair)?;
        }
        let d = core::assess(r.mode, RunState::Completed, a);
        guard(d.verdict != Verdict::Error, "BAD_ASSESSMENT")?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if d.verdict == Verdict::Pass {
            tx.execute("UPDATE candidates SET is_best=0 WHERE run_id=?1", [run])?;
            tx.execute(
                "UPDATE candidates SET is_best=1 WHERE run_id=?1 AND id=?2",
                params![run, a.candidate.candidate_id],
            )?;
        }
        tx.execute(
            "UPDATE runs SET state='completed',verdict=?1 WHERE id=?2",
            params![d.verdict.as_str(), run],
        )?;
        add_event(&tx, run, "terminal", "assessed", &serde_json::to_value(&d)?)?;
        tx.commit()?;
        Ok(d)
    }
    /// The authorized browser worker produces PNG images. Text, URLs, source cards, identical
    /// images or artifacts captured in different states/viewports cannot stand in for a pair.
    /// Reference rights, task relevance and the critique itself are checked by the controller.
    fn check_comparison_images(
        &self,
        run: &str,
        candidate: &core::CandidateIdentity,
        pair: &core::Evidence,
    ) -> Result<()> {
        guard(
            pair.artifacts.len() == 2 && pair.artifacts[0] != pair.artifacts[1],
            "VISUAL_PAIR_REQUIRED",
        )?;
        let mut contexts: Option<BTreeSet<(String, String)>> = None;
        for h in &pair.artifacts {
            let registered:bool=self.conn.query_row("SELECT EXISTS(SELECT 1 FROM artifacts a JOIN evidence_owners o ON o.run_id=a.run_id AND o.artifact=a.id WHERE a.run_id=?1 AND o.candidate=?2 AND o.snapshot=?3 AND a.digest=?4 AND a.media='image/png')",params![run,candidate.candidate_id,candidate.snapshot,h],|r|r.get(0))?;
            guard(registered, "VISUAL_PAIR_REQUIRES_CAPTURE_PNG")?;
            let data = self.read_blob(h)?;
            validated_png(&data, 32 * 1024 * 1024)?;
            let mut s=self.conn.prepare("SELECT DISTINCT state,viewport FROM bindings WHERE run_id=?1 AND candidate=?2 AND snapshot=?3 AND digest=?4")?;
            let cs = s
                .query_map(
                    params![run, candidate.candidate_id, candidate.snapshot, h],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )?
                .collect::<std::result::Result<BTreeSet<(String, String)>, _>>()?;
            contexts = Some(match contexts {
                None => cs,
                Some(prev) => prev.intersection(&cs).cloned().collect(),
            });
        }
        guard(
            contexts.is_some_and(|c| !c.is_empty()),
            "INCOMPARABLE_VISUAL_CONTEXT",
        )
    }
    pub fn bind_evidence(
        &mut self,
        run: &str,
        candidate: &str,
        artifact: &str,
        route: &str,
        state: &str,
        viewport: &str,
    ) -> Result<core::Evidence> {
        self.guard_unpurged(run)?;
        guard(
            !route.is_empty()
                && !state.is_empty()
                && !viewport.is_empty()
                && route.len() + state.len() + viewport.len() <= 1024,
            "BAD_EVIDENCE_CONTEXT",
        )?;
        let (snap,dig):(String,String)=self.conn.query_row("SELECT s.digest,a.digest FROM candidates c JOIN artifacts s ON s.run_id=c.run_id AND s.id=c.snapshot JOIN artifacts a ON a.run_id=c.run_id AND a.id=?3 WHERE c.run_id=?1 AND c.id=?2",params![run,candidate,artifact],|r|Ok((r.get(0)?,r.get(1)?)))?;
        self.read_blob(&dig)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT OR IGNORE INTO evidence_owners VALUES(?1,?2,?3,?4)",
            params![run, artifact, candidate, snap],
        )?;
        let owner: (String, String) = tx.query_row(
            "SELECT candidate,snapshot FROM evidence_owners WHERE run_id=?1 AND artifact=?2",
            params![run, artifact],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        guard(
            owner.0 == candidate && owner.1 == snap,
            "FOREIGN_EVIDENCE_OWNER",
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO bindings VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![run, candidate, snap, dig, route, state, viewport],
        )?;
        tx.commit()?;
        Ok(core::Evidence {
            run_id: run.into(),
            candidate_id: candidate.into(),
            snapshot: snap,
            artifacts: vec![dig],
        })
    }
    /// Called only on an explicit apply, with the original snapshot and the caller's trusted file allowlist.
    pub fn apply(
        &mut self,
        run: &str,
        original: &str,
        allowed: &BTreeSet<String>,
    ) -> Result<ChangeResult> {
        self.guard_unpurged(run)?;
        let r = self.run(run)?;
        guard(
            matches!(r.mode, Mode::Create | Mode::Redesign)
                && r.state == RunState::Completed
                && r.verdict == Some(Verdict::Pass),
            "APPLY_REQUIRES_PASS",
        )?;
        let target: String = self.conn.query_row(
            "SELECT snapshot FROM candidates WHERE run_id=?1 AND is_best=1",
            [run],
            |r| r.get(0),
        )?;
        self.start_change(run, original, &target, allowed)
    }
    fn start_change(
        &mut self,
        run: &str,
        original: &str,
        target: &str,
        allowed: &BTreeSet<String>,
    ) -> Result<ChangeResult> {
        let before = self.snapshot(run, original)?;
        let after = self.snapshot(run, target)?;
        guard(
            before.files.keys().eq(after.files.keys())
                && before
                    .files
                    .iter()
                    .all(|(k, old)| old == &after.files[k] || allowed.contains(k)),
            "SCOPE_MISMATCH",
        )?;
        let mut changes = Vec::new();
        for (path, from) in &before.files {
            let to = &after.files[path];
            guard(
                secure::read(&self.project, path)?
                    .as_deref()
                    .map(core::digest)
                    == *from,
                "EXTERNAL_EDIT_CONFLICT",
            )?;
            if from == to {
                continue;
            }
            changes.push(Change {
                path: path.clone(),
                before: from.clone(),
                after: to.clone(),
                slot: uid(&self.conn)?,
            });
        }
        let journal = uid(&self.conn)?;
        let j = Journal {
            project: self.identity.clone(),
            changes,
            kind: JournalKind::Apply,
            source_journal: None,
            reverts_source: false,
        };
        self.conn.execute(
            "INSERT INTO apply_journals VALUES(?1,?2,?3,'prepared',?4)",
            params![journal, run, serde_json::to_string(&j)?, now()],
        )?;
        self.resume_journal(&journal)
    }
    /// Discover journals regardless of which client applied changes or whether a UI receipt was written.
    /// No project paths/contents are returned. The order is oldest first (SQLite insertion order on ties).
    pub fn journals_for_run(&self, run: &str) -> Result<Vec<JournalStatus>> {
        checked_id(run)?;
        self.run(run)?;
        let mut stmt=self.conn.prepare("SELECT id,state,json_extract(data,'$.kind'),json_extract(data,'$.source_journal') FROM apply_journals WHERE run_id=?1 ORDER BY created,rowid")?;
        let rows = stmt.query_map([run], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        })?;
        rows.map(|row| {
            let (id, st, k, source_journal) = row?;
            let state = JournalState::parse(&st)?;
            let kind = match k.as_deref() {
                None | Some("legacy") => JournalKind::Legacy,
                Some("apply") => JournalKind::Apply,
                Some("restore") => JournalKind::Restore,
                _ => return Err(Error::Guard("CORRUPT_JOURNAL_KIND")),
            };
            checked_id(&id)?;
            if let Some(source) = &source_journal {
                checked_id(source)?;
            }
            guard(
                (kind == JournalKind::Restore) == source_journal.is_some()
                    && source_journal.as_deref() != Some(&id),
                "CORRUPT_JOURNAL_ORIGIN",
            )?;
            Ok(JournalStatus {
                id,
                state,
                kind,
                source_journal,
                can_resume: state == JournalState::Prepared,
                can_undo: state == JournalState::Applied && kind != JournalKind::Restore,
            })
        })
        .collect()
    }
    /// Compatibility with existing callers; prefer journals_for_run for UI capabilities.
    pub fn journals(&self, run: &str) -> Result<Vec<(String, String)>> {
        Ok(self
            .journals_for_run(run)?
            .into_iter()
            .map(|j| (j.id, j.state.as_str().to_owned()))
            .collect())
    }
    /// Replays one prepared journal only when it belongs to the advertised run.
    pub fn resume_run_journal(&mut self, run: &str, id: &str) -> Result<ChangeResult> {
        checked_id(run)?;
        checked_id(id)?;
        let belongs: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM apply_journals WHERE id=?1 AND run_id=?2)",
            params![id, run],
            |r| r.get(0),
        )?;
        guard(belongs, "JOURNAL_RUN_MISMATCH")?;
        self.resume_journal(id)
    }
    pub fn resume_journal(&mut self, id: &str) -> Result<ChangeResult> {
        checked_id(id)?;
        let (run, j, status): (String, String, String) = self.conn.query_row(
            "SELECT run_id,data,state FROM apply_journals WHERE id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        self.guard_unpurged(&run)?;
        let j: Journal = serde_json::from_str(&j)?;
        guard(
            j.project == self.identity && matches!(status.as_str(), "prepared" | "applied"),
            "JOURNAL_NOT_RESUMABLE",
        )?;
        let source = j.source_journal.as_deref();
        guard(
            (j.kind == JournalKind::Restore) == source.is_some()
                && source != Some(id)
                && (!j.reverts_source || source.is_some()),
            "CORRUPT_JOURNAL_ORIGIN",
        )?;
        if let Some(src) = source {
            checked_id(src)?;
            let exists: bool = self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM apply_journals WHERE id=?1 AND run_id=?2)",
                params![src, run],
                |r| r.get(0),
            )?;
            guard(exists, "JOURNAL_RUN_MISMATCH")?;
        }
        let mut changed = Vec::new();
        for c in j.changes {
            if status == "prepared" {
                let after = c.after.as_deref().map(|s| self.read_blob(s)).transpose()?;
                if let Err(e) = secure::apply(
                    &self.project,
                    &self.vault.join("recovery"),
                    &c,
                    after.as_deref(),
                ) {
                    self.conn.execute(
                        "UPDATE apply_journals SET state='conflict' WHERE id=?1",
                        [id],
                    )?;
                    return Err(e);
                }
            }
            changed.push(c.path)
        }
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "UPDATE apply_journals SET state='applied' WHERE id=?1",
            [id],
        )?;
        // Marking the original reverted is part of finalizing the reverse journal.
        // If the process died after moving files, replay closes both states in the same commit.
        if j.reverts_source {
            let src = source.ok_or(Error::Guard("CORRUPT_JOURNAL_ORIGIN"))?;
            tx.execute(
                "UPDATE apply_journals SET state='reverted' WHERE id=?1 AND run_id=?2",
                params![src, run],
            )?;
        }
        tx.commit()?;
        Ok(ChangeResult {
            journal: id.into(),
            changed,
        })
    }
    pub fn restore_snapshot(
        &mut self,
        run: &str,
        journal: &str,
        allowed: &BTreeSet<String>,
    ) -> Result<ChangeResult> {
        self.restore_selected_internal(run, journal, None, allowed)
    }
    /// Explicit authorized subset; the original journal remains available for the other paths.
    pub fn restore_selected(
        &mut self,
        run: &str,
        journal: &str,
        selected: &BTreeSet<String>,
        allowed: &BTreeSet<String>,
    ) -> Result<ChangeResult> {
        guard(
            !selected.is_empty() && selected.is_subset(allowed),
            "SCOPE_MISMATCH",
        )?;
        self.restore_selected_internal(run, journal, Some(selected), allowed)
    }
    fn restore_selected_internal(
        &mut self,
        run: &str,
        journal: &str,
        selected: Option<&BTreeSet<String>>,
        allowed: &BTreeSet<String>,
    ) -> Result<ChangeResult> {
        self.guard_unpurged(run)?;
        let (data, state): (String, String) = self.conn.query_row(
            "SELECT data,state FROM apply_journals WHERE id=?1 AND run_id=?2",
            params![journal, run],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        guard(
            matches!(state.as_str(), "applied" | "conflict" | "prepared"),
            "JOURNAL_NOT_RESTORABLE",
        )?;
        let orig: Journal = serde_json::from_str(&data)?;
        guard(orig.project == self.identity, "FOREIGN_JOURNAL")?;
        guard(orig.kind != JournalKind::Restore, "JOURNAL_NOT_RESTORABLE")?;
        let paths: BTreeSet<_> = orig.changes.iter().map(|c| c.path.clone()).collect();
        guard(
            selected.is_none_or(|v| v.is_subset(&paths)),
            "PATH_NOT_IN_JOURNAL",
        )?;
        let whole = selected.is_none_or(|v| v == &paths);
        let mut back = Vec::new();
        for c in orig.changes.into_iter().rev() {
            if selected.is_some_and(|v| !v.contains(&c.path)) {
                continue;
            }
            guard(allowed.contains(&c.path), "SCOPE_MISMATCH")?;
            let cur = secure::read(&self.project, &c.path)?
                .as_deref()
                .map(core::digest);
            if cur == c.before {
                continue;
            }
            guard(cur == c.after, "EXTERNAL_EDIT_CONFLICT")?;
            back.push(Change {
                path: c.path,
                before: c.after,
                after: c.before,
                slot: uid(&self.conn)?,
            });
        }
        let jid = uid(&self.conn)?;
        self.conn.execute(
            "INSERT INTO apply_journals VALUES(?1,?2,?3,'prepared',?4)",
            params![
                jid,
                run,
                serde_json::to_string(&Journal {
                    project: self.identity.clone(),
                    changes: back,
                    kind: JournalKind::Restore,
                    source_journal: Some(journal.into()),
                    reverts_source: whole,
                })?,
                now()
            ],
        )?;
        self.resume_journal(&jid)
    }
}
