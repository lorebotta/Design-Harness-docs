# Implementation order for Codex and Claude Code

Integrate working increments into one beta. Use the first end-to-end slice to test hybrid architecture risks immediately. Continue beyond the prototype.

## 1. Foundations and distribution test

- Create workspace, lockfiles, contracts, validation, CLI, worker and local fixture. Demonstrate `doctor`, handshake, screenshot, cancellation and local packaging. Connect both toolchains in CI.
- Implement 05–09 including migrations, resumption, budgeting and failure tests. A simulation must resume after capture without spending another call.

## 2. Live integrations

- Implement a mock adapter, then Codex and Claude Code separately. Test schema, a recognizable image and quotas. Distinguish missing CLI, missing credentials and unavailable mode.
- Implement 11–14, local catalog, isolated online access, ranking, provenance and graph. Demonstrate one case without additional keys and one with an unavailable source.

## 3. Design and implementation

- Connect 15–17 and 23. Start with verified copy and assets. Render genuinely different concepts, repeat blind reviews, save the selection, produce editable code and respect redesign constraints.
- Complete the worker and loop in 18–21. Test rejection of a prettier revision that breaks the task. Demonstrate that the latest version has no automatic advantage.

## 4. Beta delivery

- Finish packaging, init, updating, removal, guides, examples and diagnostics. Run checks in 25, fix issues and repeat affected cases. Prepare GitHub per 26. Never publish autonomously.
- Finish only when every V1 item has a working path, test, useful error message and documentation. Identify unverifiable external limitations. Mocks alone cannot establish live support.

## Continuity across chats

Create `docs/STATO.md` in the implementation repository with status, files, test command, result and next step per item. Update after every increment. Exclude keys and transcripts. Verify current code before trusting recorded status when resuming.

## Seed integration

In phase 2 import `knowledge/manifest.json` and the six catalogs. Run the tests in [38](38-import-and-provenance.md). Reuse the supplied fixtures. Runtime integration remains to be implemented.

[English index](README.md) · [Originale italiano](../24-piano-di-sviluppo.md)
