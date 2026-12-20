use design_harness_core::*;
use std::collections::BTreeSet;
fn exercise() -> Assessment {
    let c = CandidateIdentity {
        run_id: "run".into(),
        candidate_id: "first".into(),
        snapshot: digest(b"snap"),
    };
    let proof = Evidence {
        run_id: c.run_id.clone(),
        candidate_id: c.candidate_id.clone(),
        snapshot: c.snapshot.clone(),
        artifacts: vec![digest(b"flow")],
    };
    Assessment {
        candidate: c,
        required: BTreeSet::from(["P1".into()]),
        checks: vec![Check {
            id: "P1".into(),
            result: CheckState::Passed,
            proof: Some(proof.clone()),
        }],
        regressions: vec![],
        gates: DesignGates {
            reviewed_sources: Some(proof.clone()),
            distinct_concepts: 2,
            independent_review: Some(proof.clone()),
            decisive_comparison: Some(proof.clone()),
            technical_verification: Some(proof),
            ..Default::default()
        },
    }
}
#[test]
fn named_modes_and_exit_codes() {
    for x in ["create", "research", "verify", "redesign", "critique"] {
        assert_eq!(x.parse::<Mode>().unwrap().to_string(), x)
    }
    assert!("apply".parse::<Mode>().is_err());
    assert_eq!(Verdict::Open.exit_code(), 3);
    assert_eq!(Verdict::Fail.exit_code(), 1);
}
#[test]
fn permitted_transitions_follow_request() {
    assert!(permits_transition(
        Mode::Research,
        Phase::Research,
        Phase::Report
    ));
    assert!(!permits_transition(
        Mode::Create,
        Phase::Preflight,
        Phase::Finalize
    ));
    assert!(!permits_transition(
        Mode::Verify,
        Phase::Decide,
        Phase::Repair
    ));
    assert!(permits_transition(
        Mode::Create,
        Phase::Restore,
        Phase::Capture
    ));
    assert!(!RunState::Completed.permits(RunState::Running));
}
#[test]
fn budget_rejects_overflow_and_unknown_price() {
    let l = Limits {
        cost_micros: Some(0),
        ..Default::default()
    };
    assert_eq!(
        l.allows(Profile::Studio, Usage::default(), Usage::default(), false),
        Err("UNENFORCEABLE_COST")
    );
    assert_eq!(
        l.allows(Profile::Studio, Usage::default(), Usage::default(), true),
        Err("COST_LIMIT")
    );
    assert!(
        Limits::default()
            .allows(
                Profile::Fast,
                Usage {
                    calls: u32::MAX,
                    ..Default::default()
                },
                Usage {
                    calls: 1,
                    ..Default::default()
                },
                true
            )
            .is_err()
    );
}
#[test]
fn unambiguous_phase_keys() {
    assert_ne!(operation_key(&[b"ab", b"c"]), operation_key(&[b"a", b"bc"]));
}
#[test]
fn score_requires_coverage() {
    let mut a = exercise();
    assert_eq!(
        assess(Mode::Create, RunState::Completed, &a).verdict,
        Verdict::Pass
    );
    a.gates.independent_review = None;
    assert_eq!(
        assess(Mode::Create, RunState::Completed, &a).verdict,
        Verdict::Open
    );
    a.checks[0].result = CheckState::Blocked;
    assert_eq!(
        assess(Mode::Create, RunState::Completed, &a).verdict,
        Verdict::Fail
    );
    a.checks[0].proof = None;
    assert_eq!(
        assess(Mode::Create, RunState::Completed, &a).verdict,
        Verdict::Open
    );
}
#[test]
fn cannot_use_evidence_from_another_snapshot() {
    let mut a = exercise();
    a.checks[0].proof.as_mut().unwrap().snapshot = digest(b"different");
    assert_eq!(
        assess(Mode::Verify, RunState::Completed, &a).verdict,
        Verdict::Error
    );
}
#[test]
fn technical_proof_not_enough_for_visual_pass() {
    let mut a = exercise();
    a.gates.distinct_concepts = 1;
    assert_eq!(
        assess(Mode::Create, RunState::Completed, &a).verdict,
        Verdict::Open
    );
    assert_eq!(
        assess(Mode::Verify, RunState::Completed, &a).verdict,
        Verdict::Pass
    );
    a.gates.distinct_concepts = 2;
    a.gates.required_reference = true;
    a.gates.compared_reference = a.checks[0].proof.clone();
    assert_eq!(
        assess(Mode::Create, RunState::Completed, &a).verdict,
        Verdict::Open
    );
}
#[test]
fn empty_duplicate_or_running_must_not_pass() {
    let mut a = exercise();
    assert_eq!(
        assess(Mode::Verify, RunState::Running, &a).verdict,
        Verdict::Open
    );
    a.checks.push(a.checks[0].clone());
    assert_eq!(
        assess(Mode::Verify, RunState::Completed, &a).verdict,
        Verdict::Error
    );
    a.checks.clear();
    a.required.clear();
    assert_eq!(
        assess(Mode::Verify, RunState::Completed, &a).verdict,
        Verdict::Open
    );
}
#[test]
fn sparse_evidence_and_rank() {
    let mut a = exercise();
    a.gates.required_reference = true;
    a.gates.compared_reference = a.checks[0].proof.clone();
    a.gates
        .compared_reference
        .as_mut()
        .unwrap()
        .artifacts
        .push(digest(b"professional"));
    assert_eq!(
        assess(Mode::Create, RunState::Completed, &a).verdict,
        Verdict::Pass
    );
    let a = CandidateRank {
        proven_blockers: 0,
        missing_requirements: 0,
        regressions: 0,
        unverified_preference: true,
        complexity: 10,
        stable_id: "earlier".into(),
    };
    let b = CandidateRank {
        proven_blockers: 1,
        unverified_preference: false,
        stable_id: "later".into(),
        ..a.clone()
    };
    assert_eq!(choose_best(&[b, a]).unwrap().stable_id, "earlier");
}
