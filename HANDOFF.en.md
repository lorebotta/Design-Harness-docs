# State of the development branch

[Italiano](HANDOFF.md)

**22 December 2026 · tried on Windows 11.** It replaces the work of drafts [1](https://github.com/lorebotta/Design-Harness-docs/pull/1) and [2](https://github.com/lorebotta/Design-Harness-docs/pull/2), which it contains in full.

- [How to use it](docs/en/using-beta.md)
- [What is proven and what is missing](docs/en/status.md)
- [Original specification](docs/en/README.md)

There is one path only: address and request, three proposals as real pages, a choice, the finished site in a folder. The creative heart is in `crates/runtime/src/studio/atelier.rs` and in the folder of the same name; the texts for the AI are in `prompts/`, with an [English reading copy](docs/en/prompts/README.md).

## Rules

- No spending, publishing, sending of private material or irreversible action without consent.
- The only human judge of visual quality is the user. A passed technical check is not a vote.
- Real photos and logo first. A mark is never redrawn and a source is never invented.
- Projects, archives and personal evaluations stay out of the repository.
- Whatever a person reads exists in Italian and English, side by side: `tr` in Rust, `t` in the window.

## Checks

```powershell
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
cargo test -p design-harness-runtime --lib -- --ignored from_an_address
npm --prefix apps/desktop test
npm --prefix workers/browser test
npm --prefix workers/boards test
node --test tests/studio.mjs tests/derivatives.mjs tests/window.mjs
node tests/independent-gates.mjs
node tests/acceptance/run-cli.mjs --external-assets
```

The last three, and the window test, need `DESIGN_HARNESS_BIN`, `DESIGN_HARNESS_RESOURCES` and `DESIGN_HARNESS_CHROMIUM`. The last Rust test simulates the AI with recorded answers: it uses no tokens.
