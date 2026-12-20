use crate::{Error, Result, guard, now, uid};
use rusqlite::{Connection, OptionalExtension, params};
use std::path::Path;

const MISMATCH: &str = "PROJECT_IDENTITY_MISMATCH";

#[cfg(unix)]
fn directory_id(project: &Path) -> Result<String> {
    use std::os::unix::fs::MetadataExt;
    let meta = project.symlink_metadata()?;
    guard(meta.is_dir(), MISMATCH)?;
    // Include birth time where available to distinguish a recycled inode.
    let birth = meta
        .created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_nanos());
    Ok(format!("unix:{}:{}:{birth}", meta.dev(), meta.ino()))
}

#[cfg(windows)]
fn directory_id(project: &Path) -> Result<String> {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_ID_INFO,
        FILE_READ_ATTRIBUTES, FileIdInfo, GetFileInformationByHandleEx,
    };
    let dir = std::fs::File::options()
        .access_mode(FILE_READ_ATTRIBUTES)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(project)?;
    guard(dir.metadata()?.is_dir(), MISMATCH)?;
    let mut info = FILE_ID_INFO::default();
    // SAFETY: dir owns the live handle and info is writable for exactly FILE_ID_INFO.
    let ok = unsafe {
        GetFileInformationByHandleEx(
            dir.as_raw_handle(),
            FileIdInfo,
            std::ptr::from_mut(&mut info).cast(),
            size_of::<FILE_ID_INFO>() as u32,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    let id = u128::from_le_bytes(info.FileId.Identifier);
    guard(id != 0, "PROJECT_DIRECTORY_ID_UNAVAILABLE")?;
    Ok(format!("windows:{}:{id}", info.VolumeSerialNumber))
}

pub(super) fn check(conn: &Connection, project: &Path) -> Result<String> {
    let path = project
        .to_str()
        .ok_or(Error::Guard("PROJECT_PATH_UNREPRESENTABLE"))?;
    let current = directory_id(project)?;
    let row = conn
        .query_row(
            "SELECT id,path,directory_id,created FROM project LIMIT 1",
            [],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            },
        )
        .optional()?;
    if let Some((id, stored_path, Some(stored_id), _)) = row {
        guard(stored_path == path && stored_id == current, MISMATCH)?;
        return Ok(id);
    }

    // Only the migration transaction may establish a first binding. Never
    // silently repair missing identity data in a vault that already reached v6.
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    guard(version < 6, MISMATCH)?;
    if let Some((id, stored_path, None, created)) = row {
        guard(stored_path == path, MISMATCH)?;
        // Legacy vaults have no physical ID. A later birth time disproves
        // continuity, but an older or unavailable one cannot prove it.
        if let Some(birth) = project
            .metadata()?
            .created()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        {
            guard(i128::from(birth.as_secs()) <= i128::from(created), MISMATCH)?;
        }
        conn.execute(
            "UPDATE project SET directory_id=?1 WHERE id=?2",
            params![current, id],
        )?;
        return Ok(id);
    }
    let id = uid(conn)?;
    conn.execute(
        "INSERT INTO project(id,path,created,directory_id) VALUES (?1,?2,?3,?4)",
        params![id, path, now(), current],
    )?;
    Ok(id)
}
