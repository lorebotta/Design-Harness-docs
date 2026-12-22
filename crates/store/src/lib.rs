//! Single-writer, local project vault. Open it outside the managed application tree.
use design_harness_core::{self as core, Mode, Phase, Profile, RunState, Verdict};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::time::Duration;
use tempfile::NamedTempFile;

mod changes;
mod client_memory;
mod fonts;
mod identity;
mod index;
mod purge;
mod rejection;
mod studio;
pub use changes::{ChangeResult, JournalKind, JournalState, JournalStatus, Snapshot};
pub use client_memory::{MemoryProfile, MemoryProfileSummary, MemoryReceipt};
pub use index::Reference;
pub use purge::PurgeReceipt;
pub use studio::{StudioAuditFinding, StudioCapture, StudioVerificationWindow, Visual};

#[derive(thiserror::Error, Debug)]
pub enum Error {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Guard(&'static str),
    #[error("STORE_SQL: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("STORE_IO: {0}")]
    Io(#[from] std::io::Error),
    #[error("STORE_JSON: {0}")]
    Json(#[from] serde_json::Error),
}
pub type Result<T> = std::result::Result<T, Error>;
pub struct Store {
    conn: Connection,
    vault: PathBuf,
    project: PathBuf,
    identity: String,
    fts: bool,
    refs_writable: bool,
    _lock: File,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub id: String,
    pub title: String,
    pub created: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub seq: i64,
    pub role: String,
    pub text: String,
    pub created: i64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Run {
    pub id: String,
    pub session_id: String,
    pub mode: Mode,
    pub profile: Profile,
    pub phase: Phase,
    pub state: RunState,
    pub input_hash: String,
    pub config: Value,
    pub spent: u32,
    pub cap: u32,
    pub verdict: Option<Verdict>,
    pub created: String,
    pub parent_run: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Event {
    pub seq: i64,
    pub op_key: String,
    pub kind: String,
    pub timestamp: String,
    pub data: Value,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Reservation {
    Granted,
    Completed(Value),
    Uncertain,
}
/// Optional maxima independently enforceable by the selected adapter. Unknown is not free.
/// An adapter that cannot cap tokens/cost must leave those fields absent.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CallBounds {
    pub turns: Option<u32>,
    pub tokens: Option<u64>,
    pub cost_micros: Option<u64>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReservedUsage {
    pub calls: u32,
    pub turns: Option<u64>,
    pub tokens: Option<u64>,
    pub cost_micros: Option<u64>,
}
fn resource_totals(conn: &Connection, id: &str, claim: CallBounds) -> Result<ReservedUsage> {
    let (calls, turns, tokens, all_tokens, cost, all_cost) = conn.query_row(
        "SELECT count(*),
                CASE WHEN count(turns_upper)=count(*) THEN coalesce(sum(turns_upper),0) END,
                coalesce(sum(tokens_upper),0), count(tokens_upper)=count(*),
                coalesce(sum(cost_upper),0), count(cost_upper)=count(*)
         FROM operation WHERE run_id=?1",
        [id],
        |r| {
            Ok((
                r.get(0)?,
                r.get::<_, Option<i64>>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, bool>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, bool>(5)?,
            ))
        },
    )?;
    let nn = |n: i64| u64::try_from(n).map_err(|_| Error::Guard("CORRUPT_RESOURCE_COUNT"));
    let tokens = nn(tokens)?;
    let cost = nn(cost)?;
    // SQLite SUM must fit i64 even when missing bounds make the total unknown.
    guard(
        claim.tokens.unwrap_or(0) <= i64::MAX as u64 - tokens
            && claim.cost_micros.unwrap_or(0) <= i64::MAX as u64 - cost,
        "RESOURCE_BOUND_RANGE",
    )?;
    Ok(ReservedUsage {
        calls,
        turns: turns.map(nn).transpose()?,
        tokens: all_tokens.then_some(tokens),
        cost_micros: all_cost.then_some(cost),
    })
}
fn bounded_remaining(
    limit: Option<u64>,
    previous: Option<u64>,
    claim: Option<u64>,
    kind: &'static str,
) -> Result<()> {
    if let Some(max) = limit {
        guard(
            previous
                .zip(claim)
                .and_then(|(a, b)| a.checked_add(b))
                .is_some_and(|s| s <= max),
            kind,
        )?;
    }
    Ok(())
}
pub(crate) fn guard(ok: bool, err: &'static str) -> Result<()> {
    if ok { Ok(()) } else { Err(Error::Guard(err)) }
}
fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        .min(i64::MAX as u64) as i64
}
fn final_reserve(mode: Mode, phase: Phase, limits: core::Limits) -> i64 {
    if matches!(mode, Mode::Create | Mode::Redesign) && phase != Phase::Critique {
        // Default to the browser worker's per-command timeout.
        i64::from(limits.final_seconds.unwrap_or(30))
    } else {
        0
    }
}
fn remaining(conn: &Connection, run: &Run, phase: Phase, final_capture: bool) -> Result<Duration> {
    guard(run.state == RunState::Running, "RUN_NOT_ACTIVE")?;
    let deadline: i64 =
        conn.query_row("SELECT deadline FROM runs WHERE id=?1", [&run.id], |r| {
            r.get(0)
        })?;
    let reserve = if final_capture && matches!(phase, Phase::Capture | Phase::Restore) {
        0
    } else {
        final_reserve(run.mode, phase, read_limits(&run.config)?)
    };
    let elapsed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| Error::Guard("TIME_LIMIT"))?;
    let left = Duration::from_secs(deadline.max(0) as u64).saturating_sub(elapsed);
    guard(left.as_millis() > 0, "TIME_LIMIT")?;
    let available = left.saturating_sub(Duration::from_secs(reserve as u64));
    guard(available.as_millis() > 0, "FINAL_VERIFICATION_RESERVE")?;
    Ok(available)
}
fn timestamp(conn: &Connection) -> Result<String> {
    Ok(
        conn.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
            r.get(0)
        })?,
    )
}
fn uid(conn: &Connection) -> Result<String> {
    Ok(conn.query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))?)
}
fn mkdir(path: &Path) -> Result<()> {
    std::fs::create_dir_all(path)?;
    guard(
        std::fs::symlink_metadata(path)?.is_dir(),
        "NOT_PRIVATE_DIRECTORY",
    )?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}
fn regular_or_missing(path: &Path, error: &'static str) -> Result<()> {
    match std::fs::symlink_metadata(path) {
        Ok(m) => guard(m.is_file(), error),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}
/// Check the destination before creating parents: an invalid vault must not change the project.
fn resolved_future(path: &Path) -> Result<PathBuf> {
    let path = std::path::absolute(path)?;
    if std::fs::symlink_metadata(&path).is_ok() {
        return Ok(path.canonicalize()?);
    }
    let mut suffix = vec![];
    let mut parent = path.as_path();
    while std::fs::symlink_metadata(parent).is_err() {
        let name = parent
            .file_name()
            .ok_or(Error::Guard("INVALID_DATA_PATH"))?;
        suffix.push(name.to_owned());
        parent = parent.parent().ok_or(Error::Guard("INVALID_DATA_PATH"))?;
    }
    let mut base = parent.canonicalize()?;
    for p in suffix.into_iter().rev() {
        base.push(p);
    }
    Ok(base)
}
fn checked_id(id: &str) -> Result<()> {
    guard(core::valid_id(id), "INVALID_ID")
}
fn checked_hash(h: &str) -> Result<()> {
    guard(core::valid_digest(h), "INVALID_SHA256")
}
fn add_event(tx: &Connection, id: &str, key: &str, kind: &str, data: &Value) -> Result<()> {
    let ts = timestamp(tx)?;
    tx.execute("INSERT INTO events(run_id,seq,op_key,kind,ts,data) SELECT ?1,coalesce(max(seq),0)+1,?2,?3,?4,?5 FROM events WHERE run_id=?1",params![id,key,kind,ts,data.to_string()])?;
    Ok(())
}
impl Store {
    pub fn open(data_root: &Path, project_root: &Path) -> Result<Self> {
        Self::open_with_fts(data_root, project_root, true)
    }
    /// `prefer_fts=false` exercises the supported no-FTS storage mode.
    pub fn open_with_fts(data_root: &Path, project_root: &Path, prefer_fts: bool) -> Result<Self> {
        let project = project_root.canonicalize()?;
        guard(project.is_dir(), "PROJECT_NOT_DIRECTORY")?;
        // Never chmod the caller's data directory: only the per-project vault we own.
        guard(
            !resolved_future(data_root)?.starts_with(&project),
            "VAULT_INSIDE_PROJECT",
        )?;
        std::fs::create_dir_all(data_root)?;
        let data = data_root.canonicalize()?;
        guard(!data.starts_with(&project), "VAULT_INSIDE_PROJECT")?;
        let project_str = project
            .to_str()
            .ok_or(Error::Guard("PROJECT_PATH_UNREPRESENTABLE"))?;
        let vault = data.join(core::digest(project_str.as_bytes()));
        mkdir(&vault)?;
        let lock_path = vault.join("writer.lock");
        regular_or_missing(&lock_path, "INVALID_LOCK_FILE")?;
        let lock = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(lock_path)?;
        lock.try_lock().map_err(|_| Error::Guard("PROJECT_BUSY"))?;
        let db_path = vault.join("project.sqlite");
        regular_or_missing(&db_path, "INVALID_DB_FILE")?;
        for side in [
            "project.sqlite-wal",
            "project.sqlite-shm",
            "project.sqlite-journal",
        ] {
            regular_or_missing(&vault.join(side), "INVALID_DB_SIDEFILE")?;
        }
        let mut conn = Connection::open(&db_path)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        conn.execute_batch(
            "PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;",
        )?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        guard((0..=8).contains(&version), "NEWER_DATABASE")?;
        let cap = prefer_fts
            && conn
                .execute_batch(
                    "CREATE VIRTUAL TABLE temp.fts_probe USING fts5(t);DROP TABLE temp.fts_probe;",
                )
                .is_ok();
        let identity = if version < 8 {
            if version > 0 {
                let backup = vault.join(format!("pre-v{version}-{}.sqlite", uid(&conn)?));
                conn.backup(rusqlite::MAIN_DB, backup, None)?;
            }
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            if version < 1 {
                tx.execute_batch(include_str!("migration1.sql"))?;
            }
            if version < 2 {
                tx.execute_batch(include_str!("migration2.sql"))?;
            }
            if version < 3 {
                tx.execute_batch(include_str!("migration3.sql"))?;
            }
            if version < 4 {
                tx.execute_batch(include_str!("migration4.sql"))?;
            }
            if version < 5 {
                tx.execute_batch(include_str!("migration5.sql"))?;
            }
            if version < 6 {
                tx.execute_batch(include_str!("migration6.sql"))?;
            }
            if version < 7 {
                tx.execute_batch(include_str!("migration7.sql"))?;
            }
            tx.execute_batch(include_str!("migration8.sql"))?;
            let identity = identity::check(&tx, &project)?;
            tx.pragma_update(None, "user_version", 8)?;
            let check: String = tx.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
            guard(check == "ok", "MIGRATION_INTEGRITY")?;
            guard(
                !tx.prepare("PRAGMA foreign_key_check")?.exists([])?,
                "MIGRATION_FOREIGN_KEYS",
            )?;
            tx.commit()?;
            identity
        } else {
            identity::check(&conn, &project)?
        };
        let indexed: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='ref_fts')",
            [],
            |r| r.get(0),
        )?;
        if cap && !indexed {
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            tx.execute_batch(include_str!("fts.sql"))?;
            tx.execute_batch(
                "INSERT INTO ref_fts(rowid,task,summary) SELECT id,task,summary FROM refs;",
            )?;
            tx.commit()?
        }
        for name in ["blobs", "runs", "recovery"] {
            mkdir(&vault.join(name))?;
        }
        Ok(Self {
            conn,
            vault,
            project,
            identity,
            fts: cap,
            refs_writable: cap || !indexed,
            _lock: lock,
        })
    }
    pub fn project_id(&self) -> &str {
        &self.identity
    }
    pub fn project_root(&self) -> &Path {
        &self.project
    }
    pub fn fts_available(&self) -> bool {
        self.fts
    }
    pub fn add_session(&mut self, title: &str) -> Result<String> {
        guard(
            !title.trim().is_empty() && title.len() <= 512,
            "INVALID_TITLE",
        )?;
        let id = uid(&self.conn)?;
        self.conn.execute(
            "INSERT INTO sessions VALUES(?1,?2,?3)",
            params![id, title, now()],
        )?;
        Ok(id)
    }
    pub fn sessions(&self) -> Result<Vec<Session>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id,title,created FROM sessions ORDER BY created,rowid")?;
        Ok(stmt
            .query_map([], |r| {
                Ok(Session {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    created: r.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?)
    }
    pub fn append_message(&mut self, session: &str, role: &str, text: &str) -> Result<()> {
        Self::append_message_on(&self.conn, session, role, text)
    }
    fn append_message_on(conn: &Connection, session: &str, role: &str, text: &str) -> Result<()> {
        guard(
            matches!(role, "user" | "assistant" | "system")
                && !text.trim().is_empty()
                && text.len() <= 262144,
            "INVALID_MESSAGE",
        )?;
        conn.execute(
            "INSERT INTO messages(session_id,role,text,created) VALUES(?1,?2,?3,?4)",
            params![session, role, text, now()],
        )?;
        Ok(())
    }
    pub fn messages(&self, session: &str) -> Result<Vec<Message>> {
        Self::messages_on(&self.conn, session)
    }
    fn messages_on(conn: &Connection, session: &str) -> Result<Vec<Message>> {
        let mut s = conn.prepare(
            "SELECT seq,role,text,created FROM messages WHERE session_id=?1 ORDER BY seq",
        )?;
        Ok(s.query_map([session], |r| {
            Ok(Message {
                seq: r.get(0)?,
                role: r.get(1)?,
                text: r.get(2)?,
                created: r.get(3)?,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?)
    }
    pub fn create_run(
        &mut self,
        session: &str,
        mode: Mode,
        profile: Profile,
        input_hash: &str,
        config: &Value,
    ) -> Result<String> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let id = Self::insert_run(&tx, session, mode, profile, input_hash, config)?;
        tx.commit()?;
        Ok(id)
    }
    fn insert_run(
        tx: &Connection,
        session: &str,
        mode: Mode,
        profile: Profile,
        input_hash: &str,
        config: &Value,
    ) -> Result<String> {
        checked_hash(input_hash)?;
        guard(
            config.is_object() && config.to_string().len() <= 65536,
            "INVALID_CONFIG",
        )?;
        let limits = read_limits(config)?;
        let budget = profile.budget();
        let cap = limits.calls.unwrap_or(budget.calls).min(budget.calls);
        let id = uid(tx)?;
        let seconds = limits.minutes.unwrap_or(budget.minutes).min(budget.minutes) * 60;
        guard(
            limits.final_seconds.is_none_or(|v| v > 0 && v <= seconds),
            "INVALID_FINAL_SECONDS",
        )?;
        let deadline = now() + i64::from(seconds);
        tx.execute("INSERT INTO runs(id,phase,state,input_hash,cfg,cap,created_at,session_id,mode,profile,deadline) VALUES(?1,'preflight','running',?2,?3,?4,?5,?6,?7,?8,?9)",params![id,input_hash,config.to_string(),cap,timestamp(tx)?,session,mode.as_str(),profile.as_str(),deadline])?;
        add_event(tx, &id, "start", "running", &json!({}))?;
        Ok(id)
    }
    pub fn run(&self, id: &str) -> Result<Run> {
        read_run(&self.conn, id)
    }
    pub fn runs(&self, session: &str) -> Result<Vec<Run>> {
        let mut s = self
            .conn
            .prepare("SELECT id FROM runs WHERE session_id=?1 ORDER BY created_at,id")?;
        let ids = s
            .query_map([session], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        ids.into_iter().map(|id| self.run(&id)).collect()
    }
    /// Wall-clock budget remaining for a new worker operation; reports may still be finalized
    /// from existing evidence after exhaustion. The caller must pass the bound to the worker.
    pub fn work_time_remaining(&self, id: &str) -> Result<Duration> {
        let r = self.run(id)?;
        remaining(&self.conn, &r, r.phase, false)
    }
    /// Full-size baseline captures outside the final phase still respect the reserve.
    pub fn final_capture_time_remaining(&self, id: &str) -> Result<Duration> {
        let r = self.run(id)?;
        remaining(&self.conn, &r, r.phase, true)
    }
    pub fn transition(&mut self, id: &str, next: Phase) -> Result<()> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let r = read_run(&tx, id)?;
        guard(
            r.state == RunState::Running && core::permits_transition(r.mode, r.phase, next),
            "INVALID_PHASE_TRANSITION",
        )?;
        if !matches!(next, Phase::Decide | Phase::Finalize | Phase::Report) {
            remaining(&tx, &r, next, true)?;
        }
        tx.execute(
            "UPDATE runs SET phase=?1 WHERE id=?2",
            params![next.as_str(), id],
        )?;
        let k = uid(&tx)?;
        add_event(&tx, id, &k, "phase", &json!({"from":r.phase,"to":next}))?;
        tx.commit()?;
        Ok(())
    }
    pub fn events(&self, id: &str) -> Result<Vec<Event>> {
        let mut s = self
            .conn
            .prepare("SELECT seq,op_key,kind,ts,data FROM events WHERE run_id=?1 ORDER BY seq")?;
        let rows = s.query_map([id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get::<_, String>(4)?,
            ))
        })?;
        rows.map(|row| {
            let (seq, op_key, kind, timestamp, d) = row?;
            Ok(Event {
                seq,
                op_key,
                kind,
                timestamp,
                data: serde_json::from_str(&d)?,
            })
        })
        .collect()
    }
    pub fn set_state(
        &mut self,
        id: &str,
        state: RunState,
        verdict: Option<Verdict>,
        reason: &str,
    ) -> Result<()> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let r = read_run(&tx, id)?;
        guard(r.state.permits(state), "INVALID_STATE_TRANSITION")?;
        guard(reason.len() <= 2048, "INVALID_REASON")?;
        guard(
            match state {
                RunState::Failed => verdict == Some(Verdict::Error),
                RunState::Completed => {
                    matches!(verdict, Some(Verdict::Info | Verdict::Open | Verdict::Fail))
                }
                _ => verdict.is_none(),
            },
            "UNSUPPORTED_VERDICT",
        )?;
        if verdict == Some(Verdict::Info) {
            guard(
                matches!(r.mode, Mode::Research | Mode::Critique),
                "UNSUPPORTED_INFO",
            )?;
        }
        tx.execute(
            "UPDATE runs SET state=?1,verdict=?2 WHERE id=?3",
            params![state.as_str(), verdict.map(|v| v.as_str()), id],
        )?;
        let k = uid(&tx)?;
        add_event(
            &tx,
            id,
            &k,
            "state",
            &json!({"state":state,"reason":reason}),
        )?;
        tx.commit()?;
        Ok(())
    }
    pub fn reserve(&mut self, id: &str, key: &str, input_hash: &str) -> Result<Reservation> {
        self.reserve_bounded(id, key, input_hash, CallBounds::default())
    }
    pub fn reserved_usage(&self, id: &str) -> Result<ReservedUsage> {
        self.run(id)?;
        resource_totals(&self.conn, id, CallBounds::default())
    }
    pub fn reserve_bounded(
        &mut self,
        id: &str,
        key: &str,
        input_hash: &str,
        bounds: CallBounds,
    ) -> Result<Reservation> {
        self.guard_unpurged(id)?;
        checked_id(key)?;
        checked_hash(input_hash)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing = tx
            .query_row(
                "SELECT input_hash,output,output_hash FROM operation WHERE run_id=?1 AND op_key=?2",
                params![id, key],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, Option<String>>(1)?,
                        r.get::<_, Option<String>>(2)?,
                    ))
                },
            )
            .optional()?;
        if let Some((hash, out, dig)) = existing {
            guard(hash == input_hash, "OP_KEY_INPUT_CONFLICT")?;
            return match out {
                None => Ok(Reservation::Uncertain),
                Some(s) => {
                    guard(
                        dig.as_deref() == Some(&core::digest(s.as_bytes())),
                        "CHECKPOINT_CORRUPT",
                    )?;
                    Ok(Reservation::Completed(serde_json::from_str(&s)?))
                }
            };
        }
        let r = read_run(&tx, id)?;
        guard(r.spent < r.cap, "CALL_LIMIT")?;
        let limits = read_limits(&r.config)?;
        let totals = resource_totals(&tx, id, bounds)?;
        bounded_remaining(
            limits.tokens,
            totals.tokens,
            bounds.tokens,
            "TOKEN_LIMIT_OR_UNENFORCEABLE",
        )?;
        bounded_remaining(
            limits.cost_micros,
            totals.cost_micros,
            bounds.cost_micros,
            "COST_LIMIT_OR_UNENFORCEABLE",
        )?;
        bounded_remaining(
            limits.turns.map(u64::from),
            totals.turns,
            bounds.turns.map(u64::from),
            "TURN_LIMIT_OR_UNENFORCEABLE",
        )?;
        // Repairs can trigger fresh arena calls during Capture. Only Critique
        // invokes the final reference review. Keep legacy one/two-call runs usable.
        if r.cap >= 3
            && matches!(r.mode, Mode::Create | Mode::Redesign)
            && r.phase != Phase::Critique
        {
            guard(r.spent < r.cap - 1, "FINAL_VERIFICATION_RESERVE")?;
        }
        let cutoff = now() + final_reserve(r.mode, r.phase, limits);
        let updated=tx.execute("UPDATE runs SET spent=spent+1 WHERE id=?1 AND state='running' AND spent<cap AND deadline>?2",params![id,cutoff])?;
        guard(updated == 1, "BUDGET_OR_STATE_LIMIT")?;
        tx.execute(
            "INSERT INTO operation(run_id,op_key,input_hash,turns_upper,tokens_upper,cost_upper) VALUES(?1,?2,?3,?4,?5,?6)",
            params![id, key, input_hash,bounds.turns,bounds.tokens.map(|v|v as i64),bounds.cost_micros.map(|v|v as i64)],
        )?;
        add_event(&tx, id, key, "reserved", &json!({"input_hash":input_hash}))?;
        tx.commit()?;
        Ok(Reservation::Granted)
    }
    pub fn complete_operation(&mut self, id: &str, key: &str, output: &Value) -> Result<()> {
        self.guard_unpurged(id)?;
        let s = output.to_string();
        guard(s.len() <= 1048576, "OP_OUTPUT_TOO_LARGE")?;
        let h = core::digest(s.as_bytes());
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let n=tx.execute("UPDATE operation SET output=?1,output_hash=?2 WHERE run_id=?3 AND op_key=?4 AND output IS NULL",params![s,h,id,key])?;
        if n == 0 {
            let old: Option<String> = tx.query_row(
                "SELECT output_hash FROM operation WHERE run_id=?1 AND op_key=?2",
                params![id, key],
                |r| r.get(0),
            )?;
            guard(old.as_deref() == Some(h.as_str()), "OP_RESULT_CONFLICT")?;
        } else {
            add_event(&tx, id, key, "completed", &json!({"output_hash":h}))?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn resume(&mut self, id: &str, expected_hash: &str) -> Result<String> {
        self.guard_unpurged(id)?;
        let r = self.run(id)?;
        guard(r.input_hash == expected_hash, "INPUT_CHANGED")?;
        if r.state == RunState::Paused {
            self.set_state(id, RunState::Running, None, "resume")?;
            return Ok(id.into());
        }
        guard(
            r.state == RunState::Completed && r.verdict == Some(Verdict::Open),
            "NOT_RESUMABLE",
        )?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let child = uid(&tx)?;
        // One linked continuation per parent: callers may not fork the same remaining budget twice.
        let exists: Option<String> = tx
            .query_row("SELECT id FROM runs WHERE parent_run=?1", [id], |s| {
                s.get(0)
            })
            .optional()?;
        if let Some(v) = exists {
            return Ok(v);
        }
        tx.execute("INSERT INTO runs(id,phase,state,input_hash,cfg,spent,cap,created_at,session_id,mode,profile,parent_run,deadline) SELECT ?1,'preflight','running',input_hash,cfg,spent,cap,?2,session_id,mode,profile,id,deadline FROM runs WHERE id=?3",params![child,timestamp(&tx)?,id])?;
        tx.execute("INSERT INTO operation(run_id,op_key,input_hash,output,output_hash,turns_upper,tokens_upper,cost_upper) SELECT ?1,op_key,input_hash,output,output_hash,turns_upper,tokens_upper,cost_upper FROM operation WHERE run_id=?2",params![child,id])?;
        add_event(&tx, &child, "resume", "linked", &json!({"parent":id}))?;
        tx.commit()?;
        Ok(child)
    }
    pub fn put_artifact(
        &mut self,
        run: &str,
        id: &str,
        media: &str,
        bytes: &[u8],
    ) -> Result<String> {
        self.guard_unpurged(run)?;
        checked_id(id)?;
        guard(!media.is_empty() && media.len() <= 128, "INVALID_MEDIA")?;
        guard(bytes.len() <= 64 * 1024 * 1024, "ARTIFACT_TOO_LARGE")?;
        let h = self.write_blob(bytes)?;
        let e=self.conn.execute("INSERT INTO artifacts(run_id,id,digest,media,bytes) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(run_id,id) DO NOTHING",params![run,id,h,media,bytes.len() as i64])?;
        if e == 0 {
            let old: (String, String, i64) = self.conn.query_row(
                "SELECT digest,media,bytes FROM artifacts WHERE run_id=?1 AND id=?2",
                params![run, id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
            guard(
                old == (h.clone(), media.to_owned(), bytes.len() as i64),
                "ARTIFACT_ID_CONFLICT",
            )?
        }
        Ok(h)
    }
    fn write_blob(&self, bytes: &[u8]) -> Result<String> {
        let hash = core::digest(bytes);
        let dir = self.vault.join("blobs");
        let p = dir.join(&hash);
        if p.exists() {
            guard(self.read_blob(&hash)? == bytes, "CORRUPT_BLOB")?;
            return Ok(hash);
        }
        let mut tmp = NamedTempFile::new_in(&dir)?;
        tmp.write_all(bytes)?;
        tmp.as_file().sync_all()?;
        tmp.persist_noclobber(&p).map_err(|e| e.error)?;
        sync_dir(&dir)?;
        Ok(hash)
    }
    pub fn read_blob(&self, hash: &str) -> Result<Vec<u8>> {
        self.read_blob_limited(hash, 64 * 1024 * 1024)
    }
    fn read_blob_limited(&self, hash: &str, limit: u64) -> Result<Vec<u8>> {
        checked_hash(hash)?;
        let p = self.vault.join("blobs").join(hash);
        guard(std::fs::symlink_metadata(&p)?.is_file(), "NOT_REGULAR_BLOB")?;
        let mut data = Vec::new();
        File::open(p)?.take(limit + 1).read_to_end(&mut data)?;
        guard(
            data.len() as u64 <= limit && core::digest(&data) == hash,
            "CORRUPT_BLOB",
        )?;
        Ok(data)
    }
    pub fn artifact(&self, run: &str, id: &str) -> Result<Vec<u8>> {
        let h: String = self.conn.query_row(
            "SELECT digest FROM artifacts WHERE run_id=?1 AND id=?2",
            params![run, id],
            |r| r.get(0),
        )?;
        self.read_blob(&h)
    }
}
fn read_limits(v: &Value) -> Result<core::Limits> {
    Ok(v.get("limits")
        .cloned()
        .map(serde_json::from_value)
        .transpose()?
        .unwrap_or_default())
}
fn read_run(conn: &Connection, id: &str) -> Result<Run> {
    let (session,mode,profile,phase,state,input_hash,cfg,spent,cap,verdict,created,parent_run)=conn.query_row("SELECT session_id,mode,profile,phase,state,input_hash,cfg,spent,cap,verdict,created_at,parent_run FROM runs WHERE id=?1",[id],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,String>(4)?,r.get(5)?,r.get::<_,String>(6)?,r.get(7)?,r.get(8)?,r.get::<_,Option<String>>(9)?,r.get(10)?,r.get(11)?)))?;
    Ok(Run {
        id: id.into(),
        session_id: session,
        mode: mode.parse().map_err(Error::Invalid)?,
        profile: profile.parse().map_err(Error::Invalid)?,
        phase: phase.parse().map_err(Error::Invalid)?,
        state: state.parse().map_err(Error::Invalid)?,
        input_hash,
        config: serde_json::from_str(&cfg)?,
        spent,
        cap,
        verdict: verdict
            .as_deref()
            .map(Verdict::from_str)
            .transpose()
            .map_err(Error::Invalid)?,
        created,
        parent_run,
    })
}
fn sync_dir(p: &Path) -> Result<()> {
    #[cfg(unix)]
    File::open(p)?.sync_all()?;
    #[cfg(not(unix))]
    let _ = p;
    Ok(())
}
#[cfg(test)]
mod fault_tests {
    use super::*;
    #[test]
    fn sqlite_full_leaves_state_consistent_and_uncertain_call_charged() {
        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("site");
        std::fs::create_dir(&target).unwrap();
        let mut s = Store::open(&tmp.path().join("vaults"), &target).unwrap();
        let session = s.add_session("Sessione").unwrap();
        let id = s
            .create_run(
                &session,
                Mode::Create,
                Profile::Fast,
                &core::digest(b""),
                &json!({}),
            )
            .unwrap();
        s.reserve(&id, "call", &core::digest(b"")).unwrap();
        let pages: i64 = s
            .conn
            .query_row("PRAGMA page_count", [], |r| r.get(0))
            .unwrap();
        s.conn.pragma_update(None, "max_page_count", pages).unwrap();
        let e = s
            .complete_operation(&id, "call", &Value::String("x".repeat(900000)))
            .unwrap_err();
        assert!(
            matches!(e,Error::Sql(rusqlite::Error::SqliteFailure(ref x,_)) if x.code==rusqlite::ErrorCode::DiskFull)
        );
        assert_eq!(
            s.reserve(&id, "call", &core::digest(b"")).unwrap(),
            Reservation::Uncertain
        );
        assert_eq!(s.run(&id).unwrap().spent, 1);
        assert!(!s.events(&id).unwrap().iter().any(|e| e.kind == "completed"));
    }
}
