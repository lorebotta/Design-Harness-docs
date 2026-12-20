use crate::{Result, digest, good_id};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Evidence references issued by the coordinator after verifying contents and ownership.
/// Reviewer receives aliases such as left-0, never paths, authors, or internal identifiers.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Exhib {
    pub id: String,
    pub snapshot: String,
    pub kind: String,
    pub sha256: String,
    pub viewport: [u32; 2],
    pub state: String,
    pub route: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entrant {
    pub id: String,
    pub snapshot: String,
    pub evidence: Vec<Exhib>,
    pub checked_primary: u32,
    pub risks: u32,
    pub complexity: u32,
    pub blockers: u32,
}
#[derive(Clone, Debug, Serialize)]
pub struct ExhibitAlias {
    pub alias: String,
    pub kind: String,
    pub viewport: [u32; 2],
    pub state: String,
    pub route: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct PairView {
    pub pair: String,
    pub left: Vec<ExhibitAlias>,
    pub right: Vec<ExhibitAlias>,
}
#[derive(Clone, Debug)]
pub struct Pair {
    pub public: PairView,
    pub left: String,
    pub right: String,
    pub aliases: BTreeMap<String, String>,
    // Private mapping. Snapshot/digest and source identifiers never enter the blind prompt.
    exhibits: BTreeMap<String, Exhib>,
}
fn hash_ok(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
impl Entrant {
    fn check(&self) -> Result<()> {
        if !good_id(&self.id) || !good_id(&self.snapshot) || self.evidence.len() > 64 {
            return Err("INVALID_ENTRANT".into());
        }
        let mut seen = BTreeSet::new();
        let mut surfaces = BTreeSet::new();
        for e in &self.evidence {
            if e.snapshot != self.snapshot
                || !good_id(&e.id)
                || !seen.insert(e.id.as_str())
                || (e.kind == "screenshot" && !surfaces.insert((&e.route, &e.state, e.viewport)))
                || !hash_ok(&e.sha256)
                || !["screenshot", "interaction_trace"].contains(&e.kind.as_str())
                || e.viewport.contains(&0)
                || e.state.is_empty()
                || !e.route.starts_with('/')
                || e.route.contains('?')
            {
                return Err("EVIDENCE_UNBOUND".into());
            }
        }
        if !self.evidence.iter().any(|e| e.kind == "screenshot") {
            return Err("NO_SCREENSHOT".into());
        }
        Ok(())
    }
}
/// Runtime must supply an unguessable per-run nonce and launch each review with a fresh provider session.
pub fn blind_pair(a: &Entrant, b: &Entrant, nonce: &str, reverse: bool) -> Result<Pair> {
    a.check()?;
    b.check()?;
    if a.id == b.id || a.snapshot == b.snapshot || nonce.len() < 16 {
        return Err("INVALID_PAIR".into());
    }
    let a_ids: BTreeSet<_> = a.evidence.iter().map(|e| e.id.as_str()).collect();
    if b.evidence.iter().any(|e| a_ids.contains(e.id.as_str())) {
        return Err("OVERLAPPING_EVIDENCE".into());
    }
    let img = |x: &Entrant| {
        let mut ks = x
            .evidence
            .iter()
            .filter(|e| e.kind == "screenshot")
            .map(|e| {
                (
                    e.viewport,
                    e.state.clone(),
                    e.route.clone(),
                    e.sha256.clone(),
                )
            })
            .collect::<Vec<_>>();
        ks.sort();
        ks
    };
    let ia = img(a);
    let ib = img(b);
    if ia
        .iter()
        .map(|(v, s, r, _)| (v, s, r))
        .ne(ib.iter().map(|(v, s, r, _)| (v, s, r)))
    {
        return Err("INCOMPARABLE_VIEWPORT_OR_STATE".into());
    }
    if ia == ib {
        return Err("DUPLICATE_RENDER".into());
    }
    let (first, second) = if a.id <= b.id { (a, b) } else { (b, a) };
    let hash = digest(format!("{nonce}\0{}\0{}", first.id, second.id).as_bytes());
    let (left, right) = if ((hash.as_bytes()[0] & 1) == 0) ^ reverse {
        (first, second)
    } else {
        (second, first)
    };
    let mut aliases = BTreeMap::new();
    let mut exhibits = BTreeMap::new();
    let mut list = |e: &Entrant, side: &str| {
        let mut es = e.evidence.clone();
        es.sort_by(|x, y| {
            (&x.kind, &x.state, &x.route, x.viewport)
                .cmp(&(&y.kind, &y.state, &y.route, y.viewport))
        });
        es.iter()
            .enumerate()
            .map(|(i, ex)| {
                let alias = format!("{side}-{i}");
                aliases.insert(alias.clone(), ex.id.clone());
                exhibits.insert(alias.clone(), ex.clone());
                ExhibitAlias {
                    alias,
                    kind: ex.kind.clone(),
                    viewport: ex.viewport,
                    state: ex.state.clone(),
                    route: ex.route.clone(),
                }
            })
            .collect()
    };
    Ok(Pair {
        public: PairView {
            pair: format!("p-{}-{}", &hash[..12], if reverse { 2 } else { 1 }),
            left: list(left, "left"),
            right: list(right, "right"),
        },
        left: left.id.clone(),
        right: right.id.clone(),
        aliases,
        exhibits,
    })
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Choice {
    Left,
    Right,
    Tie,
    Neither,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Vote {
    pub pair: String,
    pub choice: Choice,
    pub criterion: String,
    pub proof: Vec<String>,
    pub risk: String,
    pub confidence: String,
}
#[derive(Clone, Debug)]
pub struct Reviewed {
    pub left: String,
    pub right: String,
    pub result: Choice,
    pub evidence_ids: Vec<String>,
}
impl Pair {
    pub fn validate_vote(&self, v: Vote) -> Result<Reviewed> {
        if v.pair != self.public.pair
            || v.criterion.trim().is_empty()
            || v.criterion.len() > 1200
            || v.risk.len() > 1200
            || !["low", "medium", "high"].contains(&v.confidence.as_str())
            || v.proof.len() > 48
            || !["left-", "right-"]
                .iter()
                .all(|s| v.proof.iter().any(|p| p.starts_with(s)))
        {
            return Err("VOTE_WITHOUT_PAIRED_PROOF".into());
        }
        let mut evidence_ids = vec![];
        for k in &v.proof {
            evidence_ids.push(self.aliases.get(k).ok_or("UNKNOWN_PROOF")?.clone())
        }
        // The *first screenshot citation on each side* is the designated decisive pair;
        // trace receipts and other screenshots may supply context but cannot rescue unsupported
        // visual preference on that pair. The reviewer describes the observation in criterion.
        // We can verify pixels/surface alignment, not the truth of a qualitative observation.
        if matches!(v.choice, Choice::Left | Choice::Right) {
            let anchor = |side: &str| {
                v.proof
                    .iter()
                    .filter(|id| id.starts_with(side))
                    .filter_map(|id| self.exhibits.get(id))
                    .find(|e| e.kind == "screenshot")
            };
            let (l, r) = anchor("left-")
                .zip(anchor("right-"))
                .ok_or("VISUAL_PREFERENCE_NO_IMAGE_PAIR")?;
            if l.viewport != r.viewport || l.route != r.route || l.state != r.state {
                return Err("VISUAL_PREFERENCE_MISALIGNED_IMAGES".into());
            }
            if l.sha256 == r.sha256 {
                return Err("VISUAL_PREFERENCE_IDENTICAL_IMAGES".into());
            }
        }
        Ok(Reviewed {
            left: self.left.clone(),
            right: self.right.clone(),
            result: v.choice,
            evidence_ids,
        })
    }
}
#[derive(Clone, Debug, Serialize)]
pub struct ArenaResult {
    pub winner: Option<String>,
    pub reason: String,
    pub ambiguous: bool,
    pub rejected: Vec<String>,
    pub proof: Vec<String>,
}
fn technical<'a>(a: &'a Entrant, b: &'a Entrant) -> &'a Entrant {
    if (
        a.blockers,
        std::cmp::Reverse(a.checked_primary),
        a.risks,
        a.complexity,
        &a.id,
    ) <= (
        b.blockers,
        std::cmp::Reverse(b.checked_primary),
        b.risks,
        b.complexity,
        &b.id,
    ) {
        a
    } else {
        b
    }
}
/// A response is trusted only after validated, bound to this pair, and confirmed by a separate session.
/// Callers store ledger entries at each invocation. Never convert provider availability into a design win.
pub fn select<F>(entrants: &[Entrant], nonce: &str, mut judge: F) -> Result<ArenaResult>
where
    F: FnMut(&Pair) -> Result<(String, Vote)>,
{
    if !(2..=4).contains(&entrants.len()) {
        return Err("ARENA_REQUIRES_2_TO_4".into());
    }
    let by: BTreeMap<_, _> = entrants.iter().map(|e| (e.id.clone(), e)).collect();
    if by.len() != entrants.len() {
        return Err("DUPLICATE_ENTRANT".into());
    }
    let mut rejected = BTreeSet::<String>::new();
    let mut proof = vec![];
    let mut session_ids = BTreeSet::new();
    let mut ambiguous = false;
    let mut compare = |a: &Entrant, b: &Entrant, reverse: bool| -> Result<Reviewed> {
        let p = blind_pair(a, b, nonce, reverse)?;
        let (session, vote) = judge(&p)?;
        if !good_id(&session) || !session_ids.insert(session) {
            return Err("REVIEW_CONTEXT_REUSED".into());
        }
        let r = p.validate_vote(vote)?;
        proof.extend(r.evidence_ids.iter().cloned());
        Ok(r)
    };
    let winner_id = |r: &Reviewed| match r.result {
        Choice::Left => Some(r.left.clone()),
        Choice::Right => Some(r.right.clone()),
        _ => None,
    };
    let mut candidates = by.values().copied().collect::<Vec<_>>();
    for e in &candidates {
        e.check()?;
        if e.blockers > 0 {
            rejected.insert(e.id.clone());
        }
    }
    candidates.retain(|e| e.blockers == 0);
    let mut final_pair: Option<(&Entrant, &Entrant, Reviewed)> = None;
    if candidates.len() == 4 {
        let mut finalists = vec![];
        for pair in candidates.chunks(2) {
            let (a, b) = (pair[0], pair[1]);
            let r = compare(a, b, false)?;
            match r.result {
                Choice::Neither => {
                    rejected.extend([a.id.clone(), b.id.clone()]);
                }
                Choice::Tie => {
                    ambiguous = true;
                    finalists.push(technical(a, b));
                }
                _ => finalists.push(by[&winner_id(&r).unwrap()]),
            }
        }
        candidates = finalists;
    }
    if candidates.len() == 2 {
        let (a, b) = (candidates[0], candidates[1]);
        let r = compare(a, b, false)?;
        final_pair = Some((a, b, r));
    }
    if candidates.len() == 3 {
        let mut votes = vec![];
        for (a, b) in [(0, 1), (0, 2), (1, 2)] {
            let r = compare(candidates[a], candidates[b], false)?;
            if r.result == Choice::Neither {
                rejected.extend([r.left.clone(), r.right.clone()]);
            }
            votes.push(r);
        }
        candidates.retain(|e| !rejected.contains(&e.id));
        let mut points: BTreeMap<String, u32> = BTreeMap::new();
        for c in &candidates {
            points.insert(c.id.clone(), 0);
        }
        for v in &votes {
            if rejected.contains(&v.left) || rejected.contains(&v.right) {
                continue;
            }
            match v.result {
                Choice::Left => *points.get_mut(&v.left).unwrap() += 2,
                Choice::Right => *points.get_mut(&v.right).unwrap() += 2,
                Choice::Tie => {
                    *points.get_mut(&v.left).unwrap() += 1;
                    *points.get_mut(&v.right).unwrap() += 1;
                }
                Choice::Neither => {}
            }
        }
        candidates.sort_by(|a, b| {
            points[&b.id]
                .cmp(&points[&a.id])
                .then_with(|| b.checked_primary.cmp(&a.checked_primary))
                .then_with(|| a.risks.cmp(&b.risks))
                .then_with(|| a.complexity.cmp(&b.complexity))
                .then_with(|| a.id.cmp(&b.id))
        });
        if candidates.len() >= 2 {
            let (a, b) = (candidates[0], candidates[1]);
            if points[&a.id] == points[&b.id] {
                ambiguous = true;
            }
            let r = votes
                .into_iter()
                .find(|r| {
                    (r.left == a.id && r.right == b.id) || (r.left == b.id && r.right == a.id)
                })
                .ok_or("MISSING_PAIR")?;
            final_pair = Some((a, b, r));
        }
    }
    let (win, reason) = if let Some((a, b, first)) = final_pair {
        let second = compare(a, b, true)?;
        if first.result == Choice::Neither || second.result == Choice::Neither {
            rejected.extend([a.id.clone(), b.id.clone()]);
            (None, "neither_qualified")
        } else if winner_id(&first).is_some() && winner_id(&first) == winner_id(&second) {
            (winner_id(&first), "independent_reverse_agreement")
        } else {
            ambiguous = true;
            (
                Some(technical(a, b).id.clone()),
                "position_or_tie_use_verified_requirements_risk_simplicity",
            )
        }
    } else if candidates.len() == 1 {
        (
            Some(candidates[0].id.clone()),
            "only_non_rejected_candidate",
        )
    } else {
        (None, "no_qualifying_candidate")
    };
    proof.sort();
    proof.dedup();
    Ok(ArenaResult {
        winner: win,
        reason: reason.into(),
        ambiguous,
        rejected: rejected.into_iter().collect(),
        proof,
    })
}
