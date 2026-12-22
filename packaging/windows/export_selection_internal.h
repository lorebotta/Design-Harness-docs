#ifndef DESIGN_HARNESS_PRIVATE_EXPORT_SELECTION_INTERNAL_H
#define DESIGN_HARNESS_PRIVATE_EXPORT_SELECTION_INTERNAL_H
/* Private to the two SDK implementation files. No wire format, constructor,
   path accessor or write authority. The opaque owner and the pinned ancestor
   handles stay in the same process, on the window thread until disposal. */
#include "export_dialog.h"
#include "export_parent_facts.h"
#define DH_A12_ID_LENGTH 128
#define DH_A12_HEX_LENGTH 64
#define DH_A12_LEAF_LENGTH 120
#define DH_A12_PATH_LENGTH 320
struct dh_a12_windows_selection {
    HWND owner;
    DWORD thread;
    UINT_PTR marker;
    BOOL awaiting_confirmation;
    HANDLE project_root, store_root; /* owned non-inheritable read-attribute duplicates */
    DH_A12_WINDOWS_PARENT_FACTS *original_parent;
    uint32_t revision;
    WCHAR project[DH_A12_ID_LENGTH + 1];
    WCHAR session[DH_A12_ID_LENGTH + 1];
    WCHAR run[DH_A12_ID_LENGTH + 1];
    WCHAR snapshot[DH_A12_HEX_LENGTH + 1];
    WCHAR manifest[DH_A12_HEX_LENGTH + 1];
    WCHAR leaf[DH_A12_LEAF_LENGTH + 1];
    WCHAR parent_display[DH_A12_PATH_LENGTH + 1];
};

/* Neither operation accepts a filesystem spelling supplied by a caller. The
   picker's retained label locates a candidate; native handle IDs identify it. */
BOOL dh_a12_pin_picked_parent(DH_A12_WINDOWS_SELECTION *selection);
BOOL dh_a12_recheck_picked_parent(const DH_A12_WINDOWS_SELECTION *selection);
#endif
