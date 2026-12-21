use super::*;
const MAX_REFERENCE_BATCH: usize = 10_000;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reference {
    pub id: String,
    pub origin: String,
    pub captured: String,
    pub digest: String,
    pub rights: String,
    pub role: String,
    pub task: String,
    pub summary: String,
    pub structure: Value,
}
fn tokens(query: &str) -> Vec<String> {
    query
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .map(|t| {
            t.chars()
                .take(64)
                .flat_map(char::to_lowercase)
                .collect::<String>()
        })
        .take(16)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}
fn build(row: &rusqlite::Row) -> rusqlite::Result<Reference> {
    let body: String = row.get(7)?;
    let mut structure: Value = serde_json::from_str(&body).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(7, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let id = structure
        .get("reference_id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let summary = structure
        .as_object_mut()
        .and_then(|o| o.remove("_seed_summary"))
        .and_then(|x| x.as_str().map(str::to_owned))
        .unwrap_or(row.get(6)?);
    Ok(Reference {
        id,
        origin: row.get(0)?,
        captured: row.get(1)?,
        digest: row.get(2)?,
        rights: row.get(3)?,
        role: row.get(4)?,
        task: row.get(5)?,
        summary,
        structure,
    })
}
const FIELDS: &str = "r.origin,r.captured,r.digest,r.rights,r.role,r.task,r.summary,r.structure";
impl Store {
    /// An already verified seed batch; no URL is fetched and metadata does not grant capture rights.
    pub fn put_refs(&mut self, refs: &[Reference]) -> Result<()> {
        guard(self.refs_writable, "REFERENCE_INDEX_READ_ONLY")?;
        guard(
            refs.len() <= MAX_REFERENCE_BATCH,
            "REFERENCE_BATCH_TOO_LARGE",
        )?;
        let mut ids = BTreeSet::new();
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        for r in refs {
            checked_id(&r.id)?;
            checked_hash(&r.digest)?;
            guard(ids.insert(r.id.as_str()), "DUPLICATE_REFERENCE_ID")?;
            guard(
                r.structure.is_object()
                    && r.structure.to_string().len() < 1048576
                    && !r.origin.trim().is_empty()
                    && !r.summary.trim().is_empty()
                    && !r.task.trim().is_empty()
                    && r.summary.len() < 65536
                    && matches!(r.rights.as_str(), "owned" | "permitted" | "metadata")
                    && matches!(r.role.as_str(), "direct" | "cross_domain" | "negative"),
                "INVALID_REFERENCE",
            )?;
            guard(
                r.structure.get("visual_status").and_then(Value::as_str)
                    != Some("external_not_captured")
                    || ["observed_graph", "visual_features"]
                        .iter()
                        .all(|k| r.structure.get(k).is_none_or(Value::is_null)),
                "UNVERIFIED_VISUAL_REFERENCE",
            )?;
            let prior=tx.query_row(&format!("SELECT {FIELDS} FROM refs r WHERE json_extract(r.structure,'$.reference_id')=?1"),[&r.id],build).optional()?;
            if let Some(old) = prior
                && old.digest != r.digest
            {
                tx.execute(
                    "INSERT OR REPLACE INTO ref_history VALUES (?1,?2,?3,?4)",
                    params![old.id, old.digest, serde_json::to_string(&old)?, now()],
                )?;
                tx.execute(
                    "DELETE FROM refs WHERE json_extract(structure,'$.reference_id')=?1",
                    [&r.id],
                )?;
            }
            let owner:Option<String>=tx.query_row("SELECT json_extract(structure,'$.reference_id') FROM refs WHERE origin=?1 AND digest=?2",params![r.origin,r.digest],|row|row.get(0)).optional()?;
            guard(
                owner.as_deref().is_none_or(|x| x == r.id),
                "REFERENCE_ID_CONFLICT",
            )?;
            let mut structure = r.structure.clone();
            structure["reference_id"] = Value::String(r.id.clone());
            structure["_seed_summary"] = Value::String(r.summary.clone());
            let tags = structure
                .get("tags")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(" ");
            tx.execute("INSERT INTO refs(origin,captured,digest,rights,role,task,summary,structure) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(origin,digest) DO UPDATE SET captured=excluded.captured,rights=excluded.rights,role=excluded.role,task=excluded.task,summary=excluded.summary,structure=excluded.structure",params![r.origin,r.captured,r.digest,r.rights,r.role,r.task,format!("{}\n{}",r.summary,tags),structure.to_string()])?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn refs(&self, negative: bool) -> Result<Vec<Reference>> {
        let q = format!(
            "SELECT {FIELDS} FROM refs r WHERE (r.role='negative')=?1 AND r.rights IN ('owned','permitted','metadata') ORDER BY r.id LIMIT 10000"
        );
        let mut s = self.conn.prepare(&q)?;
        Ok(s.query_map([negative], build)?
            .collect::<std::result::Result<Vec<_>, _>>()?)
    }
    pub fn search_refs(&self, query: &str, negative: bool, limit: usize) -> Result<Vec<Reference>> {
        self.search_refs_scoped(query, negative, limit, None)
    }

    /// Rank only references in the caller's validated catalogue. Older rows
    /// remain in the index for historical use but may not consume current slots.
    pub fn search_current_refs(
        &self,
        query: &str,
        negative: bool,
        limit: usize,
        refs: &[Reference],
    ) -> Result<Vec<Reference>> {
        guard(
            refs.len() <= MAX_REFERENCE_BATCH,
            "REFERENCE_BATCH_TOO_LARGE",
        )?;
        let mut current = BTreeMap::new();
        for r in refs {
            checked_id(&r.id)?;
            checked_hash(&r.digest)?;
            guard(
                current.insert(r.id.as_str(), r.digest.as_str()).is_none(),
                "DUPLICATE_REFERENCE_ID",
            )?;
        }
        if current.is_empty() {
            return Ok(vec![]);
        }
        // One bounded JSON parameter, not one SQLite bind per catalogue row.
        let membership = serde_json::to_string(&current)?;
        self.search_refs_scoped(query, negative, limit, Some(&membership))
    }

    fn search_refs_scoped(
        &self,
        query: &str,
        negative: bool,
        limit: usize,
        current: Option<&str>,
    ) -> Result<Vec<Reference>> {
        let words = tokens(query);
        let limit = limit.min(100);
        if words.is_empty() || limit == 0 {
            return Ok(vec![]);
        }
        if self.fts {
            let term = words
                .iter()
                .map(|s| format!("\"{s}\""))
                .collect::<Vec<_>>()
                .join(" OR ");
            let sql = format!(
                "SELECT {FIELDS} FROM ref_fts JOIN refs r ON r.id=ref_fts.rowid
                 WHERE ref_fts MATCH ?1 AND (r.role='negative')=?2 AND r.rights IN ('owned','permitted','metadata')
                   AND (?4 IS NULL OR r.id IN (
                        SELECT allowed.id FROM json_each(?4) active
                        JOIN refs allowed ON json_extract(allowed.structure,'$.reference_id')=active.key AND allowed.digest=active.value
                   ))
                 ORDER BY bm25(ref_fts,3,1),r.id LIMIT ?3"
            );
            let mut s = self.conn.prepare(&sql)?;
            Ok(
                s.query_map(params![term, negative, limit as i64, current], build)?
                    .collect::<std::result::Result<Vec<_>, _>>()?,
            )
        } else {
            let refs = if let Some(current) = current {
                let sql = format!(
                    "SELECT {FIELDS} FROM json_each(?1) active
                     JOIN refs r ON json_extract(r.structure,'$.reference_id')=active.key AND r.digest=active.value
                     WHERE (r.role='negative')=?2 AND r.rights IN ('owned','permitted','metadata')"
                );
                let mut s = self.conn.prepare(&sql)?;
                s.query_map(params![current, negative], build)?
                    .collect::<std::result::Result<Vec<_>, _>>()?
            } else {
                self.refs(negative)?
            };
            let mut ranked = Vec::new();
            for r in refs {
                let tags = r
                    .structure
                    .get("tags")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join(" ");
                let content = format!("{} {} {}", r.task, r.summary, tags).to_lowercase();
                let available: BTreeSet<_> =
                    content.split(|c: char| !c.is_alphanumeric()).collect();
                let n = words
                    .iter()
                    .filter(|w| available.contains(w.as_str()))
                    .count();
                if n > 0 {
                    ranked.push((std::cmp::Reverse(n), r.id.clone(), r));
                }
            }
            ranked.sort_by(|a, b| (&a.0, &a.1).cmp(&(&b.0, &b.1)));
            Ok(ranked.into_iter().take(limit).map(|x| x.2).collect())
        }
    }
}
