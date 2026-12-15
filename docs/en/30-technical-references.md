# Technical contracts to verify during implementation

Reviewed December 15, 2026. Recheck changing documentation against installed versions. Avoid coupling the engine to commercial model names or current prices.

## Agents and quotas

- [Agent Skills](https://agentskills.io/specification), [Codex Skills](https://developers.openai.com/codex/skills), [Claude Code Skills](https://code.claude.com/docs/en/skills). Use a folder with SKILL.md, selectively loaded resources and project-level installation. Test discovery and conflicts on both.
- [Codex exec](https://developers.openai.com/codex/noninteractive), [SDK](https://developers.openai.com/codex/sdk) and [authentication](https://developers.openai.com/codex/auth). Distinguish ChatGPT access from API key access and honor workspace restrictions.
- [Claude CLI](https://code.claude.com/docs/en/cli-reference), [Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview) and [plan usage terms](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan). The reviewed document says plan limits also apply to `claude -p` when using plan access. An API key may change billing. Never read, transfer or reuse user tokens. Check terms before distribution.

## Runtime and distribution

- [Tokio process](https://docs.rs/tokio/latest/tokio/process/index.html), [rusqlite](https://github.com/rusqlite/rusqlite), [SQLite WAL](https://sqlite.org/wal.html) and [FTS5](https://www.sqlite.org/fts5.html). Verify explicit process shutdown, compiled options and BM25 ordering.
- [Node releases](https://nodejs.org/en/about/previous-releases), [npm package.json](https://docs.npmjs.com/cli/v11/configuring-npm/package-json), [Playwright browsers](https://playwright.dev/docs/browsers) and [visual comparisons](https://playwright.dev/docs/test-snapshots). Pin the library/browser pair while leaving the user’s development environment flexible.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) and [axe-core](https://github.com/dequelabs/axe-core). Retain incomplete checks for review. A single scan cannot establish conformance.
- [OWASP remote source handling](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) and [untrusted instructions](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html). Enforce permissions and filters outside the model.

[English index](README.md) · [Originale italiano](../30-fonti-tecniche.md)
