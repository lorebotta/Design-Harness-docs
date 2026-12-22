//! Semantic fixtures for the authority, not a GUI, filesystem or exporter.
use super::*;

fn id(n: u128) -> NonZeroU128 {
    NonZeroU128::new(n).unwrap()
}

fn export() -> ExportIdentity {
    ExportIdentity {
        window: id(1),
        project: "project-a".into(),
        session: "session-a".into(),
        revision: 3,
        run: "run-a".into(),
        snapshot_sha256: "a".repeat(64),
        manifest_sha256: "b".repeat(64),
    }
}

fn parent() -> CheckedParent {
    CheckedParent {
        volume: id(2),
        directory: id(3),
        location: [4; 32],
    }
}

// Deliberately neither Copy nor Clone. Native OS authority is not simulated;
// this witness detects accidentally replacing the object on the core's path.
struct Handle(u8);
struct Bundle(u8);

struct Host {
    original: Option<ExportIdentity>,
    fresh: Result<ExportIdentity, Refusal>,
    picker: Result<Option<Selection<Handle>>, Refusal>,
    parent_before: Option<CheckedParent>,
    parent_after: Result<CheckedParent, Refusal>,
    decision: Result<NativeDecision, Refusal>,
    outcome: Option<Publication>,
    trace: Vec<&'static str>,
}

impl Host {
    fn ready() -> Self {
        Self {
            original: Some(export()),
            fresh: Ok(export()),
            picker: Ok(Some(Selection {
                window: id(1),
                handle: Handle(5),
                leaf: "Caffè e tè".into(),
            })),
            parent_before: Some(parent()),
            parent_after: Ok(parent()),
            decision: Ok(NativeDecision::ApprovedIn(id(1))),
            outcome: Some(Publication::Committed),
            trace: vec![],
        }
    }
}

impl NativeAuthority for Host {
    type ParentHandle = Handle;
    type PreparedBundle = Bundle;

    fn current_for_review(&mut self) -> Result<ExportIdentity, Refusal> {
        self.trace.push("current");
        self.original.take().ok_or(Refusal::Unavailable)
    }

    fn choose_parent(
        &mut self,
        owner: WindowSession,
    ) -> Result<Option<Selection<Handle>>, Refusal> {
        assert_eq!(owner, id(1));
        self.trace.push("select");
        std::mem::replace(&mut self.picker, Err(Refusal::Unavailable))
    }

    fn attest_parent(&mut self, handle: &Handle) -> Result<CheckedParent, Refusal> {
        assert_eq!(handle.0, 5);
        self.trace.push("attest");
        if self.trace.contains(&"prepare") {
            std::mem::replace(&mut self.parent_after, Err(Refusal::UnsafeParent))
        } else {
            self.parent_before.take().ok_or(Refusal::UnsafeParent)
        }
    }

    fn confirm_native(
        &mut self,
        request: Confirmation<'_, Handle>,
    ) -> Result<NativeDecision, Refusal> {
        self.trace.push("confirm");
        assert!(request.export == &export());
        assert!(request.parent == &parent());
        assert_eq!(request.handle.0, 5);
        assert_eq!(request.leaf.0, "Caffè e tè");
        std::mem::replace(&mut self.decision, Err(Refusal::Unavailable))
    }

    fn prepare_for_commit(&mut self) -> Result<Prepared<Bundle>, Refusal> {
        self.trace.push("prepare");
        let identity = std::mem::replace(&mut self.fresh, Err(Refusal::Unavailable))?;
        Ok(Prepared {
            identity,
            bundle: Bundle(6),
        })
    }

    fn publish_once(&mut self, bundle: Bundle, grant: PublishGrant<'_, Handle>) -> Publication {
        self.trace.push("publish");
        assert_eq!(bundle.0, 6);
        assert_eq!(grant.handle.0, 5);
        assert!(grant.export == &export());
        assert!(grant.parent == &parent());
        assert_eq!(grant.leaf.0, "Caffè e tè");
        self.outcome.take().expect("terminal operation runs once")
    }
}

#[test]
fn exact_confirmation_precedes_fresh_scope_and_one_terminal_move() {
    let mut host = Host::ready();
    assert_eq!(
        export_with_native_authority(&mut host),
        Ok(Publication::Committed)
    );
    assert_eq!(
        host.trace,
        [
            "current", "select", "attest", "confirm", "prepare", "attest", "publish"
        ]
    );
    // There is no old grant to present. A second attempt must start afresh.
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::Unavailable)
    );
    assert_eq!(host.trace.iter().filter(|e| **e == "publish").count(), 1);
}

#[test]
fn stale_identity_fields_independently_block_writes() {
    let mutations: [fn(&mut ExportIdentity); 7] = [
        |e| e.window = id(7),
        |e| e.project = "project-b".into(),
        |e| e.session = "session-b".into(),
        |e| e.revision += 1,
        |e| e.run = "run-b".into(),
        |e| e.snapshot_sha256 = "c".repeat(64),
        |e| e.manifest_sha256 = "d".repeat(64),
    ];
    // In particular, even if the snapshot ID is unchanged in the fixture, a
    // changed manifest (e.g. distinct CSS/notice) is not grandfathered.
    for mutate in mutations {
        let mut host = Host::ready();
        mutate(host.fresh.as_mut().unwrap());
        assert_eq!(
            export_with_native_authority(&mut host),
            Err(Refusal::ExportChanged)
        );
        assert_eq!(
            host.trace,
            ["current", "select", "attest", "confirm", "prepare"]
        );
    }
}

#[test]
fn picker_cancellation_and_confirmation_refusal_never_prepare_an_export() {
    let mut host = Host::ready();
    host.picker = Ok(None);
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::Cancelled)
    );
    assert_eq!(host.trace, ["current", "select"]);
    let mut host = Host::ready();
    host.decision = Ok(NativeDecision::Cancelled);
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::Cancelled)
    );
    assert_eq!(host.trace, ["current", "select", "attest", "confirm"]);
}

#[test]
fn separate_dialogs_cannot_rebind_another_window() {
    let mut host = Host::ready();
    host.picker.as_mut().unwrap().as_mut().unwrap().window = id(7);
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::WindowChanged)
    );
    assert_eq!(host.trace, ["current", "select"]);
    let mut host = Host::ready();
    host.decision = Ok(NativeDecision::ApprovedIn(id(7)));
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::WindowChanged)
    );
    assert_eq!(host.trace, ["current", "select", "attest", "confirm"]);
}

#[test]
fn source_launch_prep_and_filesystem_uncertainty_fail_closed() {
    let mut host = Host::ready();
    host.original.as_mut().unwrap().manifest_sha256 = "/wire/target".into();
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::InvalidIdentity)
    );
    assert_eq!(host.trace, ["current"]);
    let mut host = Host::ready();
    host.picker = Err(Refusal::Unavailable);
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::Unavailable)
    );
    assert_eq!(host.trace, ["current", "select"]);
    let mut host = Host::ready();
    host.parent_before = None;
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::UnsafeParent)
    );
    assert_eq!(host.trace, ["current", "select", "attest"]);
    let mut host = Host::ready();
    host.decision = Err(Refusal::Unavailable);
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::Unavailable)
    );
    assert_eq!(host.trace, ["current", "select", "attest", "confirm"]);
    let mut host = Host::ready();
    host.fresh = Err(Refusal::Unavailable);
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::Unavailable)
    );
    assert_eq!(
        host.trace,
        ["current", "select", "attest", "confirm", "prepare"]
    );
    let mut host = Host::ready();
    host.parent_after = Err(Refusal::UnsafeParent);
    assert_eq!(
        export_with_native_authority(&mut host),
        Err(Refusal::UnsafeParent)
    );
    assert_eq!(
        host.trace,
        [
            "current", "select", "attest", "confirm", "prepare", "attest"
        ]
    );
}

#[test]
fn same_handle_or_leaf_cannot_substitute_for_current_parent_location() {
    let mutations: [fn(&mut CheckedParent); 3] = [
        |p| p.volume = id(7),
        |p| p.directory = id(7),
        |p| p.location = [7; 32],
    ];
    for mutate in mutations {
        let mut host = Host::ready();
        mutate(host.parent_after.as_mut().unwrap());
        assert_eq!(
            export_with_native_authority(&mut host),
            Err(Refusal::ParentChanged)
        );
        assert_eq!(
            host.trace,
            [
                "current", "select", "attest", "confirm", "prepare", "attest"
            ]
        );
    }
}

#[test]
fn invalid_leaf_fails_before_confirm_even_after_native_picker() {
    let long = "a".repeat(121);
    for name in [
        "",
        ".",
        "..",
        "CON",
        "lPt9",
        "com¹",
        "lpt²",
        "COM³",
        "AUX.txt",
        "C:other",
        "../Escape",
        r"..\Escape",
        "a\0b",
        "a\u{202e}b",
        "trailing.",
        " trailing",
        "trailing ",
        "n\u{0303}",
        long.as_str(),
    ] {
        let mut host = Host::ready();
        host.picker.as_mut().unwrap().as_mut().unwrap().leaf = name.into();
        assert_eq!(
            export_with_native_authority(&mut host),
            Err(Refusal::InvalidLeaf),
            "{name:?}"
        );
        assert_eq!(host.trace, ["current", "select"]);
    }
}

#[test]
fn no_retry_on_refused_visible_or_ambiguous_native_outcome() {
    for outcome in [
        Publication::NotPublished,
        Publication::VisibleDurabilityUnconfirmed,
        Publication::VisibilityUnknown,
    ] {
        let mut host = Host::ready();
        let actual = match &outcome {
            Publication::NotPublished => Publication::NotPublished,
            Publication::VisibleDurabilityUnconfirmed => Publication::VisibleDurabilityUnconfirmed,
            Publication::VisibilityUnknown => Publication::VisibilityUnknown,
            Publication::Committed => unreachable!(),
        };
        host.outcome = Some(actual);
        assert_eq!(export_with_native_authority(&mut host), Ok(outcome));
        assert_eq!(
            host.trace,
            [
                "current", "select", "attest", "confirm", "prepare", "attest", "publish"
            ]
        );
    }
}
