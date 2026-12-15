# ADR 001 · Rust for the engine, TypeScript for the browser

Decision dated December 15, 2026. Rust fits the project because one local process can own interrupted runs, files and budgets even outside the web repository. Make no claims that Rust improves aesthetics or speeds up model calls.

```xml
<confronto><![CDATA[
Option           Advantage                           Main cost
All Rust         CLI and data in one ecosystem       Browser via CDP or external bindings
TypeScript only  One toolchain, Playwright and SDKs  Node even for browser-free operations
Rust + TS        Standalone core, official Playwright Two builds, IPC and platform packages
Python           ML research and official Playwright Another environment for web users
Go               Simple binaries and processes       Same browser binding issue as Rust
]]></confronto>
```

## Rationale

- [Playwright](https://playwright.dev/docs/languages) officially supports JS/TS, Python, Java and .NET. [playwright-rs](https://docs.rs/playwright-rs/latest/playwright_rs/) provides third-party bindings. [agent-browser](https://github.com/vercel-labs/agent-browser) shows a Rust browser CLI is feasible. Repeatable screenshots, traces, assertions and multiple engines matter more for V1.
- Rust can invoke the Codex and Claude CLIs. TS SDK integration is optional. Browser and inference latency are likely bottlenecks. No performance comparison has been run.
- A single TypeScript application remains the cheapest option for teams unable to maintain native packages. This project favors Rust with TS limited to one process under a versioned contract.
- Full verification still requires Node and browsers. Ship packages that spare users a Rust build. Avoid promising a single self-contained binary.

## When to revisit

Immediately test local packaging, worker startup, screenshots, cancellation and resumption on Windows, macOS and Linux. If native distribution remains a practical obstacle, record the evidence and propose a new all-TS ADR preserving the contracts. Avoid parallel orchestrators.

[English index](README.md) · [Originale italiano](../02-scelta-linguaggio.md)
