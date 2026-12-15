# From brief to testable criteria

Review the goal, existing routes and components, sample data, local instructions, brand constraints, assets and reported issues in that order. Read only necessary files. Never run scripts from unfamiliar repositories just to discover their behavior.

## Product contract

```xml
<product_example><![CDATA[
{"goal":"Find and open the next photo shoot",
 "audience":"freelance photographer","frequency":"daily","locale":"it-IT",
 "primary_flow":["open schedule","select shoot","view address"],
 "requirements":[{"id":"P1","fact":"The next shoot must be accessible from the home page",
  "evidence":"brief","check":"open-next-job"}],
 "invariants":["preserve client URLs"],
 "assumptions":["today’s jobs precede future ones"],
 "unknowns":["thumbnail availability"]} 
]]></product_example>
```

- Separate facts, assumptions and unknowns. Give each requirement an ID, evidence and a verification action. Fix data, language, clock, time zone and initial state for fair comparisons.
- For redesigns record the baseline, key paths, accessible names, deep links, error states and existing differences. Keep local fixes within the existing identity.
- Write copy first using concrete product terms. Test long text, plurals, dates, currencies, accented characters, addresses and missing content. Test right-to-left scripts where applicable.
- Copy should explain actions and consequences. “Open the 2 pm shoot” helps. “Bring your creativity to life” offers no help finding the address.
- Clearly label synthetic test fixtures. Never fabricate reviews, customer logos, awards, availability, sales figures or prices for publication. Remove unnecessary blocks with missing facts or flag the dependency.
- Frame the design question before research. “How can photographers find an appointment on the go?” yields different references from “premium dashboard for creatives.”

[English index](README.md) · [Originale italiano](../11-prodotto-e-contenuti.md)
