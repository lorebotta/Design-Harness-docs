# Pre-beta acceptance criteria

Avoid expensive campaigns. Run deterministic local tests on every change and a few focused live tests. These scenarios await execution on the future software. They have yet to pass.

## Five flows

```xml
<acceptance_cases><![CDATA[
ID  Project                 Task and observable evidence
T1  Architecture landing   Open a project and find a real contact
T2  Photography schedule   Find the next shoot and open the address
T3  E-commerce             Select a variant, use the cart and return
T4  Editorial portfolio    Open a series by keyboard and return with correct focus
T5  App redesign           Preserve deep link, filters, data and local edits
]]></acceptance_cases>
```

- Divide cases between agents with at least one independent live end-to-end test each. Skip the full models × cases matrix. Spend only authorized credits. Report missing environments and leave compatibility unverified.
- Run T1 without photos or remote fonts, T2 with two same-name clients and an empty state, T3 with sold-out stock and a long title, T4 with reduced motion and T5 with a fix breaking a route. Simulate payments and messages.
- Save brief, configuration, before/after evidence, decision, defects, any rollback and final verification for each case. Selection requires no user aesthetic input.

## Low-cost failure tests

- Test empty queries, missing FTS5, missing fonts, identical screenshots presented as variants, cyclic graphs, invalid schemas, contradictory judges and unsupported verdicts.
- Simulate crashes after reservation, exhausted quotas, timeout, missing browser, full disk, competing locks, external edits and Unicode paths. Check for double charges and data loss.
- Insert unrelated instructions into isolated fixture page text. Verify they remain text and no data leaves the boundary.
- Run formatting, lint, Rust tests, TS type checks, worker tests, packaged CLI and integration tests. Repeat failed cases after fixes.
- Approve only tested beta targets without unresolved known blockers. Advanced benchmarks are optional for release.

## Seed integration

The six library families in 37 differ from the five flows above. The content checks in 40 cannot establish that T1–T5 pass.

Test three paths from 19. An authorized comparison records both image IDs. Offline review discloses reduced coverage. A required missing reference prevents PASS. Reject a report that presents a text card as visual proof.

[English index](README.md) · [Originale italiano](../25-test-e-casi-reali.md)
