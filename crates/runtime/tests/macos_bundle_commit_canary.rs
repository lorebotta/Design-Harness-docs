//! Native capability canary only. This does not enable Studio export or open a chooser.
//! It checks the *visibility* boundary on the filesystem of the fresh temporary fixture.
//! It does not qualify privacy ACLs, user authority, power-loss durability, or other volumes.
#![cfg(all(test, target_os = "macos"))]

use std::fs::{self, File, Metadata};
use std::io;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};
use tempfile::TempDir;

const STAGED: &str = "payload";
const PUBLISHED: &str = "Selected Site";
const HTML: &[u8] = b"<!doctype html><title>Fixture</title>";
const CSS: &[u8] = b"body{color:black}";

// The staged tree and both parent directories belong to this particular test. All
// children are synthetic. No external path, active project, or existing export is an input.
struct Fixture {
    root: TempDir,
    staged_parent: File,
    selected_parent: File,
    staged: File,
}

fn mkdir(path: &Path) -> io::Result<()> {
    fs::DirBuilder::new().mode(0o700).create(path)
}

fn identity(meta: &Metadata) -> (u64, u64) {
    assert!(meta.is_dir());
    (meta.dev(), meta.ino())
}

impl Fixture {
    fn new() -> io::Result<Self> {
        let root = tempfile::Builder::new()
            .prefix("design-harness-darwin-canary-")
            .permissions(fs::Permissions::from_mode(0o700))
            .tempdir()?;
        let stage = root.path().join("work");
        let selected = root.path().join("selected");
        mkdir(&stage)?;
        mkdir(&selected)?;
        let payload = stage.join(STAGED);
        mkdir(&payload)?;
        fs::write(payload.join("index.html"), HTML)?;
        fs::write(payload.join("styles.css"), CSS)?;
        let staged_parent = File::open(stage)?;
        let selected_parent = File::open(selected)?;
        let staged = File::open(payload)?;
        assert_eq!(
            staged_parent.metadata()?.dev(),
            selected_parent.metadata()?.dev()
        );
        Ok(Self {
            root,
            staged_parent,
            selected_parent,
            staged,
        })
    }

    fn source(&self) -> PathBuf {
        self.root.path().join("work").join(STAGED)
    }
    fn destination(&self) -> PathBuf {
        self.root.path().join("selected").join(PUBLISHED)
    }

    // Invoked exactly once per independent transaction. No generic caller-supplied
    // leaf, path lookup of a parent, collision precheck, overwrite or copy fallback.
    fn make_visible(&self) -> io::Result<()> {
        // SAFETY: both owned directory descriptors and constant NUL-terminated leaf
        // names remain valid throughout the call. The private test owns the source entry;
        // the Darwin API binds its source parent, not the identity of a replaceable leaf.
        let rc = unsafe {
            libc::renameatx_np(
                self.staged_parent.as_raw_fd(),
                c"payload".as_ptr(),
                self.selected_parent.as_raw_fd(),
                c"Selected Site".as_ptr(),
                libc::RENAME_EXCL,
            )
        };
        if rc == 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }

    fn assert_payload_at(&self, path: &Path) -> io::Result<()> {
        assert_eq!(
            identity(&self.staged.metadata()?),
            identity(&fs::symlink_metadata(path)?)
        );
        assert_eq!(fs::read(path.join("index.html"))?, HTML);
        assert_eq!(fs::read(path.join("styles.css"))?, CSS);
        assert_eq!(
            fs::read_dir(path)?.collect::<io::Result<Vec<_>>>()?.len(),
            2
        );
        Ok(())
    }
}

#[test]
fn existing_empty_directory_is_not_replaced() -> io::Result<()> {
    // An ordinary replacing rename can succeed against an EMPTY directory; a full
    // directory alone would not distinguish that weaker contract from RENAME_EXCL.
    let f = Fixture::new()?;
    let dest = f.destination();
    mkdir(&dest)?;
    let original = File::open(&dest)?;
    assert_eq!(
        f.make_visible().unwrap_err().raw_os_error(),
        Some(libc::EEXIST)
    );
    assert_eq!(
        identity(&original.metadata()?),
        identity(&fs::symlink_metadata(&dest)?)
    );
    assert!(fs::read_dir(dest)?.next().is_none());
    f.assert_payload_at(&f.source())
}

#[test]
fn existing_bundle_and_staged_contents_both_survive_collision() -> io::Result<()> {
    let f = Fixture::new()?;
    let dest = f.destination();
    mkdir(&dest)?;
    fs::write(dest.join("keep.txt"), b"already here")?;
    let original = File::open(&dest)?;
    assert_eq!(
        f.make_visible().unwrap_err().raw_os_error(),
        Some(libc::EEXIST)
    );
    assert_eq!(
        identity(&original.metadata()?),
        identity(&fs::symlink_metadata(&dest)?)
    );
    assert_eq!(fs::read(dest.join("keep.txt"))?, b"already here");
    assert_eq!(
        fs::read_dir(&dest)?.collect::<io::Result<Vec<_>>>()?.len(),
        1
    );
    f.assert_payload_at(&f.source())
}

#[test]
fn pinpoints_the_chosen_parent_and_publishes_the_original_payload() -> io::Result<()> {
    let f = Fixture::new()?;
    let old_name = f.root.path().join("selected");
    let moved = f.root.path().join("moved");
    fs::rename(&old_name, &moved)?; // Move this synthetic parent, not the bundle.
    mkdir(&old_name)?;
    assert_ne!(
        identity(&f.selected_parent.metadata()?),
        identity(&fs::metadata(&old_name)?)
    );
    f.make_visible()?;
    // From here the result is visible. Any later receipt/flush error must NOT be
    // treated as a failed rename: do not retry it, undo it, or report durability.
    f.assert_payload_at(&moved.join(PUBLISHED))?;
    assert_eq!(
        fs::symlink_metadata(f.source()).unwrap_err().kind(),
        io::ErrorKind::NotFound
    );
    assert_eq!(
        fs::symlink_metadata(f.destination()).unwrap_err().kind(),
        io::ErrorKind::NotFound
    );
    assert!(fs::read_dir(old_name)?.next().is_none());
    Ok(())
}
