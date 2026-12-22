# What to adopt from existing skills

Targeted review of source files and public documentation on December 15, 2026. See 32 for hashes and paths. Line numbers refer to the reviewed snapshot. The review excludes comprehensive repository, build, dependency and asset audits and competitive testing.

## Taste Skill 2.5.1

- [SKILL.md](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/SKILL.md), lines 30–57 and 158–281. Classifies projects, keeps history, combines layouts, palettes and moments and requires copy, layout and rendering checks. One section per screen with exceptions is a stylistic choice. Avoid applying it to operational tables.
- [gate.mjs](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/scripts/gate.mjs), `staticChecks`, `copyChecks`, `applyWaivers` and final round handling. Adopt persistent state, quick checks separate from closure and issues remaining open after limits. Distinguish permission to finish from earning PASS.
- The older V2 mentioned in chat controlled variety, density and motion. Verify the version installed locally before assuming a match.

## UI/UX Pro Max

- [core.py](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/src/ui-ux-pro-max/scripts/core.py), lines 436–510 normalization and BM25, 523–653 snapshots and search, 782–850 domain queries, 942–1077 RTL and retrieval. Integrate synonyms, coverage and diagnostics into the engine in 13. Lexical matches alone cannot establish visual suitability.
- [design_system.py](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/src/ui-ux-pro-max/scripts/design_system.py), lines 600–738 cross-domain search, rules and selection. [Instructions](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/ui-ux-pro-max/SKILL.md), 75–139 persistence, preview and token export. Preserve project settings and local overrides.
- Avoid equating industry with style. A sales management app and promotional storefront share an industry but support different tasks.

Both top-level licenses reviewed are MIT. Pin the commit and recheck each file before reusing code. Prefer original implementations of general mechanisms.

## Update, 22 December 2026

Instruction files of five collections were read. None was installed and none of their scripts was run. The rules were rewritten in our own words in `prompts/`; no code, fonts or images were copied.

| Skill | What it teaches | What entered the harness |
|---|---|---|
| [Taste Skill 2.6](https://github.com/Leonxlnx/taste-skill) | Concrete gestures drawn from hundreds of sites; one large motion moment, the rest small | The `moment` of each idea, motion direction, different treatments for photographs |
| [Impeccable](https://github.com/pbakaus/impeccable) | Start from concrete visual worlds instead of adjectives; push past the first answer | Seven worlds listed before the ideas; the first two answers are dropped |
| [Emil Kowalski](https://github.com/emilkowalski/skills) | Decisive curves, short durations, response to a press | Curves and timings in `develop.md` |
| [Anthropic, frontend-design](https://github.com/anthropics/skills) | Current signs of automatic work; courage in one place | The updated list of formulas to leave to others |
| [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | A searchable archive of styles, palettes and pairings | Only the idea of searching by trade. A ready palette leads to correct, interchangeable pages |

Do not install them all together: their rules contradict each other. The most useful step comes from none of them: the author sees a photograph of its own page beside a real high-level site and redraws it.

[English index](README.md) · [Originale italiano](../27-audit-delle-skill.md)
