# Module integration rules

Each phase has its own contract. Never send the entire project state to a single invocation. Give each input a size limit and version reference.

```xml
<phase_contracts><![CDATA[
phase       minimum input                        verifiable output
brief       brief and relevant files             requirements with IDs, facts, assumptions and evidence
research    task, rights and constraints         sources, roles and justified uses
concepts    requirements and reference entries   theses, differences, costs and risks
prototypes  idea, content and fixtures           snapshot, graph and screenshots
arena       anonymized pair and goal             comparative verdict and references
implement   chosen direction and invariants      isolated diff and asset manifest
capture     snapshot, route, state and viewport  images, DOM, accessibility and traces
critique    evidence and rubric                  localized defects and confirmation tests
decide      checks and comparison with best      deterministic decision and reason
finalize    snapshot, coverage and rights        verdict, report, patch and diagnostics
]]></phase_contracts>
```

## Identity, versions and conflicts

- Trace each piece of evidence through `run → candidate → snapshot → route/state → viewport → artifact`. Decisions may cite multiple candidates. Each piece of evidence belongs to exactly one snapshot. Reject mismatched evidence.
- Code changes create a child ID and preserve the parent. Each capture has its own ID. Never promote a candidate based on another ID’s render.
- `completed` means the request finished, even with OPEN. Running `resume` on OPEN creates a linked run with reconciled fingerprints and remaining quota. Running `resume` on `paused` continues the same run. Never reset limits without consent.
- `verify` reads the project without editing and produces a new report. `apply` explicitly checks PASS, authorized scope, snapshot, patch origin and conflicts.
- Keep aesthetic comparisons separate from technical checks. If the judge says an action is reachable but the test fails, preserve the conflicting evidence and apply FAIL.
- If an error prevents a check after valid generation, missing verification means OPEN. A corrupt protocol or unreadable store means ERROR. Missing evidence can never yield PASS.

[English index](README.md) · [Originale italiano](../36-contratti-e-invarianti.md)
