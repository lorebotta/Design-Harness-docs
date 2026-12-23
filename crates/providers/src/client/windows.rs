//! Process supervisor for Windows 10+.
//! A job bounds process lifetime, not access to files, user credentials or the network.
use super::*;
use std::{
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::ExitStatusExt,
    },
    process::ExitStatus,
    ptr,
};
use windows_sys::Win32::{
    Foundation::{WAIT_OBJECT_0, WAIT_TIMEOUT},
    System::{
        JobObjects::*,
        Threading::{GetExitCodeProcess, ResumeThread, WaitForSingleObject},
    },
};

pub mod codex;
mod spawn;
#[cfg(test)]
mod tests;

fn start_failed() -> ProviderError {
    err(
        "CLI_START_FAILED",
        tr(
            "Avvio controllato del processo non riuscito.",
            "The process could not be started under control.",
        ),
    )
}

fn start(program: &Path, args: &[OsString], cwd: &Path) -> R<(OwnedHandle, spawn::Suspended)> {
    if !program.is_absolute()
        || !cwd.is_absolute()
        || !program
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
    {
        return Err(start_failed());
    }
    // SAFETY: null parameters create a private unnamed job with a non-inheritable handle.
    let raw = unsafe { CreateJobObjectW(ptr::null(), ptr::null()) };
    if raw.is_null() {
        return Err(start_failed());
    }
    // SAFETY: this is the only owner of the newly created handle.
    let job = unsafe { OwnedHandle::from_raw_handle(raw) };
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // SAFETY: limits has the type and size required by this job information class.
    if unsafe {
        SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            ptr::from_ref(&limits).cast(),
            size_of_val(&limits) as u32,
        )
    } == 0
    {
        return Err(start_failed());
    }

    let child = spawn::in_job(&job, program, args, cwd)?;
    Ok((job, child))
}

/// A program of the person's own, in a console they can read and answer. It
/// belongs to them: no job, no pipes, and it outlives this process.
pub(super) fn console(program: &Path, args: &[OsString], env: &[(OsString, OsString)]) -> R<()> {
    spawn::in_console(program, args, env)
}

fn cleanup_failed() -> ProviderError {
    err(
        "CLI_CLEANUP_FAILED",
        tr(
            "Arresto dei processi non confermato.",
            "The processes were not confirmed as stopped.",
        ),
    )
}

fn is_empty(job: &OwnedHandle) -> R<bool> {
    let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
    // SAFETY: the job is live and info is writable for exactly the requested size.
    let ok = unsafe {
        QueryInformationJobObject(
            job.as_raw_handle(),
            JobObjectBasicAccountingInformation,
            ptr::from_mut(&mut info).cast(),
            size_of_val(&info) as u32,
            ptr::null_mut(),
        )
    };
    if ok == 0 {
        return Err(cleanup_failed());
    }
    Ok(info.ActiveProcesses == 0)
}

pub(super) fn run(
    program: &Path,
    args: &[OsString],
    input: &[u8],
    cwd: &Path,
    c: &CancelToken,
    d: Instant,
) -> R<(ExitStatus, Vec<u8>, Vec<u8>)> {
    tick(c, d)?;
    // Allow room for base64 expansion of 16 MiB of images and the escaped prompt.
    if input.len() > 24 * 1024 * 1024 {
        return Err(err(
            "INPUT_LIMIT",
            tr("Input CLI oltre il limite.", "CLI input over the limit."),
        ));
    }
    let (job, child) = start(program, args, cwd)?;
    let spawn::Suspended {
        process,
        primary,
        mut stdin,
        stdout,
        stderr,
    } = child;
    let limit = Arc::new(AtomicBool::new(false));
    let out_limit = limit.clone();
    let err_limit = limit.clone();
    let data = input.to_vec();
    let out = thread::Builder::new()
        .spawn(move || drain(stdout, out_limit))
        .map_err(|_| start_failed())?;
    let errors = thread::Builder::new()
        .spawn(move || drain(stderr, err_limit))
        .map_err(|_| start_failed())?;
    let writer = thread::Builder::new()
        .spawn(move || stdin.write_all(&data))
        .map_err(|_| start_failed())?;

    let result = (|| {
        tick(c, d)?;
        // SAFETY: the primary thread belongs to this suspended process. Only 1 means resumed.
        if unsafe { ResumeThread(primary.as_raw_handle()) } != 1 {
            return Err(start_failed());
        }
        loop {
            tick(c, d)?;
            if limit.load(Ordering::SeqCst) {
                return Err(err(
                    "OUTPUT_LIMIT",
                    tr("Output CLI oltre il limite.", "CLI output over the limit."),
                ));
            }
            // SAFETY: process remains owned throughout both calls. Only read an exit
            // code after signalling, since STILL_ACTIVE can also be a real exit code.
            match unsafe { WaitForSingleObject(process.as_raw_handle(), 10) } {
                WAIT_TIMEOUT => continue,
                WAIT_OBJECT_0 => {
                    tick(c, d)?;
                    let mut code = 0;
                    if unsafe { GetExitCodeProcess(process.as_raw_handle(), &mut code) } == 0 {
                        return Err(bad());
                    }
                    return Ok(ExitStatus::from_raw(code));
                }
                _ => return Err(bad()),
            }
        }
    })();

    // Descendants may still hold pipes after the main process exits.
    // SAFETY: this live handle refers only to the private job created for this invocation.
    if unsafe { TerminateJobObject(job.as_raw_handle(), 1) } == 0 {
        return Err(cleanup_failed());
    }
    let until = Instant::now() + Duration::from_secs(2);
    while !is_empty(&job)? || !writer.is_finished() || !out.is_finished() || !errors.is_finished() {
        if Instant::now() >= until {
            return Err(cleanup_failed());
        }
        thread::sleep(Duration::from_millis(10));
    }
    let written = writer.join().map_err(|_| bad())?;
    let stdout = out.join().map_err(|_| bad())?;
    let stderr = errors.join().map_err(|_| bad())?;
    let status = result?;
    if limit.load(Ordering::SeqCst) {
        return Err(err(
            "OUTPUT_LIMIT",
            tr("Output CLI oltre il limite.", "CLI output over the limit."),
        ));
    }
    if status.success() && written.is_err() {
        return Err(bad());
    }
    Ok((status, stdout, stderr))
}
