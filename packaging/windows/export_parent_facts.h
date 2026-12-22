#ifndef DESIGN_HARNESS_PRIVATE_EXPORT_PARENT_FACTS_H
#define DESIGN_HARNESS_PRIVATE_EXPORT_PARENT_FACTS_H

#include <windows.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Internal, unlinked observation; no grant or writer capability. No public
   constructor, path/handle getter, serialization, or cross-process transfer. */
typedef struct dh_a12_windows_parent_facts DH_A12_WINDOWS_PARENT_FACTS;

/* Same owning thread only. On a wrong-thread call the caller must leave the
   slot for the owner. Successful disposal clears the slot, including NULL. */
BOOL WINAPI dh_a12_windows_parent_facts_discard(DH_A12_WINDOWS_PARENT_FACTS **slot);

#ifdef __cplusplus
}
#endif
#endif
