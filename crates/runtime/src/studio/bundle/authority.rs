//! One-shot native export authority. Private, not wired to dispatch or the bridge.
//! Native adapters must supply authoritative read-only inspection, real consent,
//! and a trusted writer; this module does not implement any of those facilities.

use design_harness_core::{valid_digest, valid_id};
use std::{marker::PhantomData, num::NonZeroU128, rc::Rc};

// A fresh lifetime ID made by the native host, not a recycled HWND, browser
// origin, renderer-supplied ID, or JSON field. Never persisted or sent to JS.
type WindowSession = NonZeroU128;

#[derive(PartialEq, Eq)]
struct ExportIdentity {
    window: WindowSession,
    project: String,
    session: String,
    revision: u32,
    run: String,
    snapshot_sha256: String,
    manifest_sha256: String,
}

impl ExportIdentity {
    fn validate(&self) -> Result<(), Refusal> {
        if [self.project.as_str(), &self.session, &self.run]
            .into_iter()
            .all(valid_id)
            && valid_digest(&self.snapshot_sha256)
            && valid_digest(&self.manifest_sha256)
        {
            Ok(())
        } else {
            Err(Refusal::InvalidIdentity)
        }
    }
}

#[derive(PartialEq, Eq)]
struct CheckedParent {
    volume: NonZeroU128,
    directory: NonZeroU128,
    // Adapter-derived attestation of the same approved location and hierarchy.
    // An fd/file ID alone does not establish that the confirmed parent has not
    // moved into a disallowed tree, or that its effective permissions are safe.
    location: [u8; 32],
}

struct LeafName(String);

impl LeafName {
    fn from_native(value: String) -> Result<Self, Refusal> {
        // Conservative shared subset of leaf names. No silent trimming/Unicode
        // normalization. The OS remains the authority for collisions/aliases.
        if value.is_empty()
            || value.len() > 120
            || value.starts_with(' ')
            || value.ends_with(' ')
            || !value
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | ' '))
        {
            return Err(Refusal::InvalidLeaf);
        }
        let uppercase = value.to_ascii_uppercase();
        if matches!(uppercase.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || uppercase
                .strip_prefix("COM")
                .or_else(|| uppercase.strip_prefix("LPT"))
                .is_some_and(|suffix| {
                    matches!(
                        suffix,
                        "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                    )
                })
        {
            return Err(Refusal::InvalidLeaf);
        }
        Ok(Self(value))
    }
}

struct Selection<H> {
    window: WindowSession,
    handle: H,
    leaf: String,
}

struct Confirmation<'a, H> {
    export: &'a ExportIdentity,
    handle: &'a H,
    parent: &'a CheckedParent,
    leaf: &'a LeafName,
}

enum NativeDecision {
    Cancelled,
    ApprovedIn(WindowSession),
}

struct Prepared<T> {
    identity: ExportIdentity,
    bundle: T,
}

// No Clone, serde, public constructor, detached token or caller-visible return.
// A trusted writer receives this by value for the duration of a local call only.
struct PublishGrant<'a, H> {
    handle: H,
    parent: &'a CheckedParent,
    leaf: &'a LeafName,
    export: &'a ExportIdentity,
    same_thread: PhantomData<Rc<()>>,
}

#[derive(Debug, PartialEq, Eq)]
enum Refusal {
    Unavailable,
    Cancelled,
    InvalidIdentity,
    InvalidLeaf,
    WindowChanged,
    UnsafeParent,
    ParentChanged,
    ExportChanged,
}

#[derive(Debug, PartialEq, Eq)]
enum Publication {
    // Only if the writer knows that nothing became visible.
    NotPublished,
    Committed,
    VisibleDurabilityUnconfirmed,
    VisibilityUnknown,
}

// The future OS bridge belongs INSIDE this module boundary. No implementation
// for a CLI flag, renderer request, path string, or unqualified OS is supplied.
trait NativeAuthority {
    type ParentHandle;
    type PreparedBundle;

    // Existing-project read-only projection; no dispatch/recovery, migrations,
    // vault creation or writes before a positive native confirmation.
    fn current_for_review(&mut self) -> Result<ExportIdentity, Refusal>;

    fn choose_parent(
        &mut self,
        owner: WindowSession,
    ) -> Result<Option<Selection<Self::ParentHandle>>, Refusal>;

    // Obtain fresh evidence from this very handle. Check local supported volume,
    // private effective ACL, no reparse/symlink, outside protected roots and the
    // presented hierarchy. Missing/ambiguous evidence is a refusal, not a hit.
    fn attest_parent(&mut self, handle: &Self::ParentHandle) -> Result<CheckedParent, Refusal>;

    // Show exact artifact and final location (parent handle + unchanged leaf) in
    // the same owned native window, or refuse. No inference from picker success.
    fn confirm_native(
        &mut self,
        request: Confirmation<'_, Self::ParentHandle>,
    ) -> Result<NativeDecision, Refusal>;

    // After confirmation, obtain authoritative *current* active version and
    // exact package. The real bundle must retain its authoritative guard/lock
    // through publication; never wait for the user while holding it. Enforce
    // technical PASS, existing project, scope/rights and snapshot validation.
    fn prepare_for_commit(&mut self) -> Result<Prepared<Self::PreparedBundle>, Refusal>;

    // A real writer must keep the staged tree private, do a handle-relative
    // same-volume, OS-enforced non-replacing commit and attest the actual state.
    // Hold or freshly enforce the checked privacy and hierarchy through commit,
    // not merely check a point-in-time directory ID and then reopen its path.
    // An uncertain or visible result is not a pre-commit error; no retry here.
    fn publish_once(
        &mut self,
        bundle: Self::PreparedBundle,
        grant: PublishGrant<'_, Self::ParentHandle>,
    ) -> Publication;
}

// One synchronous transaction. Neither the picker nor the confirmation exposes
// an object that can be replayed. Each outcome drops unconsumed local state.
fn export_with_native_authority(host: &mut impl NativeAuthority) -> Result<Publication, Refusal> {
    let export = host.current_for_review()?;
    export.validate()?;
    let selection = host
        .choose_parent(export.window)?
        .ok_or(Refusal::Cancelled)?;
    if selection.window != export.window {
        return Err(Refusal::WindowChanged);
    }
    let leaf = LeafName::from_native(selection.leaf)?;
    let parent = host.attest_parent(&selection.handle)?;
    match host.confirm_native(Confirmation {
        export: &export,
        handle: &selection.handle,
        parent: &parent,
        leaf: &leaf,
    })? {
        NativeDecision::Cancelled => return Err(Refusal::Cancelled),
        NativeDecision::ApprovedIn(owner) if owner != export.window => {
            return Err(Refusal::WindowChanged);
        }
        NativeDecision::ApprovedIn(_) => {}
    }
    let fresh = host.prepare_for_commit()?;
    if fresh.identity != export {
        return Err(Refusal::ExportChanged);
    }
    if host.attest_parent(&selection.handle)? != parent {
        return Err(Refusal::ParentChanged);
    }
    Ok(host.publish_once(
        fresh.bundle,
        PublishGrant {
            handle: selection.handle,
            parent: &parent,
            leaf: &leaf,
            export: &export,
            same_thread: PhantomData,
        },
    ))
}

mod projection;

#[cfg(test)]
mod tests;
