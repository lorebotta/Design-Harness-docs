# Other projects to study and limits on reuse

## Design and review

- [Impeccable](https://github.com/pbakaus/impeccable), `.agents/skills/impeccable/SKILL.md`, lines 11–17 and 27–65. Distinguishes modes, targeted interventions and redesigns. Its README separates critique and audit, presents live variants and describes a 63-rule detector. Adopt focused commands and PRODUCT/DESIGN memory. Keep rule counts separate from aesthetic judgment.
- [Anthropic frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), lines 11–32 and 36–61. Start with the subject, check the plan against the brief, reduce decoration and refine copy. Turn self-critique requests into independent tests. The license files reviewed for Impeccable and this skill specify Apache-2.0.
- [Hallmark](https://github.com/Nutlope/hallmark), README 17–24. Task-specific variations, product screens, photos and audits. Adopt the connection between primary action and composition. Avoid turning the theme catalog into a fixed signature. Main license MIT.
- [Emil Kowalski](https://github.com/emilkowalski/skills), README 52–59. Separate motion selection, implementation and review. [Vercel Web Interface Guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) provides a focused checklist. Version it for reproducibility.
- [UI Skills](https://github.com/ibelick/ui-skills) covers CLI and MCP, and [Claude Code Frontend Skills](https://github.com/JaimeJunr/claude-code-frontend-skills) defines precedence for conflicts. Adopt a selectively loaded skills registry.
- [Stitch Skills](https://github.com/google-labs-code/stitch-skills) and [DESIGN.md](https://github.com/google-labs-code/design.md) connect visual specifications to components. Keep these extensions replaceable.

## Distribution and automation

- [agent-browser](https://github.com/vercel-labs/agent-browser) uses a native Rust CLI and compact node references. Study session management and packaging. Text snapshots alone cannot assess proportions and spacing.
- [Codex TypeScript SDK](https://github.com/openai/codex/tree/main/sdk/typescript) wraps the CLI. Adopt its separation of events, sessions and results without adding a second orchestration dependency.
- [OpenAI prompt guidance](https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra) supports short instructions and selective use of these skills.

[English index](README.md) · [Originale italiano](../28-altri-progetti.md)
