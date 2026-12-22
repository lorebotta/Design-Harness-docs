/* Design Harness: Windows A12 parent observation only, intentionally unlinked.
   Selection, use of these facts, and publication are three distinct operations. */
#define WIN32_LEAN_AND_MEAN
#include "export_selection_internal.h"
#include "export_parent_chain.h"
#include <aclapi.h>
#include <stddef.h>
#include <string.h>
#include <wchar.h>

#define DH_PARENT_MAX_PATH 1024
#define DH_PARENT_MAX_DEPTH 32
#define DH_PARENT_DEVICE_CAP 256
#define DH_PARENT_GUID_LENGTH 49 /* "\\?\Volume{GUID}\" without terminating NUL. */
#define DH_PARENT_TOKEN_MAX 65536

struct dh_a12_windows_parent_facts {
    DWORD thread;
    size_t held_count;
    HANDLE held[DH_PARENT_MAX_DEPTH + 1]; /* volume root, then components */
#if defined(FILE_FLAG_DISALLOW_PATH_REDIRECTS) && defined(_WIN32_WINNT) && _WIN32_WINNT >= 0x0602
    DH_A12_PARENT_CHAIN picked;
#endif
    /* The selected parent handle is the last held entry. Its descriptor was
       observed to match the strict policy below; that descriptor is not frozen. */
};

BOOL WINAPI dh_a12_windows_parent_facts_discard(DH_A12_WINDOWS_PARENT_FACTS **slot) {
    DH_A12_WINDOWS_PARENT_FACTS *facts;
    BOOL ok = TRUE;
    if (!slot) return FALSE;
    facts = *slot;
    if (!facts) return TRUE;
    if (facts->thread != GetCurrentThreadId()) return FALSE;
    while (facts->held_count) {
        size_t i = facts->held_count - 1;
        if (!CloseHandle(facts->held[i])) ok = FALSE;
        facts->held[i] = NULL;
        facts->held_count = i;
    }
    if (!HeapFree(GetProcessHeap(), 0, facts)) return FALSE;
    *slot = NULL;
    return ok;
}

/* Requires the public SDK that declares CreateFile3 and this flag. In an
   older SDK the documenting release function above remains, not an adapter.
   Even with a new SDK, availability is checked without a static import. */
#if defined(FILE_FLAG_DISALLOW_PATH_REDIRECTS) && defined(_WIN32_WINNT) && _WIN32_WINNT >= 0x0602

typedef HANDLE (WINAPI *DH_CREATE_FILE3)(LPCWSTR, DWORD, DWORD, DWORD,
                                         LPCREATEFILE3_EXTENDED_PARAMETERS);
typedef enum {
    DH_PARENT_REFUSED = 0,
    DH_PARENT_UNAVAILABLE = 1,
    DH_PARENT_OBSERVED_UNQUALIFIED = 2
} DH_PARENT_RESULT;

/* Private future host boundary. This structure is not an entitlement. The host
   must get native_parent from its own still-current modal selection without
   exposing generic path access. Both borrowed handles are actual, still-held
   trusted exclusion roots for the active project and its private store, not
   paths, client-supplied IDs, a helper process result or ambient renderer data.
   All pointers remain valid for the synchronous same-thread observation. */
typedef struct {
    const WCHAR *native_parent;
    HANDLE project_root;
    HANDLE store_root;
} DH_A12_NATIVE_PARENT_INPUT;

static inline DH_CREATE_FILE3 create_file3_if_present(void) {
    HMODULE kernel = GetModuleHandleW(L"Kernel32.dll");
    FARPROC symbol = kernel ? GetProcAddress(kernel, "CreateFile3") : NULL;
    /* SDK declaration supplies the ABI; no hand-coded flags or ordinals. */
    return symbol ? (DH_CREATE_FILE3)symbol : NULL;
}

static inline BOOL ascii_letters(WCHAR c) {
    return (c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z');
}

static inline BOOL hex_unit(WCHAR c) {
    return (c >= L'0' && c <= L'9') || (c >= L'A' && c <= L'F') ||
           (c >= L'a' && c <= L'f');
}

static inline BOOL direct_guid_root(const WCHAR *w) {
    size_t i;
    if (wcslen(w) != DH_PARENT_GUID_LENGTH ||
        wcsncmp(w, L"\\\\?\\Volume{", 11) || w[47] != L'}' || w[48] != L'\\')
        return FALSE;
    for (i = 11; i < 47; ++i) {
        if (i == 19 || i == 24 || i == 29 || i == 34) {
            if (w[i] != L'-') return FALSE;
        } else if (!hex_unit(w[i])) {
            return FALSE;
        }
    }
    return TRUE;
}

/* Query the drive's object-manager mapping without opening a DOS path.
   Restrict to a simple physical-volume device form; other local cases may be
   safe, but aliases, SUBST and redirectors are out of this initial subset.
   The first MULTI_SZ entry is the current mapping; historical ones are ignored. */
static inline BOOL direct_device_name(const WCHAR *w) {
    static const WCHAR prefix[] = L"\\Device\\HarddiskVolume";
    size_t i = sizeof(prefix) / sizeof(prefix[0]) - 1;
    if (wcsncmp(w, prefix, i) || !w[i]) return FALSE;
    while (w[i] >= L'0' && w[i] <= L'9') ++i;
    return !w[i] && i > sizeof(prefix) / sizeof(prefix[0]) - 1;
}

static inline BOOL query_mapping(const WCHAR *name, WCHAR *device) {
    DWORD i, n = QueryDosDeviceW(name, device, DH_PARENT_DEVICE_CAP);
    /* Count includes the terminating units. Require intact MULTI_SZ framing
       and only consume the nonempty first entry, the current mapping. Any
       following historical aliases are not used in matching or path opens. */
    if (n < 3 || n > DH_PARENT_DEVICE_CAP ||
        device[n - 2] != L'\0' || device[n - 1] != L'\0')
        return FALSE;
    for (i = 0; i < n - 1; ++i) {
        if (device[i] == L'\0') return i != 0;
    }
    return FALSE;
}

/* This is Microsoft SDK's documented pairing of volume enumeration and
   QueryDosDeviceW. No name from the picker is opened as a DOS filesystem path. */
static inline BOOL unique_local_guid(const WCHAR *device, WCHAR *guid) {
    WCHAR candidate[64] = {0}, mapped[DH_PARENT_DEVICE_CAP] = {0};
    HANDLE scan = FindFirstVolumeW(candidate, (DWORD)(sizeof(candidate) / sizeof(candidate[0])));
    unsigned matches = 0, checked = 0;
    BOOL complete = FALSE;
    if (scan == INVALID_HANDLE_VALUE) return FALSE;
    for (;;) {
        if (++checked > 128 || !direct_guid_root(candidate)) break;
        candidate[DH_PARENT_GUID_LENGTH - 1] = L'\0';
        if (!query_mapping(candidate + 4, mapped)) break;
        candidate[DH_PARENT_GUID_LENGTH - 1] = L'\\';
        if (!wcscmp(device, mapped)) {
            if (++matches != 1) break;
            memcpy(guid, candidate, (DH_PARENT_GUID_LENGTH + 1) * sizeof(guid[0]));
        }
        if (!FindNextVolumeW(scan, candidate, (DWORD)(sizeof(candidate) / sizeof(candidate[0])))) {
            complete = GetLastError() == ERROR_NO_MORE_FILES;
            break;
        }
    }
    return FindVolumeClose(scan) && complete && matches == 1;
}

static inline BOOL allowed_component(const WCHAR *part, size_t count) {
    size_t i;
    if (!count || count > 255 || part[0] == L' ' ||
        part[count - 1] == L' ' || part[count - 1] == L'.')
        return FALSE;
    for (i = 0; i < count; ++i) {
        WCHAR c = part[i];
        if (c < 32 || c == L'/' || c == L'\\' || c == L':' || c == L'?' ||
            c == L'*' || c == L'"' || c == L'<' || c == L'>' || c == L'|')
            return FALSE;
        if (c >= 0xd800 && c <= 0xdbff) {
            if (++i == count || part[i] < 0xdc00 || part[i] > 0xdfff) return FALSE;
        } else if (c >= 0xdc00 && c <= 0xdfff) {
            return FALSE;
        }
    }
    return TRUE;
}

static inline BOOL copy_native_path(const WCHAR *path, WCHAR *out,
                                   size_t *ends, size_t *count) {
    size_t n = 0, start, i;
    if (!path) return FALSE;
    while (n <= DH_PARENT_MAX_PATH && path[n]) ++n;
    if (n <= 3 || n > DH_PARENT_MAX_PATH || !ascii_letters(path[0]) ||
        path[1] != L':' || path[2] != L'\\')
        return FALSE;
    *count = 0;
    for (start = 3, i = 3; i <= n; ++i) {
        if (i != n && path[i] != L'\\') continue;
        if (*count == DH_PARENT_MAX_DEPTH || !allowed_component(path + start, i - start))
            return FALSE;
        ends[(*count)++] = i;
        start = i + 1;
    }
    memcpy(out, path, (n + 1) * sizeof(*out));
    return *count > 0;
}

static inline BOOL real_directory_id(HANDLE h, FILE_ID_INFO *id) {
    FILE_ATTRIBUTE_TAG_INFO tag;
    FILE_ID_INFO observed = {0};
    static const BYTE no_id[16] = {0};
    if (!h || h == INVALID_HANDLE_VALUE || GetFileType(h) != FILE_TYPE_DISK)
        return FALSE;
    if (!GetFileInformationByHandleEx(h, FileAttributeTagInfo, &tag, sizeof(tag)) ||
        (tag.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) == 0 ||
        (tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0)
        return FALSE;
    /* Require both nonzero components conservatively, like the Store's
       authoritative identity shape. Do not copy an unknown ID to the caller. */
    if (!GetFileInformationByHandleEx(h, FileIdInfo, &observed, sizeof(observed)) ||
        observed.VolumeSerialNumber == 0 ||
        memcmp(observed.FileId.Identifier, no_id, sizeof(no_id)) == 0)
        return FALSE;
    *id = observed;
    return TRUE;
}

static inline BOOL same_file(const FILE_ID_INFO *a, const FILE_ID_INFO *b) {
    return a->VolumeSerialNumber == b->VolumeSerialNumber &&
           memcmp(a->FileId.Identifier, b->FileId.Identifier,
                  sizeof(a->FileId.Identifier)) == 0;
}

static inline BOOL supported_volume(HANDLE h) {
    WCHAR fs[16] = {0};
    DWORD flags = 0;
    return GetVolumeInformationByHandleW(h, NULL, 0, NULL, NULL, &flags,
                                         fs, (DWORD)(sizeof(fs) / sizeof(fs[0]))) &&
           !wcscmp(fs, L"NTFS") && (flags & FILE_PERSISTENT_ACLS) != 0;
}

static inline BOOL normalized_name_is(HANDLE h, const WCHAR *spelling, DWORD volume_name) {
    WCHAR returned[DH_PARENT_MAX_PATH + DH_PARENT_DEVICE_CAP + 1];
    const DWORD cap = (DWORD)(sizeof(returned) / sizeof(returned[0]));
    DWORD n = GetFinalPathNameByHandleW(h, returned, cap, FILE_NAME_NORMALIZED | volume_name);
    /* Strict spelling intentionally rejects unexpected aliases and uncertain
       normalization; case is not folded across possibly case-sensitive trees. */
    return n && n < cap && returned[n] == L'\0' && !wcscmp(returned, spelling);
}

static inline HANDLE open_existing_dir(DH_CREATE_FILE3 open3, const WCHAR *path,
                                       BOOL read_control) {
    CREATEFILE3_EXTENDED_PARAMETERS ex = {0};
    DWORD access = FILE_LIST_DIRECTORY | FILE_TRAVERSE | FILE_READ_ATTRIBUTES;
    if (read_control) access |= READ_CONTROL;
    ex.dwSize = sizeof(ex);
    ex.dwFileFlags = FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_DISALLOW_PATH_REDIRECTS;
    /* A real directory access and no delete sharing while held. No share-write
       is not a DACL/reparse-metadata lock. Fail on sharing or open conflicts. */
    return open3(path, access, FILE_SHARE_READ, OPEN_EXISTING, &ex);
}

static inline HANDLE hold_open_dir(DH_A12_WINDOWS_PARENT_FACTS *facts,
                                   DH_CREATE_FILE3 open3, const WCHAR *path,
                                   BOOL read_control) {
    HANDLE h;
    if (facts->held_count >= sizeof(facts->held) / sizeof(facts->held[0]))
        return INVALID_HANDLE_VALUE;
    h = open_existing_dir(open3, path, read_control);
    if (h && h != INVALID_HANDLE_VALUE) facts->held[facts->held_count++] = h;
    return h;
}

static inline void *query_token_data(HANDLE token, TOKEN_INFORMATION_CLASS which,
                                     DWORD *received) {
    DWORD want = 0, actual = 0;
    void *result;
    if (GetTokenInformation(token, which, NULL, 0, &want) ||
        GetLastError() != ERROR_INSUFFICIENT_BUFFER || !want || want > DH_PARENT_TOKEN_MAX)
        return NULL;
    result = HeapAlloc(GetProcessHeap(), 0, want);
    if (!result) return NULL;
    if (!GetTokenInformation(token, which, result, want, &actual) ||
        !actual || actual > want) {
        HeapFree(GetProcessHeap(), 0, result);
        return NULL;
    }
    *received = actual;
    return result;
}

static inline BOOL process_token_without_backup(HANDLE *out) {
    HANDLE token = NULL;
    DWORD size, i;
    TOKEN_PRIVILEGES *p;
    LUID restricted[3];
    /* Do not inspect under an impersonated identity or alter token privileges. */
    if (OpenThreadToken(GetCurrentThread(), TOKEN_QUERY, TRUE, &token)) {
        CloseHandle(token);
        return FALSE;
    }
    if (GetLastError() != ERROR_NO_TOKEN ||
        !OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token))
        return FALSE;
    if (!LookupPrivilegeValueW(NULL, L"SeBackupPrivilege", &restricted[0]) ||
        !LookupPrivilegeValueW(NULL, L"SeRestorePrivilege", &restricted[1]) ||
        !LookupPrivilegeValueW(NULL, L"SeTakeOwnershipPrivilege", &restricted[2])) {
        CloseHandle(token);
        return FALSE;
    }
    p = query_token_data(token, TokenPrivileges, &size);
    if (!p) {
        CloseHandle(token);
        return FALSE;
    }
    if (size < offsetof(TOKEN_PRIVILEGES, Privileges) ||
        p->PrivilegeCount > (size - offsetof(TOKEN_PRIVILEGES, Privileges)) /
                            sizeof(p->Privileges[0])) {
        HeapFree(GetProcessHeap(), 0, p);
        CloseHandle(token);
        return FALSE;
    }
    for (i = 0; i < p->PrivilegeCount; ++i) {
        unsigned j;
        if (!(p->Privileges[i].Attributes & SE_PRIVILEGE_ENABLED)) continue;
        for (j = 0; j < sizeof(restricted) / sizeof(restricted[0]); ++j) {
            LUID v = p->Privileges[i].Luid;
            if (v.LowPart == restricted[j].LowPart && v.HighPart == restricted[j].HighPart) {
                HeapFree(GetProcessHeap(), 0, p);
                CloseHandle(token);
                return FALSE;
            }
        }
    }
    HeapFree(GetProcessHeap(), 0, p);
    *out = token;
    return TRUE;
}

static inline BOOL observe_strict_parent_dacl(HANDLE h, PSID user) {
    PSID owner = NULL;
    PACL dacl = NULL;
    PSECURITY_DESCRIPTOR sd = NULL;
    SECURITY_DESCRIPTOR_CONTROL control = 0;
    ACL_SIZE_INFORMATION acl;
    DWORD revision = 0, i;
    BOOL present = FALSE, defaulted = FALSE, applies_here = FALSE, ok = FALSE;
    if (!user || !IsValidSid(user)) return FALSE;
    if (GetSecurityInfo(h, SE_FILE_OBJECT,
                       OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
                       &owner, NULL, &dacl, NULL, &sd) != ERROR_SUCCESS)
        goto done;
    if (!sd || !IsValidSecurityDescriptor(sd) || !owner || !IsValidSid(owner) ||
        !EqualSid(owner, user) ||
        !GetSecurityDescriptorControl(sd, &control, &revision) ||
        (control & SE_DACL_PROTECTED) == 0 ||
        !GetSecurityDescriptorDacl(sd, &present, &dacl, &defaulted) ||
        !present || !dacl || defaulted || !IsValidAcl(dacl) ||
        !GetAclInformation(dacl, &acl, sizeof(acl), AclSizeInformation) ||
        !acl.AceCount || acl.AceCount > 64)
        goto done;
    for (i = 0; i < acl.AceCount; ++i) {
        const ACCESS_ALLOWED_ACE *ace;
        void *item = NULL;
        PSID sid;
        DWORD room;
        if (!GetAce(dacl, i, &item) || !item) goto done;
        ace = item;
        /* No groups (including SYSTEM), deny/conditional/inherited/unknown ACEs.
           This accepts a deliberately small private subset, not every safe ACL. */
        if (ace->Header.AceType != ACCESS_ALLOWED_ACE_TYPE ||
            (ace->Header.AceFlags & ~(OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE |
                                     NO_PROPAGATE_INHERIT_ACE | INHERIT_ONLY_ACE)) != 0 ||
            ace->Header.AceSize < offsetof(ACCESS_ALLOWED_ACE, SidStart) + 8)
            goto done;
        room = (DWORD)(ace->Header.AceSize - offsetof(ACCESS_ALLOWED_ACE, SidStart));
        sid = (PSID)&ace->SidStart;
        /* SID byte count is 8 + four bytes per subauthority. Bound it to the
           validated ACE before asking the SDK to inspect or compare the SID. */
        if (8u + 4u * ((const BYTE *)sid)[1] > room ||
            !IsValidSid(sid) || !EqualSid(sid, user))
            goto done;
        if (!(ace->Header.AceFlags & INHERIT_ONLY_ACE) && ace->Mask)
            applies_here = TRUE;
    }
    ok = applies_here;
done:
    if (sd) LocalFree(sd);
    return ok;
}

static inline BOOL remember_held_id(DH_A12_WINDOWS_PARENT_FACTS *facts, const FILE_ID_INFO *id) {
    size_t i = facts->picked.count;
    if (i >= DH_A12_CHAIN_CAP || facts->held_count != i + 1) return FALSE;
    facts->picked.at[i].volume = id->VolumeSerialNumber;
    memcpy(facts->picked.at[i].object, id->FileId.Identifier, sizeof(facts->picked.at[i].object));
    ++facts->picked.count;
    return TRUE;
}

/* Only a source/race-limited observation. Borrowed exclusions must stay held,
   and no renderer, URL, text IPC or executable entry may call this seam. We
   do not attest ancestor ACLs, future exclusivity, stage, rename, or consent.
   On refusal no facts can be used; on successful observation slot owns handles.
   Native 24H2/2025 compatibility and races are not qualified by this source. */
static inline DH_PARENT_RESULT observe_native_selected_parent(
    const DH_A12_NATIVE_PARENT_INPUT *native, DH_A12_WINDOWS_PARENT_FACTS **slot) {
    WCHAR selected[DH_PARENT_MAX_PATH + 1];
    WCHAR drive[3], device[DH_PARENT_DEVICE_CAP] = {0}, current[DH_PARENT_DEVICE_CAP] = {0};
    WCHAR guid[64] = {0};
    WCHAR spelling[DH_PARENT_MAX_PATH + DH_PARENT_GUID_LENGTH + 1];
    WCHAR branch[DH_PARENT_MAX_PATH + DH_PARENT_GUID_LENGTH + 1];
    WCHAR nt_branch[DH_PARENT_MAX_PATH + DH_PARENT_DEVICE_CAP + 1];
    size_t ends[DH_PARENT_MAX_DEPTH], depth = 0, i, root_len, nt_len;
    FILE_ID_INFO root_id, project_id, store_id, id;
    DH_CREATE_FILE3 open3;
    DH_A12_WINDOWS_PARENT_FACTS *facts = NULL;
    HANDLE root, at = INVALID_HANDLE_VALUE;
    HANDLE token = NULL;
    TOKEN_USER *user = NULL;
    DWORD user_size = 0;
    DH_PARENT_RESULT result = DH_PARENT_REFUSED;
    if (!native || !slot || *slot || !copy_native_path(native->native_parent,
                                                        selected, ends, &depth))
        return result;
    open3 = create_file3_if_present();
    if (!open3) return DH_PARENT_UNAVAILABLE;
    if (!real_directory_id(native->project_root, &project_id) ||
        !real_directory_id(native->store_root, &store_id))
        return result;
    drive[0] = selected[0];
    drive[1] = L':';
    drive[2] = L'\0';
    if (!query_mapping(drive, device) || !direct_device_name(device) ||
        !unique_local_guid(device, guid) || GetDriveTypeW(guid) != DRIVE_FIXED ||
        !process_token_without_backup(&token))
        return result;
    user = query_token_data(token, TokenUser, &user_size);
    if (!user || user_size < sizeof(TOKEN_USER)) goto done;
    facts = HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, sizeof(*facts));
    if (!facts) goto done;
    facts->thread = GetCurrentThreadId();
    root = hold_open_dir(facts, open3, guid, FALSE);
    nt_len = wcslen(device);
    memcpy(nt_branch, device, nt_len * sizeof(nt_branch[0]));
    nt_branch[nt_len++] = L'\\';
    nt_branch[nt_len] = L'\0';
    if (!real_directory_id(root, &root_id) || !normalized_name_is(root, guid, VOLUME_NAME_GUID) ||
        !normalized_name_is(root, nt_branch, VOLUME_NAME_NT) || !supported_volume(root) ||
        same_file(&root_id, &project_id) || same_file(&root_id, &store_id) ||
        !remember_held_id(facts, &root_id))
        goto done;
    root_len = wcslen(guid);
    memcpy(spelling, guid, root_len * sizeof(guid[0]));
    memcpy(spelling + root_len, selected + 3, (wcslen(selected + 3) + 1) * sizeof(selected[0]));
    for (i = 0; i < depth; ++i) {
        size_t tail = ends[i] - 3;
        size_t cut = root_len + tail;
        memcpy(branch, spelling, cut * sizeof(branch[0]));
        branch[cut] = L'\0';
        memcpy(nt_branch + nt_len, selected + 3, tail * sizeof(nt_branch[0]));
        nt_branch[nt_len + tail] = L'\0';
        at = hold_open_dir(facts, open3, branch, i == depth - 1);
        if (!real_directory_id(at, &id) || id.VolumeSerialNumber != root_id.VolumeSerialNumber ||
            same_file(&id, &project_id) || same_file(&id, &store_id) ||
            !normalized_name_is(at, branch, VOLUME_NAME_GUID) ||
            !normalized_name_is(at, nt_branch, VOLUME_NAME_NT) || !remember_held_id(facts, &id))
            goto done;
    }
    /* Ensure the originally observed drive mapping still agrees; not a lock
       on the alias. Check rights on the retained object, never reopen by name. */
    if (!query_mapping(drive, current) || wcscmp(device, current) ||
        !supported_volume(at) || !observe_strict_parent_dacl(at, user->User.Sid))
        goto done;
    if (!dh_a12_parent_chain_valid(&facts->picked)) goto done;
    *slot = facts;
    facts = NULL;
    result = DH_PARENT_OBSERVED_UNQUALIFIED;
done:
    if (user) HeapFree(GetProcessHeap(), 0, user);
    if (token) CloseHandle(token);
    if (facts) dh_a12_windows_parent_facts_discard(&facts);
    return result;
}
#endif

/* Private same-process connection to the UI-owned selection. No string or
   directory handle leaves the native owner, including after a positive check.
   Older SDK/OS has no fallback. An observed ACL is NOT a frozen ACL. */
BOOL dh_a12_pin_picked_parent(DH_A12_WINDOWS_SELECTION *s) {
#if defined(FILE_FLAG_DISALLOW_PATH_REDIRECTS) && defined(_WIN32_WINNT) && _WIN32_WINNT >= 0x0602
    DH_A12_NATIVE_PARENT_INPUT native;
    if (!s || s->thread != GetCurrentThreadId() || s->original_parent) return FALSE;
    native.native_parent = s->parent_display;
    native.project_root = s->project_root;
    native.store_root = s->store_root;
    return observe_native_selected_parent(&native, &s->original_parent) == DH_PARENT_OBSERVED_UNQUALIFIED;
#else
    (void)s; return FALSE;
#endif
}

BOOL dh_a12_recheck_picked_parent(const DH_A12_WINDOWS_SELECTION *s) {
#if defined(FILE_FLAG_DISALLOW_PATH_REDIRECTS) && defined(_WIN32_WINNT) && _WIN32_WINNT >= 0x0602
    DH_A12_NATIVE_PARENT_INPUT native;
    DH_A12_WINDOWS_PARENT_FACTS *fresh = NULL;
    const DH_A12_WINDOWS_PARENT_FACTS *held;
    DH_A12_PARENT_CHAIN now = {0};
    size_t i;
    BOOL same = FALSE;
    if (!s || s->thread != GetCurrentThreadId() || !(held = s->original_parent) ||
        held->thread != s->thread || held->held_count != held->picked.count ||
        held->held_count > DH_A12_CHAIN_CAP) return FALSE;
    native.native_parent = s->parent_display;
    native.project_root = s->project_root;
    native.store_root = s->store_root;
    if (observe_native_selected_parent(&native, &fresh) != DH_PARENT_OBSERVED_UNQUALIFIED) return FALSE;
    for (i = 0; i < held->held_count; ++i) {
        FILE_ID_INFO id;
        if (!real_directory_id(held->held[i], &id)) goto done;
        now.at[i].volume = id.VolumeSerialNumber;
        memcpy(now.at[i].object, id.FileId.Identifier, sizeof(now.at[i].object));
        ++now.count;
    }
    same = dh_a12_same_reviewed_chain(&held->picked, &now, &fresh->picked);
done:
    if (!dh_a12_windows_parent_facts_discard(&fresh)) same = FALSE;
    return same;
#else
    (void)s; return FALSE;
#endif
}
