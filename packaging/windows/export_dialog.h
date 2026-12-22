#ifndef DESIGN_HARNESS_PRIVATE_EXPORT_DIALOG_H
#define DESIGN_HARNESS_PRIVATE_EXPORT_DIALOG_H

/* Unlinked internal direct-call interface. Never expose this to renderer, RPC,
   CLI, command line, or another process. A future trusted native owner supplies
   review data from its A12 projected identity, not from editable UI strings.
   All calls, slots and objects belong to the owning native UI thread. Callers
   must not alias an owned pointer or change/reuse its slot across a modal call. */
#include <windows.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct dh_a12_windows_selection DH_A12_WINDOWS_SELECTION;

/* All text pointers must address valid NUL-terminated UTF-16 for the initial
   synchronous copy. Bounded scans do not validate pointers from untrusted input. */
typedef struct {
    const WCHAR *project_id;
    const WCHAR *session_id;
    const WCHAR *run_id;
    uint32_t revision;
    const WCHAR *snapshot_sha256;
    const WCHAR *manifest_sha256;
    const WCHAR *leaf;
} DH_A12_WINDOWS_REVIEW;

/* Supplied by the trusted local owner as real existing directory handles for
   this project/store scope, never by the renderer. The picker takes its own
   reduced-access copies; callers retain their original handles. */
typedef struct {
    HANDLE project_root;
    HANDLE store_root;
} DH_A12_WINDOWS_EXCLUSIONS;

typedef enum {
    DH_A12_WINDOWS_REFUSED = 0,
    DH_A12_WINDOWS_CANCELLED = 1,
    DH_A12_WINDOWS_PICKED_UNQUALIFIED = 2,
    DH_A12_WINDOWS_ACKNOWLEDGED_UNQUALIFIED = 3
} DH_A12_WINDOWS_STATUS;

/* The owner must be a live top-level window on this process/thread. The caller
   still owns its application window generation and lease logic. *slot must be
   NULL on entry. Success pins read-only native observations, not an export. */
DH_A12_WINDOWS_STATUS WINAPI dh_a12_windows_pick(
    HWND owner, const DH_A12_WINDOWS_REVIEW *review,
    const DH_A12_WINDOWS_EXCLUSIONS *roots, DH_A12_WINDOWS_SELECTION **slot);

/* Separate native, default-cancel prompt for the exact copied review and label.
   Consumes the pending selection on any same-thread return except ACKNOWLEDGED,
   which leaves a spent, opaque object for explicit disposal. This acknowledges only the same
   observed physical hierarchy, or refuses. It is not write authority. A
   future writer must hold effective authorization through actual commit. No extraction of a path, handle or
   write token, even on ACKNOWLEDGED. Wrong-thread use is invalid
   and never transfers ownership; its original thread must dispose of it. */
DH_A12_WINDOWS_STATUS WINAPI dh_a12_windows_confirm(
    HWND owner, DH_A12_WINDOWS_SELECTION **slot);

/* Discard even after the owning window closes, on the same thread. */
BOOL WINAPI dh_a12_windows_discard(DH_A12_WINDOWS_SELECTION **slot);

#ifdef __cplusplus
}
#endif
#endif
