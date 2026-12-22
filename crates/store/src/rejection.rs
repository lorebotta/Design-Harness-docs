//! Commit a standard workspace rejection's user message and new run together.
//! The caller retains the Store that checked the previous run's on-disk artifacts.
//! This is not a revision of the displayed offer or a transaction over its files.
use super::*;

#[cfg(test)]
mod tests;

const CURRENT_SOURCE: &str = "
    SELECT EXISTS (
        SELECT 1 FROM runs src
        WHERE src.session_id = ?1 AND src.id = ?2 AND src.mode = ?3
          AND src.mode IN ('create', 'redesign') AND src.state = 'completed'
          AND src.id = (SELECT id FROM runs WHERE session_id = ?1
                        ORDER BY created_at DESC, id DESC LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM runs WHERE session_id = ?1 AND state = 'running')
          AND NOT EXISTS (SELECT 1 FROM studios WHERE session_id = ?1)
          AND NOT EXISTS (SELECT 1 FROM evidence_purges WHERE run_id = src.id)
    )";

impl Store {
    /// The callback only shapes the config from the dialogue visible in this transaction;
    /// it must not start a worker, access a provider or perform filesystem I/O.
    pub fn create_rejection_run(
        &mut self,
        session: &str,
        rejected: &str,
        brief: &str,
        mode: Mode,
        profile: Profile,
        complete_config: impl FnOnce(Vec<Message>) -> Value,
    ) -> Result<String> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current: bool = tx.query_row(
            CURRENT_SOURCE,
            params![session, rejected, mode.as_str()],
            |row| row.get(0),
        )?;
        guard(current, "REJECTION_SOURCE_CHANGED")?;
        Self::append_message_on(&tx, session, "user", brief)?;
        let config = complete_config(Self::messages_on(&tx, session)?);
        guard(
            config["rejected_run"].as_str() == Some(rejected)
                && config["brief"].as_str() == Some(brief),
            "INVALID_REJECTION_CONTEXT",
        )?;
        let id = Self::insert_run(
            &tx,
            session,
            mode,
            profile,
            &core::digest(brief.as_bytes()),
            &config,
        )?;
        tx.commit()?;
        Ok(id)
    }
}
