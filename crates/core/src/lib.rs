//! Deterministic decisions. No filesystem, clocks, processes, model calls or sockets.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};

/// One language for everything a person reads, decided once when the program starts.
static ENGLISH: AtomicBool = AtomicBool::new(false);
pub fn speak_english(yes: bool) {
    ENGLISH.store(yes, Ordering::Relaxed);
}
pub fn english() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}
/// The two versions stay side by side, so neither can be forgotten.
pub fn tr<'a>(italian: &'a str, in_english: &'a str) -> &'a str {
    if english() { in_english } else { italian }
}

macro_rules! names {
  ($name:ident { $($item:ident => $value:literal),+ $(,)? }) => {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
    pub enum $name { $( #[serde(rename=$value)] $item ),+ }
    impl $name { pub const fn as_str(self)->&'static str { match self {$(Self::$item=>$value),+} }}
    impl std::fmt::Display for $name {fn fmt(&self,f:&mut std::fmt::Formatter<'_>)->std::fmt::Result{f.write_str(self.as_str())}}
    impl std::str::FromStr for $name {type Err=String;fn from_str(s:&str)->Result<Self,Self::Err>{match s {$($value=>Ok(Self::$item),)+ _=>Err(format!("invalid {}: {s}",stringify!($name)))}}}
  }
}
names!(Mode { Create=>"create", Redesign=>"redesign", Research=>"research", Critique=>"critique", Verify=>"verify" });
names!(Profile {Fast=>"fast",Studio=>"studio",Flagship=>"flagship"});
names!(Phase {Preflight=>"preflight", Brief=>"brief", Research=>"research", Concepts=>"concepts", Prototypes=>"prototypes", Arena=>"arena", Implement=>"implement", Capture=>"capture", Critique=>"critique", Decide=>"decide", Repair=>"repair", Restructure=>"restructure", Pivot=>"pivot", Restore=>"restore", Finalize=>"finalize", Report=>"report"});
names!(RunState {Pending=>"pending",Running=>"running",Paused=>"paused",Completed=>"completed",Failed=>"failed",Cancelled=>"cancelled"});
names!(Verdict {Info=>"INFO",Pass=>"PASS",Fail=>"FAIL",Error=>"ERROR",Open=>"OPEN"});
impl Verdict {
    pub const fn exit_code(self) -> i32 {
        match self {
            Self::Info | Self::Pass => 0,
            Self::Fail => 1,
            Self::Error => 2,
            Self::Open => 3,
        }
    }
}
impl RunState {
    pub fn permits(self, next: Self) -> bool {
        use RunState::*;
        matches!(
            (self, next),
            (Pending, Running | Cancelled | Failed)
                | (Running, Paused | Completed | Failed | Cancelled)
                | (Paused, Running | Cancelled | Failed)
        )
    }
}
pub fn permits_transition(mode: Mode, from: Phase, to: Phase) -> bool {
    use Phase::*;
    match mode {
        Mode::Create | Mode::Redesign => matches!(
            (from, to),
            (Preflight, Brief)
                | (Brief, Research)
                | (Research, Concepts)
                | (Concepts, Prototypes)
                | (Prototypes, Arena)
                | (Arena, Implement)
                | (Implement | Repair | Restructure | Restore, Capture)
                | (Capture, Critique)
                | (Critique, Decide)
                | (Decide, Finalize | Repair | Restructure | Pivot | Restore)
                | (Pivot, Concepts | Arena)
                | (Finalize, Report)
        ),
        Mode::Research => matches!(
            (from, to),
            (Preflight, Brief) | (Brief, Research) | (Research, Report)
        ),
        Mode::Critique => matches!(
            (from, to),
            (Preflight, Brief) | (Brief, Capture) | (Capture, Critique) | (Critique, Report)
        ),
        Mode::Verify => matches!(
            (from, to),
            (Preflight, Capture) | (Capture, Critique) | (Critique, Decide) | (Decide, Report)
        ),
    }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Budget {
    pub concepts: u32,
    pub prototypes: u32,
    pub revisions: u32,
    pub calls: u32,
    pub minutes: u32,
}
impl Profile {
    pub const fn budget(self) -> Budget {
        let (concepts, prototypes, revisions, calls, minutes) = match self {
            Self::Fast => (2, 2, 2, 12, 15),
            Self::Studio => (5, 3, 4, 26, 45),
            Self::Flagship => (8, 4, 8, 48, 90),
        };
        Budget {
            concepts,
            prototypes,
            revisions,
            calls,
            minutes,
        }
    }
}
/// Hard limits may only lower preset ceilings; true price/currency caps must be enforced upstream.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Limits {
    pub calls: Option<u32>,
    pub turns: Option<u32>,
    pub tokens: Option<u64>,
    pub minutes: Option<u32>,
    /// Part of the existing deadline held for the final capture and critique.
    pub final_seconds: Option<u32>,
    pub cost_micros: Option<u64>,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Usage {
    pub calls: u32,
    pub turns: u32,
    pub tokens: u64,
    pub elapsed_secs: u64,
    pub cost_micros: Option<u64>,
}
impl Limits {
    pub fn allows(
        &self,
        profile: Profile,
        used: Usage,
        new: Usage,
        supports_hard_cost: bool,
    ) -> Result<(), &'static str> {
        let b = profile.budget();
        if used
            .calls
            .checked_add(new.calls)
            .is_none_or(|v| v > self.calls.unwrap_or(b.calls).min(b.calls))
        {
            return Err("CALL_LIMIT");
        }
        if used
            .elapsed_secs
            .checked_add(new.elapsed_secs)
            .is_none_or(|v| v > u64::from(self.minutes.unwrap_or(b.minutes).min(b.minutes)) * 60)
        {
            return Err("TIME_LIMIT");
        }
        if self
            .turns
            .is_some_and(|t| used.turns.checked_add(new.turns).is_none_or(|v| v > t))
        {
            return Err("TURN_LIMIT");
        }
        if self
            .tokens
            .is_some_and(|t| used.tokens.checked_add(new.tokens).is_none_or(|v| v > t))
        {
            return Err("TOKEN_LIMIT");
        }
        if let Some(cap) = self.cost_micros {
            if !supports_hard_cost {
                return Err("UNENFORCEABLE_COST");
            }
            if used
                .cost_micros
                .zip(new.cost_micros)
                .and_then(|(a, b)| a.checked_add(b))
                .is_none_or(|v| v > cap)
            {
                return Err("COST_LIMIT");
            }
        }
        Ok(())
    }
}
pub fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
/// Typed, ordered inputs; prefix lengths prevent aliasing between tuples.
pub fn operation_key(parts: &[&[u8]]) -> String {
    let mut h = Sha256::new();
    h.update(b"design-harness-op-v1\0");
    for b in parts {
        h.update((b.len() as u64).to_be_bytes());
        h.update(b)
    }
    format!("{h:x}", h = h.finalize())
}
pub fn valid_digest(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
}
pub fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Evidence {
    pub run_id: String,
    pub candidate_id: String,
    pub snapshot: String,
    pub artifacts: Vec<String>,
}
impl Evidence {
    pub fn binds(&self, id: &CandidateIdentity) -> bool {
        self.run_id == id.run_id
            && self.candidate_id == id.candidate_id
            && self.snapshot == id.snapshot
            && valid_id(&self.run_id)
            && valid_id(&self.candidate_id)
            && valid_digest(&self.snapshot)
            && !self.artifacts.is_empty()
            && self.artifacts.iter().all(|v| valid_digest(v))
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CandidateIdentity {
    pub run_id: String,
    pub candidate_id: String,
    pub snapshot: String,
}
names!(CheckState{Passed=>"passed",Blocked=>"blocked",Missing=>"missing"});
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Check {
    pub id: String,
    pub result: CheckState,
    pub proof: Option<Evidence>,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DesignGates {
    pub reviewed_sources: Option<Evidence>,
    pub distinct_concepts: u32,
    pub independent_review: Option<Evidence>,
    pub decisive_comparison: Option<Evidence>,
    pub technical_verification: Option<Evidence>,
    pub required_reference: bool,
    pub compared_reference: Option<Evidence>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Assessment {
    pub candidate: CandidateIdentity,
    pub required: BTreeSet<String>,
    pub checks: Vec<Check>,
    pub regressions: Vec<Check>,
    pub gates: DesignGates,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Decision {
    pub verdict: Verdict,
    pub missing: Vec<String>,
    pub blocking: Vec<String>,
}
pub fn assess(mode: Mode, state: RunState, a: &Assessment) -> Decision {
    let mut missing = BTreeSet::new();
    let mut blocking = BTreeSet::new();
    if state == RunState::Failed {
        return Decision {
            verdict: Verdict::Error,
            missing: vec![],
            blocking: vec!["TECHNICAL_ERROR".into()],
        };
    }
    if matches!(mode, Mode::Research | Mode::Critique) && state == RunState::Completed {
        return Decision {
            verdict: Verdict::Info,
            missing: vec![],
            blocking: vec![],
        };
    }
    let mut seen = BTreeSet::new();
    let mut corrupt = false;
    if a.required.is_empty() {
        missing.insert("mandatory-requirements".into());
    }
    for c in &a.checks {
        if !a.required.contains(&c.id) || !valid_id(&c.id) || !seen.insert(c.id.clone()) {
            corrupt = true;
            continue;
        }
        if c.proof.as_ref().is_some_and(|p| !p.binds(&a.candidate)) {
            corrupt = true;
            continue;
        }
        match (&c.result, &c.proof) {
            (CheckState::Blocked, Some(_)) => {
                blocking.insert(c.id.clone());
            }
            (CheckState::Passed, Some(_)) => {}
            _ => {
                missing.insert(c.id.clone());
            }
        }
    }
    for id in a.required.difference(&seen) {
        missing.insert(id.clone());
    }
    for c in &a.regressions {
        if c.proof.as_ref().is_some_and(|p| !p.binds(&a.candidate)) {
            corrupt = true
        } else if c.result == CheckState::Blocked && c.proof.is_some() {
            blocking.insert(c.id.clone());
        } else if c.result != CheckState::Passed || c.proof.is_none() {
            missing.insert(c.id.clone());
        }
    }
    if matches!(mode, Mode::Create | Mode::Redesign) {
        if a.gates.distinct_concepts < 2 {
            missing.insert("distinct-concepts".into());
        }
        for (name, proof, needed) in [
            ("reviewed-sources", &a.gates.reviewed_sources, true),
            ("independent-review", &a.gates.independent_review, true),
            ("decisive-comparison", &a.gates.decisive_comparison, true),
            (
                "technical-verification",
                &a.gates.technical_verification,
                true,
            ),
            (
                "required-reference",
                &a.gates.compared_reference,
                a.gates.required_reference,
            ),
        ] {
            if let Some(p) = proof {
                if !p.binds(&a.candidate) {
                    corrupt = true
                } else if name == "required-reference"
                    && p.artifacts.iter().collect::<BTreeSet<_>>().len() < 2
                {
                    missing.insert(name.into());
                }
            } else if needed {
                missing.insert(name.into());
            }
        }
    }
    if state != RunState::Completed {
        missing.insert("run-not-completed".into());
    }
    let verdict = if corrupt {
        Verdict::Error
    } else if !blocking.is_empty() {
        Verdict::Fail
    } else if !missing.is_empty() {
        Verdict::Open
    } else {
        Verdict::Pass
    };
    Decision {
        verdict,
        missing: missing.into_iter().collect(),
        blocking: blocking.into_iter().collect(),
    }
}
/// Lower ranks win. A prettier alternative cannot outvote a failed mandatory flow.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct CandidateRank {
    pub proven_blockers: u32,
    pub missing_requirements: u32,
    pub regressions: u32,
    pub unverified_preference: bool,
    pub complexity: u32,
    pub stable_id: String,
}
pub fn choose_best(candidates: &[CandidateRank]) -> Option<&CandidateRank> {
    candidates.iter().min()
}
