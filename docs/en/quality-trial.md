# Quality trial: five sites, with and without the harness

[Italiano](../prova-qualita.md)

**22 December 2026.** Five real sites from different trades, redesigned twice by the same AI (Codex, `gpt-6.3-astra`, medium effort) with the same request: “Redesign my site”, in Italian. The version **without** the harness received the same screens, the same texts, the logo and the photos the harness had collected, and could work freely in its folder.

## The vote

The judgement belongs to the user, on a page without labels and in random order. **The user voted and their conclusion is that the design quality is not enough yet.** The detail of the votes is not recorded here, so no winner is given. The goal is for the harness to win at least 4 times out of 5 and to beat the starting site every time it wins. This is one person's taste on five cases, not statistical evidence.

## Measures

| Site | Harness: requests and tokens | Harness: checks | Alone: tokens | Alone: time |
|---|---|---|---|---|
| Pilates studio | 10 · 276,808 | Passed after a second correction | 567,314 | 4 min |
| Takeaway sushi | 9 · 208,489 | Passed; last review not finished | 622,026 | 5 min |
| Museum | 9 · 212,173 | **Not passed:** accessible names differ from the visible text | 621,501 | 4 min |
| Mountain hut | 9 · 215,856 | Passed | 409,818 | 4 min |
| Bell foundry | 9 · 230,000 | Passed | 761,902 | 4 min |

The harness takes 11 to 12 minutes: about six for three proposals, five or six to build the chosen one. The AI alone is faster and makes a single proposal. More than 90% of the tokens in the version without the harness are re-reads from the service's cache, which usually weigh less on the plan: **comparing the totals does not prove a saving.**

## What did not go well

- **Museum.** The delivered site still has an accessibility defect. The correction received the name of the rule, not the element that was wrong. Now it receives that too: repeated on the same site, one more request (27,256 tokens) solved all 12 failed checks. The blind comparison keeps the version delivered at first.
- **Pilates studio.** The first correction stopped because of an error in the harness, since fixed. One more request was needed.
- **Sushi.** A valid correction was discarded because of an incomplete list of test steps. Now it is kept. The starting photo is small, and it shows.
- **Window.** In the foundry trial it stopped following work that was still going on. The site reached the end; the defect is fixed and covered by an automatic test.
- **Typefaces.** The collection has twelve families: two sites in five use the same pair. With use it risks becoming a recognisable style.
- **Inner pages.** When the address was typed without `www`, the harness read only the first page of sites that live on `www`. Found in the final review and fixed. The five trials already used the right address and were not affected.

## After the vote: method changed and sites redone

Four things were changed the same day.

- **References.** From a short list to 220 published sites, looked at one by one and divided into 11 themes and 54 sub-themes, at least three per sub-theme: 146 have an Awwwards recognition, 74 are our own choice ([how it works](37-visual-library.md)).
- **How they are seen.** Before, only a thumbnail of the opening arrived. Now the AI sees the opening large and four moments of the scroll. Whoever builds the site and whoever judges it see them too.
- **Second drawing.** Every author looks at the photograph of its own page beside a reference and redraws it.
- **Rules.** The best of five skill collections, rewritten ([comparison](27-skill-review.md)).

| Site | Proposals | Building | Total | Time | Checks |
|---|---|---|---|---|---|
| Bell foundry | 8 · 234,534 | 3 · 104,655 | 339,189 | 17 min | Failed at first because of two harness errors, fixed; passed after one change |
| Pilates studio | 8 · 233,121 | 3 · 103,041 | 336,162 | 15 min | Passed |

Usage rises by about a third compared with the first series. Each site was then asked for one change (about 35,000 tokens): a list that was too small in the foundry, words too close together in the Pilates titles. The second one became a rule.

### The user's judgement of the new versions

- **Bell foundry:** they like it a lot.
- **Pilates studio:** all three proposals refused, “they do not respect the brand in the slightest” (translated). The studio is cream and brown, calm; the proposals were mint green with huge figures, mustard, solid teal. The automatic critic and whoever changed the method had approved them: they were wrong.

The causes were in the method. The instructions asked for three dominant colours “not all taken from the brand”, banned cream backgrounds and italics even for those whose identity uses them, and whoever drew the proposals did not see the current site. Now:

- the director first describes the brand (mood, exact colours including those of the logo, the voice of its typefaces, what would betray it) and that description reaches everyone;
- whoever draws sees the current site;
- the three proposals are three ways to dress the same brand;
- the critic marks whether a regular customer would recognise it. If the answer is no, that proposal cannot be recommended.

Then the studio was redone from zero, with the same request and no hints. The three proposals keep the ivory, brown, teal and terracotta of the logo and the italic of the current site. The recommended one became a complete site.

| Site | Proposals | Building | Total | Time | Checks |
|---|---|---|---|---|---|
| Pilates studio, after the correction | 8 · 258,772 | 3 · 108,381 | 367,153 | 15 min | Passed |

Two defects remained, found by looking at the page and not by the checks: the three arches of the logo traced as decoration and, on the phone, no booking button on the first screen. One change (36,738 tokens, 83 seconds) removed them and the checks still passed. Both became a rule for whoever builds the page.

**The user's judgement:** accepted, without enthusiasm (“it does not really thrill me, but it is fine like this”, translated). The brand is there now, the strength is not: that is the next thing to improve. One site redone does not prove that the brand will always be respected.
