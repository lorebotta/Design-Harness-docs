//! Local explicit preferences, separate from run and conversation history.
use super::*;

const MAX_PROFILES: u32 = 128;
const MAX_PREFERENCES: usize = 12;
const MAX_PREFERENCE_BYTES: usize = 512;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MemoryProfile {
    pub id: String,
    pub revision: u32,
    pub preferences: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MemoryProfileSummary {
    pub id: String,
    pub revision: u32,
    pub preference_count: u32,
}

// No names, values, previous values, content hashes or inference outputs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MemoryReceipt {
    pub id: String,
    pub revision: u32,
    pub action: &'static str,
    pub preference_count: u32,
}

fn profile_id(id: &str) -> Result<()> {
    guard(
        id.len() == 32 && id.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')),
        "INVALID_MEMORY_PROFILE_ID",
    )
}

fn preference_json(preferences: &[String]) -> Result<String> {
    let mut seen = BTreeSet::new();
    guard(
        preferences.len() <= MAX_PREFERENCES
            && preferences.iter().all(|p| {
                !p.is_empty()
                    && p.trim() == p
                    && p.len() <= MAX_PREFERENCE_BYTES
                    && !p.chars().any(char::is_control)
                    && seen.insert(p)
            }),
        "INVALID_MEMORY_PREFERENCES",
    )?;
    Ok(serde_json::to_string(preferences)?)
}

impl Store {
    pub fn memory_profiles(&self) -> Result<Vec<MemoryProfileSummary>> {
        let mut stmt = self.conn.prepare(
            "SELECT id,revision,json_array_length(preferences) FROM client_memory
             WHERE preferences IS NOT NULL ORDER BY id",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(MemoryProfileSummary {
                    id: r.get(0)?,
                    revision: r.get(1)?,
                    preference_count: r.get(2)?,
                })
            })?
            .collect::<std::result::Result<_, _>>()?;
        Ok(rows)
    }

    pub fn memory_profile(&self, id: &str) -> Result<MemoryProfile> {
        profile_id(id)?;
        let (revision, raw): (u32, String) = self
            .conn
            .query_row(
                "SELECT revision,preferences FROM client_memory WHERE id=?1 AND preferences IS NOT NULL",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or(Error::Guard("MEMORY_PROFILE_UNAVAILABLE"))?;
        let preferences: Vec<String> =
            serde_json::from_str(&raw).map_err(|_| Error::Guard("INVALID_STORED_MEMORY"))?;
        preference_json(&preferences).map_err(|_| Error::Guard("INVALID_STORED_MEMORY"))?;
        Ok(MemoryProfile {
            id: id.into(),
            revision,
            preferences,
        })
    }

    pub fn create_memory_profile(&mut self, preferences: &[String]) -> Result<MemoryReceipt> {
        let raw = preference_json(preferences)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let count = tx.query_row(
            "SELECT count(*) FROM client_memory WHERE preferences IS NOT NULL",
            [],
            |r| r.get::<_, u32>(0),
        )?;
        guard(count < MAX_PROFILES, "MEMORY_PROFILE_LIMIT")?;
        let id = uid(&tx)?;
        // A collision, including with a tombstone, must never overwrite a row.
        guard(
            tx.execute(
                "INSERT INTO client_memory(id,revision,preferences) VALUES(?1,1,?2)
                 ON CONFLICT(id) DO NOTHING",
                params![id, raw],
            )? == 1,
            "MEMORY_PROFILE_ID_COLLISION",
        )?;
        tx.commit()?;
        Ok(MemoryReceipt {
            id,
            revision: 1,
            action: "created",
            preference_count: preferences.len() as u32,
        })
    }

    pub fn replace_memory_preferences(
        &mut self,
        id: &str,
        expected_revision: u32,
        preferences: &[String],
    ) -> Result<MemoryReceipt> {
        let raw = preference_json(preferences)?;
        self.update_memory_profile(
            id,
            expected_revision,
            Some((&raw, preferences.len() as u32)),
        )
    }

    pub fn delete_memory_profile(
        &mut self,
        id: &str,
        expected_revision: u32,
    ) -> Result<MemoryReceipt> {
        self.update_memory_profile(id, expected_revision, None)
    }

    fn update_memory_profile(
        &mut self,
        id: &str,
        expected_revision: u32,
        replacement: Option<(&str, u32)>,
    ) -> Result<MemoryReceipt> {
        profile_id(id)?;
        guard(expected_revision > 0, "INVALID_MEMORY_REVISION")?;
        let next = expected_revision
            .checked_add(1)
            .ok_or(Error::Guard("MEMORY_REVISION_OVERFLOW"))?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let revision: u32 = tx
            .query_row(
                "SELECT revision FROM client_memory WHERE id=?1 AND preferences IS NOT NULL",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(Error::Guard("MEMORY_PROFILE_UNAVAILABLE"))?;
        guard(revision == expected_revision, "STALE_MEMORY_REVISION")?;
        let changed = tx.execute(
            "UPDATE client_memory SET revision=?2,preferences=?3
             WHERE id=?1 AND revision=?4 AND preferences IS NOT NULL",
            params![id, next, replacement.map(|(raw, _)| raw), expected_revision],
        )?;
        guard(changed == 1, "STALE_MEMORY_REVISION")?;
        tx.commit()?;
        Ok(MemoryReceipt {
            id: id.into(),
            revision: next,
            action: if replacement.is_some() {
                "replaced"
            } else {
                "deleted"
            },
            preference_count: replacement.map_or(0, |(_, count)| count),
        })
    }
}

#[cfg(test)]
mod tests;
