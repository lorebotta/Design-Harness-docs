# Worked example for testing the full pipeline

This fictional scenario tests the specifications. All screens and outcomes described here are hypothetical.

[Separate visual exercise](../../knowledge/fixtures/photo-agenda/README.md) with different times and static links. This illustrates hierarchy only. T2 still requires real navigation and a check of the destination.

## Minimal brief

“I’m a photographer. I want to see upcoming shoots and open client details from my phone too.”

- **Product.** Identify the next session and location. Freeze fixtures at 10 am on December 15, Europe/Rome time. The 2 pm and 5 pm shoots have clients with identical names. The next day is empty. Use synthetic addresses.
- **Research.** Use a schedule for ordering, a departures board for spotting times and places, and a contact sheet for visual recognition. A monthly calendar hiding the action is a counterexample. Keep only relevant relationships.
- **Alternatives.** A shows the next job at full width with the daily sequence. B uses a chronological schedule and side detail panel. C organizes proofs by client. Changing B’s typeface alone cannot create a distinct D.
- **Selection.** Test all three layouts without photos. Reject C if same-name clients become indistinguishable. Prefer B if it makes time and address quicker to find in both formats. If reversing order changes the result, apply the access evidence in 16. Never hard-code a winner.
- **Implementation.** Use a desktop list with persistent details and a dedicated mobile detail screen returning to the same entry. Keep URLs stable. Include date and time in accessible names. Omit revenue charts.
- **Critique.** A revision shows more images but loses focus on return. Reject it, retain the previous version and verify the isolated fix. Show the next available date on empty pages.
- **Exit.** A missing browser after implementation means OPEN if the proposal can be verified later. A confirmed incorrect address means FAIL. PASS requires evidence for the exact selected snapshot.

```xml
<report_example><![CDATA[
{"run":"r1","candidate":"b1","state":"completed","verdict":"OPEN",
 "applied":false,"known_cost":null,"blocking":[],
 "missing":["mobile-keyboard-retest"],"resume_from":"capture",
 "evidence":["shot-23","flow-7"],"selected_by":"system"}
]]></report_example>
```

[English index](README.md) · [Originale italiano](../35-esempio-completo.md)
