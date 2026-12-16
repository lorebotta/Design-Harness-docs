# Revision, best version selection and exit

## Choosing an intervention

- Use `repair` for a local defect, `restructure` for flawed hierarchy, `pivot` for an unsuitable thesis and `restore` when a fix breaks something else. Identify findings addressed and invariants for every intervention.
- Snapshot content and code before changes. Recapture changed surfaces and repeat the primary flow. Run full verification on the delivery candidate.
- Rank mandatory requirements first, regressions second and verified preference third. A blocker-free candidate beats one introducing blockers. Visual improvements cannot compensate for breaking a requirement.
- When gains are ambiguous, retain the simpler tested version. After two attempts without progress, switch strategies or stop. Restoration preserves the counter. Move the best-version flag from old to new in one transaction.

## Final rule

```xml
<exit_codes><![CDATA[
0  PASS   all mandatory checks complete on the final version, no blockers
0  INFO   informational operation complete, no implied approval
1  FAIL   demonstrated unresolved blocker
2  ERROR  startup or protocol failure, inconsistent data, technical error
3  OPEN   insufficient coverage, material uncertainty or exhausted budget
130       user cancellation, checkpoint and cancelled state
]]></exit_codes>
```

- Cancellation and fatal technical errors take precedence. In reliable checks, demonstrated defects outweigh missing checks. Quota exhaustion alone cannot turn verified work into FAIL.
- Missing mandatory requirements, inert primary controls, illegible essential content, impossible required navigation, broken critical assets, invented business data or severe regressions prevent PASS. Major issues affecting the primary task remain open until corrected or verified.
- PASS for `create/redesign` requires reviewed sources, genuine alternatives, independent visual evidence, a decisive comparison and technical verification. On existing projects `verify` can certify only the specified checks. Technical outcomes alone cannot certify taste.
- For `create/redesign`, report reference coverage per [19](19-critique-and-rubrics.md) separately from the concept vote. Missing a required comparison blocks PASS. Fixture-only coverage cannot substantiate professional parity.
- Report version, evidence, assumptions, limits, known costs, separate application outcome and outstanding work. Avoid broad superiority or compliance claims.

[English index](README.md) · [Originale italiano](../20-ottimizzazione-e-verdetto.md)
