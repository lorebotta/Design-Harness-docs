//! Stable Rust cannot yet pass a job list to Command::spawn.
use super::*;
use std::{
    ffi::OsStr,
    io::{self, PipeReader, PipeWriter},
    os::windows::ffi::OsStrExt,
};
use windows_sys::Win32::{
    Foundation::{ERROR_INSUFFICIENT_BUFFER, HANDLE_FLAG_INHERIT, SetHandleInformation},
    System::Threading::*,
};

pub(super) struct Suspended {
    pub process: OwnedHandle,
    pub primary: OwnedHandle,
    pub stdin: PipeWriter,
    pub stdout: PipeReader,
    pub stderr: PipeReader,
}

fn wide(text: &OsStr) -> R<Vec<u16>> {
    let mut words: Vec<_> = text.encode_wide().collect();
    if words.contains(&0) {
        return Err(start_failed());
    }
    words.push(0);
    Ok(words)
}

// CRT quoting for a direct .exe launch. Double backslashes before embedded
// and closing quotes, and escape each embedded quote with one extra backslash.
fn command_line(program: &Path, args: &[OsString]) -> R<Vec<u16>> {
    const QUOTE: u16 = b'"' as u16;
    const SLASH: u16 = b'\\' as u16;
    let mut line = vec![QUOTE];
    line.extend(program.as_os_str().encode_wide());
    line.push(QUOTE);
    for arg in args {
        line.extend([b' ' as u16, QUOTE]);
        let mut slashes = 0;
        for ch in arg.encode_wide() {
            if ch == 0 {
                return Err(start_failed());
            }
            if ch == QUOTE {
                line.extend(std::iter::repeat_n(SLASH, slashes + 1));
            }
            line.push(ch);
            slashes = if ch == SLASH { slashes + 1 } else { 0 };
        }
        line.extend(std::iter::repeat_n(SLASH, slashes));
        line.push(QUOTE);
    }
    line.push(0);
    Ok(line)
}

pub(super) fn in_console(program: &Path, args: &[OsString], env: &[(OsString, OsString)]) -> R<()> {
    let exe = wide(program.as_os_str())?;
    let mut line = command_line(program, args)?;
    let mut block = vec![];
    for (key, value) in env {
        let mut pair = key.clone();
        pair.push("=");
        pair.push(value);
        block.extend(wide(&pair)?);
    }
    block.push(0);
    let mut startup = STARTUPINFOW::default();
    startup.cb = size_of_val(&startup) as u32;
    let mut child = PROCESS_INFORMATION::default();
    // SAFETY: all strings are terminated and the command line is writable. No
    // handle is inherited, so the new console supplies the child's own.
    unsafe {
        if CreateProcessW(
            exe.as_ptr(),
            line.as_mut_ptr(),
            ptr::null(),
            ptr::null(),
            0,
            CREATE_NEW_CONSOLE | CREATE_UNICODE_ENVIRONMENT,
            block.as_ptr().cast(),
            ptr::null(),
            &startup,
            &mut child,
        ) == 0
        {
            return Err(start_failed());
        }
        drop(OwnedHandle::from_raw_handle(child.hProcess));
        drop(OwnedHandle::from_raw_handle(child.hThread));
    }
    Ok(())
}

pub(super) fn in_job(
    job: &OwnedHandle,
    program: &Path,
    args: &[OsString],
    cwd: &Path,
) -> R<Suspended> {
    let exe = wide(program.as_os_str())?;
    let cwd = wide(cwd.as_os_str())?;
    let mut line = command_line(program, args)?;
    let root = std::env::var_os("SystemRoot").ok_or_else(start_failed)?;
    let mut env: Vec<_> = "LC_ALL=C\0NO_COLOR=1\0SystemRoot=".encode_utf16().collect();
    env.extend(wide(&root)?);
    env.push(0);

    let (read, stdin) = io::pipe().map_err(|_| start_failed())?;
    let (stdout, out) = io::pipe().map_err(|_| start_failed())?;
    let (stderr, err) = io::pipe().map_err(|_| start_failed())?;
    let pipes = [
        read.as_raw_handle(),
        out.as_raw_handle(),
        err.as_raw_handle(),
    ];
    let jobs = [job.as_raw_handle()];
    for handle in pipes {
        // SAFETY: only the child sides of our private pipes are made inheritable.
        if unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) } == 0 {
            return Err(start_failed());
        }
    }

    let mut startup = STARTUPINFOEXW::default();
    startup.StartupInfo.cb = size_of_val(&startup) as u32;
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    startup.StartupInfo.hStdInput = pipes[0];
    startup.StartupInfo.hStdOutput = pipes[1];
    startup.StartupInfo.hStdError = pipes[2];
    let mut child = PROCESS_INFORMATION::default();
    let attributes = [
        (PROC_THREAD_ATTRIBUTE_JOB_LIST, jobs.as_slice()),
        (PROC_THREAD_ATTRIBUTE_HANDLE_LIST, pipes.as_slice()),
    ];
    let count = attributes.len() as u32;
    let mut size = 0;
    // SAFETY: the documented sizing call must fail and set the required buffer size.
    unsafe { InitializeProcThreadAttributeList(ptr::null_mut(), count, 0, &mut size) };
    if io::Error::last_os_error().raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER as i32)
        || size == 0
    {
        return Err(start_failed());
    }
    let mut storage = vec![0usize; size.div_ceil(size_of::<usize>())];
    let list = storage.as_mut_ptr().cast();
    startup.lpAttributeList = list;
    // SAFETY: aligned storage and both handle arrays outlive the attribute list.
    // All strings are terminated, the command line is writable, and the only
    // inherited handles are the three pipes in STARTUPINFOEXW.
    unsafe {
        if InitializeProcThreadAttributeList(list, count, 0, &mut size) == 0 {
            return Err(start_failed());
        }
        let ready = attributes.iter().all(|&(key, handles)| {
            UpdateProcThreadAttribute(
                list,
                0,
                key as usize,
                handles.as_ptr().cast(),
                size_of_val(handles),
                ptr::null_mut(),
                ptr::null(),
            ) != 0
        });
        let created = ready
            && CreateProcessW(
                exe.as_ptr(),
                line.as_mut_ptr(),
                ptr::null(),
                ptr::null(),
                1,
                EXTENDED_STARTUPINFO_PRESENT
                    | CREATE_UNICODE_ENVIRONMENT
                    | CREATE_SUSPENDED
                    | CREATE_NO_WINDOW,
                env.as_ptr().cast(),
                cwd.as_ptr(),
                ptr::from_ref(&startup).cast(),
                &mut child,
            ) != 0;
        DeleteProcThreadAttributeList(list);
        if !created {
            return Err(start_failed());
        }
        Ok(Suspended {
            process: OwnedHandle::from_raw_handle(child.hProcess),
            primary: OwnedHandle::from_raw_handle(child.hThread),
            stdin,
            stdout,
            stderr,
        })
    }
}
