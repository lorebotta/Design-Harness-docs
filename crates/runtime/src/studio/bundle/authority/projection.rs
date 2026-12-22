//! Existing-Store projection for the private native export authority.
//! No opener, lock acquisition, recovery, chooser or filesystem writer lives here.

use super::{ExportIdentity, Publication, PublishGrant, WindowSession};
use crate::studio::{build, gallery, require, stored};
use crate::{R, Store, Value, text};
use design_harness_core::valid_id;
use std::collections::BTreeMap;

// Expected values come from the trusted owner window's current selection, not
// a path or a renderer/RPC authority. A review identity is NOT a write grant.
pub(super) struct ReviewTarget<'a> {
    pub(super) window: WindowSession,
    pub(super) project: &'a str,
    pub(super) session: &'a str,
    pub(super) revision: u32,
    pub(super) run: &'a str,
}

/// Derive minimal review metadata during already-authorized ownership of this
/// existing Store. Its pre-existing lock covers the row/blob reads below. No
/// new connection, write, migration, recovery or startup. SQLite/filesystem
/// reads are not a promise about read locks, caches, or access timestamps.
///
/// The result has no Store borrow or payload. Release the owning guard before
/// any native modal interaction; display from RAM only. After confirmation,
/// the future adapter must derive again from its fresh authoritative context,
/// bind the same immutable bytes, and keep its existing guard through commit.
/// If no such context is available, this seam does not create one.
pub(super) fn project_existing(s: &Store, target: ReviewTarget<'_>) -> R<ExportIdentity> {
    Ok(derive(s, target)?.identity)
}

/// The modal driver can take ownership from an already-authorized caller.
/// Only review metadata leaves this function; the actual Store is dropped
/// before any modal interaction. This never acquires or holds a second lock.
pub(super) fn review_owned(store: Store, target: ReviewTarget<'_>) -> R<ExportIdentity> {
    let review = project_existing(&store, target);
    drop(store);
    review
}

struct DerivedPackage {
    identity: ExportIdentity,
    files: BTreeMap<String, Vec<u8>>,
    receipt: Value,
}

// Own the real Store and its writer.lock, not a stamp pretending to be a lock.
// This type never exposes the Store or a detached package to the caller.
pub(super) struct GuardedPackage {
    _store: Store,
    package: DerivedPackage,
}

/// After native confirmation, accept a *currently owned* authorized Store and
/// exact current native target. An adapter still has to supply that authority;
/// there is no Store acquisition, retry, migration or launch here.
pub(super) fn prepare_owned(
    store: Store,
    current: ReviewTarget<'_>,
    expected: &ExportIdentity,
) -> R<GuardedPackage> {
    let package = derive(&store, current)?;
    require(
        &package.identity == expected,
        "STUDIO_EXPORT_REVIEW_CHANGED",
    )?;
    Ok(GuardedPackage {
        _store: store,
        package,
    })
}

impl GuardedPackage {
    /// A native writer receives only this scoped borrow and the single owned
    /// destination grant. It still must qualify the native filesystem/ACL and
    /// perform the no-clobber commit; the Store protects the source, not paths.
    pub(super) fn publish_once<'grant, H>(
        self,
        grant: PublishGrant<'grant, H>,
        writer: impl FnOnce(PublishGrant<'grant, H>, &BTreeMap<String, Vec<u8>>, &Value) -> Publication,
    ) -> Publication {
        if grant.export != &self.package.identity {
            return Publication::NotPublished;
        }
        let result = writer(grant, &self.package.files, &self.package.receipt);
        // Keep the actual Store's guard through the terminal call, even on a
        // known failure or uncertain visibility. No fallback or automatic retry.
        drop(self);
        result
    }
}

fn derive(s: &Store, target: ReviewTarget<'_>) -> R<DerivedPackage> {
    require(
        [target.project, target.session, target.run]
            .into_iter()
            .all(valid_id),
        "INVALID_ID",
    )?;
    require(target.project == s.project_id(), "STUDIO_SCOPE")?;
    let doc = stored(s, target.session)?.ok_or("STUDIO_NOT_OPEN")?;
    doc.check(target.revision)?;
    require(
        doc.active_version.as_deref() == Some(target.run),
        "VERSION_NOT_ACTIVE",
    )?;
    require(
        doc.explorations
            .iter()
            .all(|r| r.settled_for_export_review()),
        "STUDIO_EXPORT_EXISTING_STATE_UNCONFIRMED",
    )?;
    let chosen = doc.chosen.as_deref().ok_or("CHOICE_REQUIRED")?;
    let board = doc.board(chosen)?;
    let study = doc.study(&board.study_id)?;
    let (snapshot, snapshot_sha256) = build::read_export_source(s, &doc, target.run, chosen)?;
    gallery::validate_study(s, study)?;
    // Use the writer's actual portability and redistribution checks for both
    // review and later preparation, never a competing manifest implementation.
    let (files, receipt) = super::super::package(s, &snapshot)?;
    let identity = ExportIdentity {
        window: target.window,
        project: target.project.to_owned(),
        session: target.session.to_owned(),
        revision: doc.revision,
        run: target.run.to_owned(),
        snapshot_sha256,
        manifest_sha256: text(&receipt, "manifest_sha256")?.to_owned(),
    };
    Ok(DerivedPackage {
        identity,
        files,
        receipt,
    })
}

#[cfg(test)]
mod tests;
