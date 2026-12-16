# Independent critique and visual evidence

Show reviewers the result before the code. First describe what is visible and which action appears primary. Only then reveal graph, requirements and technical evidence. Compare professional references within their specific roles.

## Initial rubric

```xml
<rubric_weights><![CDATA[
dimension                 landing  app  commerce
relevance and UX              18     27     26
composition                  24     17     18
identity                     20     10     12
typography                   13     12     10
assets and content            13      8     19
coherence                      7     16      8
interactions                   5     10      7
]]></rubric_weights>
```

- Use heuristic weights to prioritize issues. Select by surface rather than applying one profile across the site. Adapt the landing profile for editorial or portfolio pages and document why. Avoid penalizing restrained operational consoles.
- Score 0–4. Zero blocks the goal, 1 confuses, 2 works with friction, 3 is clear and consistent, and 4 addresses the task exceptionally well with concrete evidence. Use null for unobservable elements. Track inapplicable dimensions separately.
- Optionally show `100 × sum(weight × score) / (4 × sum(evaluated weights))` alongside coverage. Compare totals only with equivalent coverage. Scores cannot confer PASS.
- Prepare small original critique examples with bounding boxes and consequences. Avoid training the judge to approve by default. Request at most five priority findings per round. Never invent issues to fill the quota.

```xml
<finding><![CDATA[
{"id":"F4","severity":"major","requirement":"P1","proof":"shot-23",
 "node":"open","viewport":[390,844],"region":[32,145,176,44],
 "observation":"Three identical links fail to identify the shoot",
 "impact":"Users may open the wrong client",
 "change":"Add a name and time to each link",
 "retest":"Check distinct names via keyboard and accessibility tree"}
]]></finding>
```

- Recurrence warrants investigation before calling something a defect. Separate taste, usability, fidelity and originality. Record disagreements and cases where no intervention is justified.

## Comparison against a real product

- After blind selection, compare the finalist and the implemented screen with an authorized capture of a professional product in the same category when available. Match task, state and viewport. Keep this separate from the comparison between concepts and the fidelity check against the winner.
- Record both evidence IDs, reference ID and intended role. Examine composition, type, spacing, hierarchy, density, identity, asset quality and interaction. Mark unavailable signals as unknown. Support interaction claims with a trace.
- Separate deliberate differences from defects. For a generic pattern, name what it displaces and test a structural change. For example, put the next booking above summary statistics and verify that both namesakes remain distinguishable.
- Record `professional`, `fixture_only` or `unavailable` in the report. An external URL alone cannot count as a visual comparison. Missing mandatory evidence leaves that check OPEN under 20. Otherwise disclose the gap and continue offline with the independent review.

[English index](README.md) · [Originale italiano](../19-critica-e-rubriche.md)
