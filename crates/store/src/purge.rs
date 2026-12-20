//! Explicit, private, per-run evidence cleanup. Primary project files and recovery copies are not targets.
use super::*;
const SNAPSHOT_MIME: &str = "application/vnd.design-harness.snapshot+json";
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PurgeReceipt {
    pub run_id: String,
    pub status: String,
    pub requested_at: i64,
    pub detached_artifacts: u64,
    /// Number/size of eligible content hashes now absent, including after interrupted cleanup.
    /// Not a claim that every logical artifact freed disk space.
    pub absent_blobs: u64,
    pub absent_bytes: u64,
    pub protected_or_shared_blobs: u64,
}
impl Store {
    pub fn evidence_purge(&self, run: &str) -> Result<Option<PurgeReceipt>> {
        checked_id(run)?;
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT receipt FROM evidence_purges WHERE run_id=?1",
                [run],
                |r| r.get(0),
            )
            .optional()?;
        raw.map(|s| serde_json::from_str(&s).map_err(Error::from))
            .transpose()
    }
    pub(super) fn guard_unpurged(&self, run: &str) -> Result<()> {
        guard(self.evidence_purge(run)?.is_none(), "RUN_EVIDENCE_PURGED")
    }
    /// Read-only listing for an expressly configured retention policy (disabled by default).
    /// Uses last logged activity, not run start; uncertain timestamps/recovery are excluded.
    pub fn retention_candidates(&self, min_age_days: u32) -> Result<Vec<String>> {
        guard((1..=36500).contains(&min_age_days), "INVALID_RETENTION_AGE")?;
        let cutoff = now() - i64::from(min_age_days) * 86400;
        let mut stmt=self.conn.prepare("SELECT r.id FROM runs r WHERE r.state IN('completed','failed','cancelled') AND NOT EXISTS(SELECT 1 FROM evidence_purges p WHERE p.run_id=r.id) AND NOT EXISTS(SELECT 1 FROM apply_journals j WHERE j.run_id=r.id AND (j.state IN('prepared','conflict') OR (j.state='applied' AND coalesce(json_extract(j.data,'$.kind'),'legacy')<>'restore'))) AND (SELECT max(unixepoch(e.ts)) FROM events e WHERE e.run_id=r.id)<=?1 ORDER BY r.created_at,r.id LIMIT 500")?;
        Ok(stmt
            .query_map([cutoff], |r| r.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?)
    }
    /// Recalculate every live reference under the exclusive vault lock before unlinking.
    /// A snapshot is content-addressed JSON, so its file hashes are not direct SQL artifacts.
    fn referenced_hashes(&self) -> Result<BTreeSet<String>> {
        let mut h = BTreeSet::new();
        let mut stmt = self.conn.prepare(
            "SELECT digest,media FROM artifacts
                UNION SELECT digest,'image/png' FROM studio_media
                UNION SELECT digest,'font' FROM studio_fonts
                UNION SELECT json_extract(record,'$.original.sha256'),'original'
                    FROM visual_sources WHERE json_type(record,'$.original') IS NOT NULL",
        )?;
        for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let (sha, media) = row?;
            checked_hash(&sha)?;
            h.insert(sha.clone());
            if media == SNAPSHOT_MIME {
                let snap: Snapshot = serde_json::from_slice(&self.read_blob(&sha)?)?;
                guard(
                    snap.project_id == self.identity && snap.files.len() <= 256,
                    "CORRUPT_REFERENCED_SNAPSHOT",
                )?;
                for value in snap.files.values().flatten() {
                    checked_hash(value)?;
                    h.insert(value.clone());
                }
            }
        }
        let mut stmt = self.conn.prepare("SELECT data FROM apply_journals")?;
        for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
            let j: Value = serde_json::from_str(&row?)?;
            let changes = j["changes"]
                .as_array()
                .ok_or(Error::Guard("CORRUPT_RECOVERY_JOURNAL"))?;
            guard(
                j["project"] == self.identity && changes.len() <= 256,
                "CORRUPT_RECOVERY_JOURNAL",
            )?;
            for item in changes {
                for name in ["before", "after"] {
                    let val = item
                        .get(name)
                        .ok_or(Error::Guard("CORRUPT_RECOVERY_JOURNAL"))?;
                    if !val.is_null() {
                        let dig = val
                            .as_str()
                            .ok_or(Error::Guard("CORRUPT_RECOVERY_JOURNAL"))?;
                        checked_hash(dig)?;
                        h.insert(dig.to_owned());
                    }
                }
            }
        }
        Ok(h)
    }
    pub fn purge_run_evidence(&mut self, run: &str) -> Result<PurgeReceipt> {
        checked_id(run)?;
        let r = self.run(run)?;
        guard(
            matches!(
                r.state,
                RunState::Completed | RunState::Failed | RunState::Cancelled
            ),
            "PURGE_REQUIRES_TERMINAL_RUN",
        )?;
        let ledger = self.evidence_purge(run)?;
        if let Some(ref receipt) = ledger
            && receipt.status == "finished"
        {
            return Ok(receipt.clone());
        }
        let mut receipt = match ledger {
            Some(v) => v,
            None => {
                let tx = self
                    .conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)?;
                let recovery:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM apply_journals j WHERE j.run_id=?1 AND (j.state IN('prepared','conflict') OR (j.state='applied' AND coalesce(json_extract(j.data,'$.kind'),'legacy')<>'restore')))",[run],|r|r.get(0))?;
                guard(!recovery, "RECOVERY_JOURNAL_REQUIRES_RETENTION")?;
                let count: i64 = tx.query_row(
                    "SELECT count(*) FROM artifacts WHERE run_id=?1 AND media<>?2",
                    params![run, SNAPSHOT_MIME],
                    |r| r.get(0),
                )?;
                let receipt = PurgeReceipt {
                    run_id: run.into(),
                    status: "prepared".into(),
                    requested_at: now(),
                    detached_artifacts: count
                        .try_into()
                        .map_err(|_| Error::Guard("INVALID_ARTIFACT_COUNT"))?,
                    absent_blobs: 0,
                    absent_bytes: 0,
                    protected_or_shared_blobs: 0,
                };
                tx.execute(
                    "INSERT INTO evidence_purges VALUES(?1,'prepared',?2)",
                    params![run, serde_json::to_string(&receipt)?],
                )?;
                tx.execute("INSERT INTO purge_candidates SELECT run_id,digest,max(bytes) FROM artifacts WHERE run_id=?1 AND media<>?2 GROUP BY run_id,digest",params![run,SNAPSHOT_MIME])?;
                tx.execute("DELETE FROM reviews WHERE run_id=?1", [run])?;
                tx.execute("DELETE FROM bindings WHERE run_id=?1", [run])?;
                tx.execute("DELETE FROM evidence_owners WHERE run_id=?1", [run])?;
                tx.execute(
                    "UPDATE candidates SET graph=NULL, is_best=0 WHERE run_id=?1",
                    [run],
                )?;
                tx.execute(
                    "DELETE FROM artifacts WHERE run_id=?1 AND media<>?2",
                    params![run, SNAPSHOT_MIME],
                )?;
                // This run may no longer be resumed or applied. Keep only the ledger/checksums.
                tx.execute("UPDATE operation SET output=NULL WHERE run_id=?1", [run])?;
                add_event(
                    &tx,
                    run,
                    "privacy-purge",
                    "prepared",
                    &json!({"scope":"run evidence"}),
                )?;
                tx.commit()?;
                receipt
            }
        };
        let protected = self.referenced_hashes()?;
        let candidates: Vec<(String, i64)> = {
            let mut s = self.conn.prepare(
                "SELECT digest,bytes FROM purge_candidates WHERE run_id=?1 ORDER BY digest",
            )?;
            s.query_map([run], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<std::result::Result<Vec<_>, _>>()?
        };
        for (sha, size) in candidates {
            checked_hash(&sha)?;
            guard(size >= 0, "INVALID_ARTIFACT_SIZE")?;
            if protected.contains(&sha) {
                receipt.protected_or_shared_blobs += 1;
                continue;
            }
            // Only this run's previously registered content hashes, never a global directory scan.
            let file = self.vault.join("blobs").join(&sha);
            match fs_meta(&file)? {
                None => {}
                Some(m) => {
                    guard(
                        m.is_file() && m.len() == size as u64,
                        "ALTERED_PURGE_CANDIDATE",
                    )?;
                    self.read_blob(&sha)?;
                    std::fs::remove_file(&file)?;
                }
            }
            receipt.absent_blobs += 1;
            receipt.absent_bytes += size as u64;
        }
        sync_dir(&self.vault.join("blobs"))?;
        receipt.status = "finished".into();
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "UPDATE evidence_purges SET state='finished',receipt=?1 WHERE run_id=?2",
            params![serde_json::to_string(&receipt)?, run],
        )?;
        tx.execute("DELETE FROM purge_candidates WHERE run_id=?1", [run])?;
        add_event(
            &tx,
            run,
            "privacy-purge",
            "finished",
            &serde_json::to_value(&receipt)?,
        )?;
        tx.commit()?;
        Ok(receipt)
    }
}
fn fs_meta(p: &Path) -> Result<Option<std::fs::Metadata>> {
    match std::fs::symlink_metadata(p) {
        Ok(m) => Ok(Some(m)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}
