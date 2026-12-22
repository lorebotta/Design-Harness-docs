# How to verify the acceptance flows

[Italiano](../acceptance-results.md)

Use a temporary project with made-up data. The result refers to the binary, browser and platform actually tried; having these tests in the repository is not a certification.

| Case | Observable check |
|---|---|
| T1 · Studio | Open the Library project sheet and check a made-up contact destination without sending messages. |
| T2 · Agenda | Tell apart two appointments with the same name by time and address; check the empty state. |
| T3 · Shop | Refuse a sold-out variant, add the valid one and return to the right product. |
| T4 · Portfolio | Open a series from the keyboard and find the focus again on the way back. |
| T5 · Catalogue | Follow the deep link, tell SKU and filter apart, check the reset and the refusal of the wrong variant. |

See [the fixtures](../../tests/acceptance/facts/), [the flows](../../tests/acceptance/flows.mjs) and [how to prepare the kit](../../packaging/README.md). The pages under test are in Italian. After the preparation, set `DESIGN_HARNESS_BIN` to the installed launcher and run `node tests/acceptance/run-cli.mjs --external-assets` from the root. For a release binary that is not installed, also set `DESIGN_HARNESS_RESOURCES` to the root of the complete checkout. Always verify snapshot and destination; no action on real users or services.
