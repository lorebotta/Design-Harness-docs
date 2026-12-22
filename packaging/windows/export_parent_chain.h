#ifndef DESIGN_HARNESS_PRIVATE_EXPORT_PARENT_CHAIN_H
#define DESIGN_HARNESS_PRIVATE_EXPORT_PARENT_CHAIN_H
/* Portable comparison of observations, not a way to acquire or grant a
   directory. Only the SDK adapter populates these records from held handles. */
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define DH_A12_CHAIN_CAP 33u /* direct volume root and at most 32 components */
typedef struct {
    uint64_t volume;
    unsigned char object[16];
} DH_A12_PARENT_ID;
typedef struct {
    size_t count;
    DH_A12_PARENT_ID at[DH_A12_CHAIN_CAP];
} DH_A12_PARENT_CHAIN;

static inline int dh_a12_parent_id_equal(const DH_A12_PARENT_ID *a, const DH_A12_PARENT_ID *b) {
    return a->volume == b->volume && memcmp(a->object, b->object, sizeof(a->object)) == 0;
}

/* The ordering matters: equality of the last directory is not equality of
   the route the user reviewed. Require valid distinct, same-volume IDs for
   every level of the physically held hierarchy. Never compare struct padding. */
static inline int dh_a12_parent_chain_valid(const DH_A12_PARENT_CHAIN *c) {
    static const unsigned char zero[16] = {0};
    size_t i, j;
    if (!c || c->count < 2 || c->count > DH_A12_CHAIN_CAP || !c->at[0].volume) return 0;
    for (i = 0; i < c->count; ++i) {
        if (c->at[i].volume != c->at[0].volume || !memcmp(c->at[i].object, zero, sizeof(zero))) return 0;
        for (j = 0; j < i; ++j) if (dh_a12_parent_id_equal(&c->at[j], &c->at[i])) return 0;
    }
    return 1;
}

static inline int dh_a12_same_reviewed_chain(const DH_A12_PARENT_CHAIN *picked,
    const DH_A12_PARENT_CHAIN *still_held, const DH_A12_PARENT_CHAIN *reopened) {
    size_t i;
    if (!dh_a12_parent_chain_valid(picked) || !still_held || !reopened ||
        still_held->count != picked->count || reopened->count != picked->count) return 0;
    for (i = 0; i < picked->count; ++i) {
        if (!dh_a12_parent_id_equal(&picked->at[i], &still_held->at[i]) ||
            !dh_a12_parent_id_equal(&picked->at[i], &reopened->at[i])) return 0;
    }
    return 1;
}
#endif
