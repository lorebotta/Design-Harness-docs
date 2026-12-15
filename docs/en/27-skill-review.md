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

[English index](README.md) · [Originale italiano](../27-audit-delle-skill.md)
