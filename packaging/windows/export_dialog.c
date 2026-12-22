/* Native Windows selection and physical-parent observation only. Not referenced by the launcher or any build.
   The Shell can enumerate providers and present user-initiated operations; this
   code does not perform project/file writes, directory creation, or network I/O,
   and cannot attest Shell offline behavior, durable permission, or a commit. */
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define COBJMACROS
#include "export_selection_internal.h"
#include <objbase.h>
#include <shobjidl.h>
#include <strsafe.h>
#include <wchar.h>

#define ARRAY_LEN(a) (sizeof(a) / sizeof((a)[0]))
#define TEXT_LENGTH 1536
#define WINDOW_PROPERTY L"DesignHarness.A12.NativeExport.Pending.v1"


static BOOL ascii_letter(WCHAR c) {
    return (c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z');
}

static BOOL ascii_digit(WCHAR c) { return c >= L'0' && c <= L'9'; }

static BOOL copy_id(WCHAR *dest, const WCHAR *value) {
    size_t i;
    if (!value) return FALSE;
    for (i = 0; i <= DH_A12_ID_LENGTH; ++i) {
        WCHAR c = value[i];
        if (!c) {
            dest[i] = L'\0';
            return i != 0;
        }
        if (i == DH_A12_ID_LENGTH || (!ascii_letter(c) && !ascii_digit(c) && c != L'-' && c != L'_'))
            return FALSE;
        dest[i] = c;
    }
    return FALSE;
}

static BOOL copy_hash(WCHAR *dest, const WCHAR *value) {
    size_t i;
    if (!value) return FALSE;
    for (i = 0; i < DH_A12_HEX_LENGTH; ++i) {
        WCHAR c = value[i];
        if (!ascii_digit(c) && !(c >= L'a' && c <= L'f')) return FALSE;
        dest[i] = c;
    }
    dest[DH_A12_HEX_LENGTH] = L'\0';
    return value[DH_A12_HEX_LENGTH] == L'\0';
}

static WCHAR ascii_upper(WCHAR c) {
    return c >= L'a' && c <= L'z' ? (WCHAR)(c - (L'a' - L'A')) : c;
}

static BOOL device_name(const WCHAR *name, size_t length) {
    WCHAR three[4];
    WCHAR d;
    size_t i;
    if (length != 3 && length != 4) return FALSE;
    for (i = 0; i != 3; ++i) three[i] = ascii_upper(name[i]);
    three[3] = L'\0';
    if (length == 3) return wcscmp(three, L"CON") == 0 || wcscmp(three, L"PRN") == 0 ||
        wcscmp(three, L"AUX") == 0 || wcscmp(three, L"NUL") == 0;
    d = name[3];
    return (wcscmp(three, L"COM") == 0 || wcscmp(three, L"LPT") == 0) &&
        ((d >= L'1' && d <= L'9') || d == 0x00b9 || d == 0x00b2 || d == 0x00b3);
}

/* Conservative display subset, not a Unicode anti-spoofing guarantee. Refuse
   controls and ambiguous rendering cases instead of silently rewriting them.
   The plain modal intentionally does not handle non-BMP or RTL names. */
static BOOL display_code_unit(WCHAR c) {
    WORD direction = 0;
    /* BMP default-ignorable code points in Unicode 17.0, plus line controls,
       interlinear annotations/noncharacters and invalid surrogate units. */
    if (c < 0x20 || (c >= 0x007f && c <= 0x009f) || c == 0x00ad || c == 0x034f ||
        c == 0x061c || (c >= 0x115f && c <= 0x1160) || (c >= 0x17b4 && c <= 0x17b5) ||
        (c >= 0x180b && c <= 0x180f) || (c >= 0x200b && c <= 0x200f) ||
        (c >= 0x2028 && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f) || c == 0x3164 ||
        (c >= 0xd800 && c <= 0xdfff) || (c >= 0xfdd0 && c <= 0xfdef) ||
        (c >= 0xfe00 && c <= 0xfe0f) || c == 0xfeff || c == 0xffa0 || c >= 0xfff0) return FALSE;
    return GetStringTypeW(CT_CTYPE2, &c, 1, &direction) && direction != C2_RIGHTTOLEFT;
}

static BOOL copy_leaf(WCHAR *dest, const WCHAR *value) {
    size_t i;
    if (!value || value[0] == L' ' || !value[0]) return FALSE;
    for (i = 0; i <= DH_A12_LEAF_LENGTH; ++i) {
        WCHAR c = value[i];
        WORD flags = 0;
        if (!c) {
            dest[i] = L'\0';
            return i != 0 && value[i - 1] != L' ' && !device_name(value, i);
        }
        if (i == DH_A12_LEAF_LENGTH || !display_code_unit(c)) return FALSE;
        if (c != L' ' && c != L'_' && c != L'-' &&
            (!GetStringTypeW(CT_CTYPE1, &c, 1, &flags) || !(flags & (C1_ALPHA | C1_DIGIT))))
            return FALSE;
        dest[i] = c;
    }
    return FALSE;
}

/* Display only. A drive-looking spelling can still be substituted, remote,
   redirected, or a junction. Nothing here opens or grants this directory. */
static BOOL copy_parent_label(WCHAR *dest, const WCHAR *value) {
    size_t i;
    if (!value || !ascii_letter(value[0]) || value[1] != L':' || value[2] != L'\\') return FALSE;
    for (i = 0; i <= DH_A12_PATH_LENGTH; ++i) {
        WCHAR c = value[i];
        if (!c) {
            dest[i] = L'\0';
            return i > 3; /* do not even present a drive root for this review */
        }
        if (i == DH_A12_PATH_LENGTH || c == L'&' || !display_code_unit(c)) return FALSE;
        dest[i] = c;
    }
    return FALSE;
}

static BOOL same_window_thread(HWND owner, DWORD expected_thread) {
    DWORD process = 0;
    DWORD actual_thread;
    if (!owner || expected_thread != GetCurrentThreadId()) return FALSE;
    actual_thread = GetWindowThreadProcessId(owner, &process);
    return actual_thread == expected_thread && process == GetCurrentProcessId();
}

static BOOL ready_owner(HWND owner, DWORD thread) {
    return same_window_thread(owner, thread) && GetAncestor(owner, GA_ROOT) == owner &&
        IsWindowVisible(owner) && IsWindowEnabled(owner) && GetActiveWindow() == owner;
}

/* Window properties are observable by the OS. Use only a nonsecret,
   non-pointer generation number; never the heap address, path or authority.
   This is a lifecycle/reentrancy witness, not authentication. The native
   host must retain and recheck its real owner generation independently. */
static UINT_PTR next_marker(void) {
    static volatile LONG sequence = 0;
    LONG current = InterlockedCompareExchange(&sequence, 0, 0);
    if (current == INT32_MAX ||
        InterlockedCompareExchange(&sequence, current + 1, current) != current) return 0;
    return (UINT_PTR)(current + 1);
}

static BOOL same_mark(const DH_A12_WINDOWS_SELECTION *s) {
    return s->marker && same_window_thread(s->owner, s->thread) &&
        GetPropW(s->owner, WINDOW_PROPERTY) == (HANDLE)s->marker;
}

static BOOL dispose(DH_A12_WINDOWS_SELECTION *s) {
    BOOL removed = TRUE;
    if (same_mark(s)) {
        (void)RemovePropW(s->owner, WINDOW_PROPERTY);
        removed = !same_mark(s);
    }
    if (!dh_a12_windows_parent_facts_discard(&s->original_parent)) removed = FALSE;
    if (s->store_root && !CloseHandle(s->store_root)) removed = FALSE;
    if (s->project_root && !CloseHandle(s->project_root)) removed = FALSE;
    /* If removal failed the harmless marker remains and future picks refuse.
       The non-reused numeric marker is independent of the object lifetime. */
    SecureZeroMemory(s, sizeof(*s));
    if (!HeapFree(GetProcessHeap(), 0, s)) return FALSE;
    return removed;
}

/* Do not transfer an undefined output on API failure into our cleanup slot. */
static BOOL keep_exclusion(HANDLE original, HANDLE *slot) {
    HANDLE duplicate = NULL;
    if (!DuplicateHandle(GetCurrentProcess(), original, GetCurrentProcess(),
                         &duplicate, FILE_READ_ATTRIBUTES, FALSE, 0)) return FALSE;
    *slot = duplicate;
    return TRUE;
}

DH_A12_WINDOWS_STATUS WINAPI dh_a12_windows_pick(
    HWND owner, const DH_A12_WINDOWS_REVIEW *review,
    const DH_A12_WINDOWS_EXCLUSIONS *roots, DH_A12_WINDOWS_SELECTION **slot) {
    DWORD thread = GetCurrentThreadId();
    DH_A12_WINDOWS_STATUS status = DH_A12_WINDOWS_REFUSED;
    DH_A12_WINDOWS_SELECTION *s;
    IFileOpenDialog *dialog = NULL;
    IShellItem *item = NULL;
    PWSTR label = NULL;
    SFGAOF attrs = 0;
    HRESULT hr;
    BOOL com_started = FALSE;
    if (!review || !roots || !roots->project_root || !roots->store_root ||
        roots->project_root == INVALID_HANDLE_VALUE || roots->store_root == INVALID_HANDLE_VALUE ||
        !slot || *slot || !ready_owner(owner, thread) ||
        GetPropW(owner, WINDOW_PROPERTY)) return status;
    s = (DH_A12_WINDOWS_SELECTION *)HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, sizeof(*s));
    if (!s) return status;
    s->owner = owner;
    s->thread = thread;
    /* Retain the owner's actual two exclusions across both modal loops. No
       inheritance or path reopening, including if the caller drops its copies. */
    if (!keep_exclusion(roots->project_root, &s->project_root) ||
        !keep_exclusion(roots->store_root, &s->store_root)) goto done;
    s->revision = review->revision;
    if (!copy_id(s->project, review->project_id) || !copy_id(s->session, review->session_id) ||
        !copy_id(s->run, review->run_id) || !copy_hash(s->snapshot, review->snapshot_sha256) ||
        !copy_hash(s->manifest, review->manifest_sha256) || !copy_leaf(s->leaf, review->leaf)) goto done;
    s->marker = next_marker();
    if (!s->marker || !ready_owner(owner, thread) || GetPropW(owner, WINDOW_PROPERTY) ||
        !SetPropW(owner, WINDOW_PROPERTY, (HANDLE)s->marker)) goto done;
    hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    if (hr != S_OK && hr != S_FALSE) goto done;
    com_started = TRUE;
    hr = CoCreateInstance(&CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER,
        &IID_IFileOpenDialog, (void **)&dialog);
    if (hr != S_OK || !dialog) goto done;
    hr = IFileOpenDialog_SetOptions(dialog, FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM |
        FOS_PATHMUSTEXIST | FOS_FILEMUSTEXIST | FOS_NOCHANGEDIR | FOS_DONTADDTORECENT |
        FOS_NODEREFERENCELINKS);
    if (hr != S_OK) goto done;
    if (IFileOpenDialog_SetTitle(dialog, L"Scegli una cartella esistente") != S_OK ||
        IFileOpenDialog_SetOkButtonLabel(dialog, L"Seleziona cartella") != S_OK ||
        !same_mark(s) || !ready_owner(owner, thread)) goto done;
    hr = IFileOpenDialog_Show(dialog, owner);
    if (!same_mark(s)) goto done;
    if (hr == HRESULT_FROM_WIN32(ERROR_CANCELLED)) {
        status = DH_A12_WINDOWS_CANCELLED;
        goto done;
    }
    if (hr != S_OK || IFileOpenDialog_GetResult(dialog, &item) != S_OK || !item) goto done;
    hr = IShellItem_GetAttributes(item, SFGAO_FOLDER | SFGAO_FILESYSTEM | SFGAO_LINK, &attrs);
    if (FAILED(hr) || (attrs & (SFGAO_FOLDER | SFGAO_FILESYSTEM)) != (SFGAO_FOLDER | SFGAO_FILESYSTEM) ||
        (attrs & SFGAO_LINK)) goto done;
    if (IShellItem_GetDisplayName(item, SIGDN_FILESYSPATH, &label) != S_OK ||
        !copy_parent_label(s->parent_display, label)) goto done;
    /* The Shell value is a locator, not object identity. Obtain and hold the
       observed directory/ancestor handles before returning any selection. */
    if (!same_mark(s) || !dh_a12_pin_picked_parent(s)) goto done;
    status = DH_A12_WINDOWS_PICKED_UNQUALIFIED;
done:
    if (label) CoTaskMemFree(label);
    if (item) IShellItem_Release(item);
    if (dialog) IFileOpenDialog_Release(dialog);
    if (com_started) CoUninitialize();
    /* Even releasing COM can pump messages. Recheck the window and marker
       after releases and before the caller can see the opaque selection. */
    if (status == DH_A12_WINDOWS_PICKED_UNQUALIFIED && same_mark(s) && ready_owner(owner, thread) && !*slot) {
        s->awaiting_confirmation = TRUE;
        *slot = s;
        return status;
    }
    if (!same_mark(s)) status = DH_A12_WINDOWS_REFUSED;
    if (!dispose(s)) return DH_A12_WINDOWS_REFUSED;
    return status == DH_A12_WINDOWS_CANCELLED ? status : DH_A12_WINDOWS_REFUSED;
}

DH_A12_WINDOWS_STATUS WINAPI dh_a12_windows_confirm(HWND owner, DH_A12_WINDOWS_SELECTION **slot) {
    DH_A12_WINDOWS_SELECTION *s;
    WCHAR message[TEXT_LENGTH];
    HRESULT formatted;
    DH_A12_WINDOWS_STATUS status = DH_A12_WINDOWS_REFUSED;
    int answer;
    if (!slot || !(s = *slot) || s->thread != GetCurrentThreadId()) return status;
    *slot = NULL; /* consume before showing a reentrant native modal */
    if (!s->awaiting_confirmation || s->owner != owner || !same_mark(s) || !ready_owner(owner, s->thread))
        goto done;
    s->awaiting_confirmation = FALSE;
    formatted = StringCchPrintfW(message, ARRAY_LEN(message),
        L"Cartella selezionata:\n%ls\n\nNuova sottocartella proposta:\n%ls\n\n"
        L"Progetto: %ls\nSessione: %ls\nRevisione: %lu\nVersione: %ls\n\n"
        L"Snapshot SHA-256:\n%ls\nManifest SHA-256:\n%ls\n\n"
        L"OK conferma solo questa proposta. La destinazione deve ancora essere verificata; ora non viene scritta alcuna copia.",
        s->parent_display, s->leaf, s->project, s->session, (unsigned long)s->revision,
        s->run, s->snapshot, s->manifest);
    if (formatted != S_OK) {
        SecureZeroMemory(message, sizeof(message));
        goto done;
    }
    answer = MessageBoxW(owner, message, L"Conferma la proposta di esportazione",
        MB_OKCANCEL | MB_DEFBUTTON2 | MB_ICONWARNING | MB_APPLMODAL);
    SecureZeroMemory(message, sizeof(message));
    if (!same_mark(s) || !ready_owner(owner, s->thread) || *slot) goto done;
    if (answer == IDOK) {
        /* The user saw the reviewed spelling. Observe that location again,
           independently of the first observation, and require every held
           directory to still match. A match is not permission to write. */
        if (!dh_a12_recheck_picked_parent(s) || !same_mark(s) ||
            !ready_owner(owner, s->thread) || *slot) goto done;
        *slot = s;
        return DH_A12_WINDOWS_ACKNOWLEDGED_UNQUALIFIED;
    }
    if (answer == IDCANCEL) status = DH_A12_WINDOWS_CANCELLED;
done:
    if (!dispose(s)) return DH_A12_WINDOWS_REFUSED;
    return status;
}

BOOL WINAPI dh_a12_windows_discard(DH_A12_WINDOWS_SELECTION **slot) {
    DH_A12_WINDOWS_SELECTION *s;
    if (!slot || !(s = *slot) || s->thread != GetCurrentThreadId()) return FALSE;
    *slot = NULL;
    return dispose(s);
}
