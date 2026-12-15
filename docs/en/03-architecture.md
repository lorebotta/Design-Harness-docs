# Architecture and responsibilities

The local command controls transitions. A short skill explains when to invoke it, how to pass the brief and how to interpret the outcome. Run state lives elsewhere. Generated projects retain their own stacks.

## Layout to create in the engine repository

```xml
<repository><![CDATA[
Cargo.toml, Cargo.lock, rust-toolchain.toml
crates/cli/          arguments, init, doctor, output
crates/core/         states, contracts, budgets, selection, final rules
crates/store/        SQLite, migrations, artifacts, snapshots
crates/providers/    Codex, Claude, sessions, responses, mocks
crates/design/       research, graph, concepts, rubrics and comparison
crates/runtime/      orchestration, limits, processes, browser adapter
workers/browser/     TypeScript, Playwright, axe-core, traces, fixtures
schemas/v1/          JSON Schema, valid and invalid examples
skills/design-harness/ SKILL.md, references/, scripts/
knowledge/           authorized references, critiques, rubrics
prompts/             versioned role assignments
packaging/           npm launcher, archives, manifests
tests/               integration, failures and five cases
examples/            demos without personal data
docs/                specifications, status, ADRs, guides
.github/             CI, issue and release templates
]]></repository>
```

## Boundaries

- `core` is deterministic and network-free. Define interfaces for storage, clock, providers, search, browser and snapshots. The runtime assembles real or simulated implementations.
- Stable Rust, 2024 edition. Consider clap, serde, serde_json, Tokio, rusqlite with bundled SQLite, tracing with allowlisted fields, sha2 and a JSON Schema validator. Pin versions and MSRV after the first successful build. No mandatory agent framework.
- Node 26 LTS, strict TypeScript, npm lockfile, pinned Playwright and axe-core. Define wire data once in JSON Schema. Generate TS types and test Rust serialization against the same samples.
- Only the Rust coordinator writes to the database and issues verdicts. The worker collects facts. Models propose decisions. A local rule accepts or rejects each version.
- Separate generation and evaluation contexts even with one model. Logical roles need no simultaneous launch of six processes.

[English index](README.md) · [Originale italiano](../03-architettura.md)
