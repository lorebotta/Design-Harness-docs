# Optional criteria for research and review

[Italiano](methods.md)

Whoever prepares a piece of research or a review picks identifiers from [`methods::catalog()`](../crates/design/src/methods.rs). For example, with `["uiux-task", "impeccable-comparison"]` you can look for how to change a quantity in a cart and then check whether subtotals can still be compared. `methods::resolve` keeps the chosen order. With `[]` it adds no criteria.

Each entry says when to use it, one exception and one test. The test still has to be run. The guidance is worded for this project and gives no aesthetic score. The links document the revisions that were consulted. The module installs no skills, runs no scripts and opens no links.

| Identifier | Reading and application | Repository licence |
|---|---|---|
| `uiux-task` | [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/1be577ad6aba2a030a6b3e6410c3d451bef5ab86/.claude/skills/ui-ux-pro-max/SKILL.md#L49-L60) · Look for a solution to an observable outcome on the intended device. | [MIT](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/1be577ad6aba2a030a6b3e6410c3d451bef5ab86/LICENSE) |
| `taste-composition` | [Taste Skill](https://github.com/Leonxlnx/taste-skill/blob/bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb/skills/taste-skill/SKILL.md#L19-L39) · Check how subject, title and action change on a narrow screen. | [MIT](https://github.com/Leonxlnx/taste-skill/blob/bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb/LICENSE) |
| `impeccable-comparison` | [Impeccable](https://github.com/pbakaus/impeccable/blob/ba1ff6f68a9f5ac8b0ef3275214765a0ec41a83f/.agent/skills/impeccable/reference/critique-rubric.md#L84-L86) · Keep the choice from depending on the memory of an earlier screen. | [Apache-2.0](https://github.com/pbakaus/impeccable/blob/ba1ff6f68a9f5ac8b0ef3275214765a0ec41a83f/LICENSE) |
| `apple-dickwu-platform` | [Apple Design Skill by Peilin Wu](https://github.com/dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/SKILL.md#L151-L174) · Limit the judgement to the actual platform and the evidence available. | [MIT](https://github.com/dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/LICENSE) with the [Apple texts in `references/hig/` excluded](https://github.com/dickwu/apple-design-skill/blob/eb3fb3a0dccdd957c53a48a28c258cd9163d942b/README.md#origin-and-license) |
| `apple-emilkowalski-motion` | [Apple Design by Emil Kowalski](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/apple-design/SKILL.md#L61-L70) · Check reversal of the gesture and [reduced motion](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/skills/apple-design/SKILL.md#L205-L211). | [MIT](https://github.com/emilkowalski/skills/blob/82d613b20ae1ef6e8c1951232d8f8edabf784f95/LICENSE) |

The licences listed concern the sources named. Images, fonts and other third-party material need a separate check of their [provenance](PROVENANCE.en.md).
