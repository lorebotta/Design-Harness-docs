/* Unlinked terminal Win32 operation. File-local only: no constructor, call
   site, external declaration, or path-based adapter. To integrate it, the
   trusted native broker must own one real same-thread capability in this
   translation unit and keep its existing guards and live handles through the
   operation. It must not mint a capability from a dialog label or IPC data. */
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602 /* required for FileIdInfo */
#endif
#include <windows.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define A12_LEAF_MAX 120u

_Static_assert(sizeof(WCHAR) == 2, "Microsoft Windows UTF-16 ABI required");
_Static_assert(sizeof(DWORD) == 4, "Microsoft Windows DWORD ABI required");

/* No path strings or generic input record are accepted. The eventual producer
   must hold the real source Store guard, bind the exact confirmed leaf and
   packaged bytes, finish private staging and readback, and own DELETE-access
   stage plus pinned existing stage-parent and target-parent handles. They must
   be on a qualified local volume. It must enforce privilege, effective ACLs,
   ancestor/reparse exclusions and the actual stage-parent relationship, and
   keep those facts true through the attempt. The checks below deliberately
   are not a constructor or substitute for those platform/lifecycle gates. The
   zero/disarmed state cannot publish; there is no arming code in this file. */
struct a12_windows_commit_capability {
    DWORD owner_thread;
    BOOL armed;
    HANDLE stage;
    HANDLE stage_parent;
    HANDLE target_parent;
    FILE_ID_INFO stage_identity;
    FILE_ID_INFO stage_parent_identity;
    FILE_ID_INFO target_identity;
    SIZE_T leaf_units;
    WCHAR leaf[A12_LEAF_MAX + 1];
};

enum a12_windows_commit_status {
    A12_RENAME_NOT_ISSUED = 0,
    A12_RENAME_REPORTED_DURABILITY_UNCONFIRMED,
    A12_RENAME_VISIBILITY_UNKNOWN
};

struct a12_windows_commit_result {
    enum a12_windows_commit_status status;
    DWORD error_after_attempt; /* only meaningful for VISIBILITY_UNKNOWN */
};

static WCHAR a12_ascii_upper(WCHAR c) {
    return c >= L'a' && c <= L'z' ? (WCHAR)(c - (L'a' - L'A')) : c;
}

static BOOL a12_reserved_leaf(const WCHAR *s, SIZE_T length) {
    WCHAR a, b, c, d;
    if (length != 3 && length != 4) return FALSE;
    a = a12_ascii_upper(s[0]);
    b = a12_ascii_upper(s[1]);
    c = a12_ascii_upper(s[2]);
    if (length == 3) return (a == L'C' && b == L'O' && c == L'N') ||
        (a == L'P' && b == L'R' && c == L'N') || (a == L'A' && b == L'U' && c == L'X') ||
        (a == L'N' && b == L'U' && c == L'L');
    d = s[3];
    return ((a == L'C' && b == L'O' && c == L'M') || (a == L'L' && b == L'P' && c == L'T')) &&
        ((d >= L'1' && d <= L'9') || d == 0x00b9 || d == 0x00b2 || d == 0x00b3);
}

static BOOL a12_simple_leaf(const WCHAR *s, SIZE_T n) {
    SIZE_T i;
    /* The trusted host must already have checked the same native display name.
       This is a deliberately conservative local single-component backstop. */
    if (n == 0 || n > A12_LEAF_MAX || s[n] != L'\0' || s[0] == L' ' || s[n - 1] == L' ' ||
        a12_reserved_leaf(s, n)) return FALSE;
    for (i = 0; i != n; ++i) {
        WCHAR c = s[i];
        WORD flags = 0;
        if (c == L' ' || c == L'-' || c == L'_') continue;
        if (c < 0x20 || c == L':' || c == L'/' || c == L'\\' || c == L'.' ||
            (c >= 0xd800 && c <= 0xdfff) || !GetStringTypeW(CT_CTYPE1, &c, 1, &flags) ||
            !(flags & (C1_ALPHA | C1_DIGIT))) return FALSE;
    }
    return TRUE;
}

static BOOL a12_same_file_id(const FILE_ID_INFO *a, const FILE_ID_INFO *b) {
    return a->VolumeSerialNumber == b->VolumeSerialNumber &&
        memcmp(a->FileId.Identifier, b->FileId.Identifier, sizeof(a->FileId.Identifier)) == 0;
}

static BOOL a12_seen_directory(HANDLE handle, const FILE_ID_INFO *expected) {
    const BYTE empty_id[16] = {0};
    FILE_ATTRIBUTE_TAG_INFO attrs = {0};
    FILE_ID_INFO actual = {0};
    if (!handle || handle == INVALID_HANDLE_VALUE || GetFileType(handle) != FILE_TYPE_DISK ||
        !GetFileInformationByHandleEx(handle, FileAttributeTagInfo, &attrs, (DWORD)sizeof(attrs)) ||
        !(attrs.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) ||
        (attrs.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) || attrs.ReparseTag != 0 ||
        !GetFileInformationByHandleEx(handle, FileIdInfo, &actual, (DWORD)sizeof(actual)) ||
        !actual.VolumeSerialNumber || memcmp(actual.FileId.Identifier, empty_id, sizeof(empty_id)) == 0)
        return FALSE;
    return a12_same_file_id(&actual, expected);
}

static BOOL a12_current_commit_handles(const struct a12_windows_commit_capability *cap) {
    FILE_STANDARD_INFO stage = {0};
    /* Restrict to moving from the distinct dedicated staging parent. The
       same-parent RootDirectory variant and exact-name no-op are not in scope.
       The producer, not FileIdInfo, establishes the true parent of stage. */
    if (cap->stage_identity.VolumeSerialNumber != cap->stage_parent_identity.VolumeSerialNumber ||
        cap->stage_identity.VolumeSerialNumber != cap->target_identity.VolumeSerialNumber ||
        a12_same_file_id(&cap->stage_identity, &cap->stage_parent_identity) ||
        a12_same_file_id(&cap->stage_identity, &cap->target_identity) ||
        a12_same_file_id(&cap->stage_parent_identity, &cap->target_identity)) return FALSE;
    if (!a12_seen_directory(cap->stage_parent, &cap->stage_parent_identity) ||
        !a12_seen_directory(cap->target_parent, &cap->target_identity) ||
        !a12_seen_directory(cap->stage, &cap->stage_identity) ||
        !GetFileInformationByHandleEx(cap->stage, FileStandardInfo, &stage, (DWORD)sizeof(stage)))
        return FALSE;
    return stage.Directory && !stage.DeletePending && stage.NumberOfLinks == 1;
}

/* Source primitive only; the future broker must call it synchronously once
   while still owning its guards. Even known collision-looking Win32 codes
   are only diagnostics here. The documented native no-replace condition is
   not a promise about stable Win32 mapping, visibility/readback, or durability
   across implementations. A false result must not trigger an automatic retry,
   rollback, deletion, or another write. Stage/parent ownership and deliberate
   recovery are the caller's responsibility once a sanctioned caller exists. */
static inline struct a12_windows_commit_result a12_commit_once(
    struct a12_windows_commit_capability *cap) {
    struct a12_windows_commit_result result = {A12_RENAME_NOT_ISSUED, ERROR_SUCCESS};
    const SIZE_T header = offsetof(FILE_RENAME_INFO, FileName);
    SIZE_T length, total;
    FILE_RENAME_INFO *info;
    HANDLE heap;
    BOOL renamed;
    if (!cap || cap->owner_thread != GetCurrentThreadId() || cap->armed != TRUE) return result;
    cap->armed = FALSE;
    if (!a12_simple_leaf(cap->leaf, cap->leaf_units) || !a12_current_commit_handles(cap)) return result;

    /* Length excludes NUL; allocate space for one zero WCHAR regardless, and
       keep at least the SDK struct size to preserve ABI minimum/tail padding.
       HeapAlloc supplies natural Windows alignment. Do not index beyond the
       SDK's declared FileName[1] member. */
    if (cap->leaf_units > SIZE_MAX / sizeof(WCHAR) - 1) return result;
    length = cap->leaf_units * sizeof(WCHAR);
    if (header > SIZE_MAX - length - sizeof(WCHAR)) return result;
    total = header + length + sizeof(WCHAR);
    if (total < sizeof(FILE_RENAME_INFO)) total = sizeof(FILE_RENAME_INFO);
    if (length > MAXDWORD || total > MAXDWORD) return result;
    heap = GetProcessHeap();
    if (!heap) return result;
    info = (FILE_RENAME_INFO *)HeapAlloc(heap, HEAP_ZERO_MEMORY, total);
    if (!info) return result;
    info->ReplaceIfExists = FALSE;
    info->RootDirectory = cap->target_parent;
    info->FileNameLength = (DWORD)length;
    memcpy((BYTE *)info + header, cap->leaf, length);

    renamed = SetFileInformationByHandle(cap->stage, FileRenameInfo, info, (DWORD)total);
    if (!renamed) result.error_after_attempt = GetLastError();
    result.status = renamed ? A12_RENAME_REPORTED_DURABILITY_UNCONFIRMED : A12_RENAME_VISIBILITY_UNKNOWN;
    SecureZeroMemory(info, total);
    (void)HeapFree(heap, 0, info);
    return result;
}
