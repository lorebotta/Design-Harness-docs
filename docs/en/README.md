# Design Harness · Beta specifications

December 16, 2026 · A proposed open-source engine for Codex and Claude Code.

**Start with [00-start.md](00-start.md)** for the prompt to paste into a new chat. Keep the included [visual library](../../knowledge/README.en.md) beside the docs. Commands, options and examples describe the project as planned before the code.

> The program now exists: see the [main README](../../README.md) [how to use it](using-beta.md) and [what is proven](status.md). Where these documents differ, those prevail.

The technical choice is Rust for the CLI, sessions, selection, state and budgeting, with TypeScript for Playwright. The beta must work for people without design expertise. The goal is to take a complete pipeline into field testing. Extensive comparative validation follows release.

## How to read the specification

- The priorities in 01 and criteria in 20 and 25 take precedence over examples. Follow the development order in 24. Document 36 defines boundaries between phases.
- Numerical parameters are starting proposals. Competitor observations and studies in 27–34 explain the decisions. Evaluate cited ideas before adopting them.
- XML blocks contain instructions or sample data. CDATA sections preserve SQL, JSON and tables. Numbered documents stay short so you can load them individually.

## The program today

- [Guide](using-beta.md) · [State of the beta](status.md) · [Quality trial](quality-trial.md) · [State of the branch](../../HANDOFF.en.md)
- [The instructions for the AI, in English](prompts/README.md)
- [Checking one part of a static site](scope-redesign.md) · [Acceptance flows](acceptance-results.md) · [Memory for each client](local-memory.md)
- Research of 20 December 2026: [aesthetics of generated interfaces](research-aesthetics.md) · [attention, understanding and trust](research-attention.md) · [which choices stand up](research-design-review.md) · [the work first, then the brand](research-work-first.md)

## Getting started and foundations

- [00 · Starting a new chat](00-start.md)
- [01 · Designing without graphic design skills](01-goals-and-priorities.md)
- [02 · ADR 001 · Rust for the engine, TypeScript for the browser](02-language-choice.md)
- [03 · Architecture and responsibilities](03-architecture.md)
- [04 · Public interface and profiles](04-cli-and-configuration.md)
- [05 · States, limits and interruptions](05-states-and-budgets.md)

## Data and integrations

- [06 · SQLite and migrations](06-database-schema.md)
- [07 · Reference index and atomic operations](07-storage-and-queries.md)
- [08 · Artifacts, memory and precedence](08-artifacts-and-memory.md)
- [09 · Browser process contract](09-worker-protocol.md)
- [10 · Agent integration](10-codex-and-claude.md)

## Product and research

- [11 · From brief to testable criteria](11-product-and-content.md)
- [12 · Finding examples without asking for a mood board](12-autonomous-research.md)
- [13 · Hybrid retrieval and diversification](13-retrieval-and-diversity.md)
- [14 · Design graph](14-design-graph.md)
- [15 · Visual direction, typography and assets](15-direction-and-assets.md)

## From selection to verification

- [16 · From alternatives to autonomous selection](16-concepts-and-arena.md)
- [17 · Freezing and implementing the selected direction](17-implementation-and-tokens.md)
- [18 · Browser lab](18-browser-verification.md)
- [19 · Independent critique and visual evidence](19-critique-and-rubrics.md)
- [20 · Revision, best version selection and exit](20-revision-and-verdict.md)

## Development and release

- [21 · Failure recovery, permissions and privacy](21-reliability-and-security.md)
- [22 · Simple, upgradable and reversible installation](22-installation-and-distribution.md)
- [23 · Role assignments](23-role-prompts.md)
- [24 · Implementation order for Codex and Claude Code](24-development-plan.md)
- [25 · Pre-beta acceptance criteria](25-acceptance-tests.md)
- [26 · Beta preparation and voluntary feedback](26-github-and-feedback.md)

## Sources and research

- [27 · What to adopt from existing skills](27-skill-review.md)
- [28 · Other projects to study and limits on reuse](28-other-projects.md)
- [29 · Applied design research](29-design-research.md)
- [30 · Technical contracts to verify during implementation](30-technical-references.md)
- [31 · Design, implementation and evaluation are separate problems](31-generation-and-evaluation.md)
- [32 · Record of GitHub files reviewed](32-source-hashes.md)

## Limitations, examples and contracts

- [33 · Last priority · Extended validation](33-future-benchmarks.md)
- [34 · Interpreting the figures discussed in chat](34-evaluation-limits.md)
- [35 · Worked example for testing the full pipeline](35-worked-example.md)
- [36 · Module integration rules](36-contracts-and-invariants.md)

## Visual library

- [37 · Visual library](37-visual-library.md)
- [38 · Import and provenance](38-import-and-provenance.md)
- [39 · Research sources and datasets](39-research-sources.md)
- [40 · Fixtures and calibration](40-fixtures-and-calibration.md)
- [Gallery on GitHub](../../knowledge/GALLERY.md) · [Data guide](../../knowledge/README.en.md)

[English index](README.md) · [Originale italiano](../README.md)
