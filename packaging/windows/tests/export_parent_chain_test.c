/* SDK-free fixtures for the physical identity comparison actually called by
   export_parent_facts.c. Not a Windows handle, ACL, dialog or writer test. */
#include "../export_parent_chain.h"
#include <stdio.h>

static DH_A12_PARENT_CHAIN chain(size_t n) {
    DH_A12_PARENT_CHAIN out = {0};
    size_t i;
    out.count = n;
    for (i = 0; i < n && i < DH_A12_CHAIN_CAP; ++i) {
        out.at[i].volume = UINT64_C(0x7000000000000301);
        out.at[i].object[0] = (unsigned char)(i + 1);
        out.at[i].object[15] = 0xa5;
    }
    return out;
}

#define CASE(label, expression) do { \
    if (!(expression)) { fprintf(stderr, "FAIL %s\n", label); return 1; } \
    printf("PASS %s\n", label); \
} while (0)

int main(void) {
    DH_A12_PARENT_CHAIN a = chain(3), b = a, c = a;
    DH_A12_PARENT_ID swap;
    CASE("same ordered physical chain", dh_a12_same_reviewed_chain(&a, &b, &c));
    a = chain(DH_A12_CHAIN_CAP); b = a; c = a;
    CASE("maximum documented depth", dh_a12_same_reviewed_chain(&a, &b, &c));
    a = chain(2); b = a; c = a;
    CASE("volume and one folder", dh_a12_same_reviewed_chain(&a, &b, &c));
    a = chain(3); b = a; c = a; c.at[1].object[15] ^= 0x80;
    CASE("new hierarchy with same leaf refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    c = a; c.at[2].object[15] ^= 0x80;
    CASE("new leaf with same spelling refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    c = a; b.at[1].object[7] = 1;
    CASE("inconsistent retained handle refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    b = a; c = a; c.at[0].volume ^= UINT64_C(1) << 60;
    CASE("volume mismatch is not truncated", !dh_a12_same_reviewed_chain(&a,&b,&c));
    c = a; swap = c.at[0]; c.at[0] = c.at[1]; c.at[1] = swap;
    CASE("reordered equal ID set refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    c = a; --c.count;
    CASE("fresh hierarchy shorter refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    c = a; ++b.count;
    CASE("retained count changed refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    a = chain(3); a.at[1].volume = 0; b = a; c = a;
    CASE("unknown volume refused even if repeated", !dh_a12_same_reviewed_chain(&a,&b,&c));
    a = chain(3); a.at[1].volume++; b = a; c = a;
    CASE("cross-volume chain refused even if repeated", !dh_a12_same_reviewed_chain(&a,&b,&c));
    a = chain(3); memset(a.at[2].object,0,sizeof(a.at[2].object)); b = a; c = a;
    CASE("zero object ID refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    a = chain(3); a.at[2]=a.at[0]; b = a; c = a;
    CASE("repeated object refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    a = chain(1); b = a; c = a;
    CASE("drive root alone refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    a = chain(DH_A12_CHAIN_CAP+1); b = a; c = a;
    CASE("oversize record refused", !dh_a12_same_reviewed_chain(&a,&b,&c));
    CASE("missing evidence refused", !dh_a12_same_reviewed_chain(NULL,&b,&c));
    return 0;
}
