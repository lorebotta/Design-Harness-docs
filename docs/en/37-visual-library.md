# Visual library · seed v1

Load the [manifest](../../knowledge/manifest.json) automatically. The user supplies a product goal. The system handles source selection, visual direction, typography and color. [Browse the pairs](../../knowledge/GALLERY.md) or open the [offline gallery](../../knowledge/index.html) after extraction.

## What the library contains

- 54 external source cards cover agency case studies, product documentation, patterns, standards and UX research. These are annotated text records. They include no visual measurements of professional sites.
- Extract patterns by task and context, such as comparing amounts, recovering focus or understanding a total. A sector alone cannot determine a style.
- 18 original teaching pairs provide 36 local HTML variants. Each variant includes two screenshots and corresponding DOM graphs for critique and debugging. No human panel has rated their quality.

## Selection

- Match task, surface, constraints and purpose of the reference. Separate composition, scale, type, density, imagery, motion and copy. Reassign direct or cross-domain roles for each brief. Keep negative examples separate.
- Select 3–6 useful records. Aim for a relevant direct example, a cross-domain analogue and a labeled counterexample for review. Explain missing coverage. Preserve a coherent identity based on the product.
- Treat external cards as leads. Open the source, verify provenance and obtain authorized visual evidence before making a visual comparison. Offline, disclose the scope of local evidence. Never claim a comparison against professional work from fixture images.
- Explain the solution, its rationale and its effect. Avoid reproducing distinctive layouts, text or assets. Keep captures and graphs local. With authorized access, extend coverage without requiring a paid service.

## Acceptance

Find examples by task without prompting for an aesthetic. Separate roles, omit unavailable signals, cite selected IDs and describe what transfers. Tags and geometric proxies cannot establish aesthetic quality.

## Real sites studied during the work

`knowledge/references/live.json` lists published sites designed by people, chosen by looking at each one. `knowledge/references/themes.json` sorts them into families (macro) and trades (micro), with the words people use for them. Each entry holds an address, trades, one lesson and our own note on what to look at, in Italian (`study`) and English (`study_en`). `award` repeats the recognition read in the public Awwwards listing: SOTD, SOTM and SOTY are site of the day, month and year, HM an honourable mention, AH the project's list. Where it is missing, the choice is only ours.

The repository contains no pictures of those sites. When needed, the user's computer opens the page, respects `robots.txt`, photographs the opening and four moments of the scroll, and shows the board to the AI. A site that refuses, is slow or has changed for the worse is skipped. Boards stay in the temporary folder and never enter the result.

Each job alternates sites of the same trade with sites of other trades that each teach something different. They are not repeated in the next round.

**Excluded sources.** Pinterest forbids automated reading to everyone. Dribbble mostly holds concepts that were never built. 21st.dev collects almost only software components. Mobbin is useful for apps: a few names were taken, no screens.

**To add a site:** open it, look at all of it, write what it teaches in one sentence, pick trades from `themes.json`. The test `references_fit_the_subject_and_never_repeat` checks addresses, themes and that every trade has at least three sites. Sites change: one awarded domain now belongs to a casino. The list needs another look from time to time.

[English index](README.md) · [Originale italiano](../37-biblioteca-visiva.md)
