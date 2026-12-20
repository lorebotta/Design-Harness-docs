# Design subsystem verification

These are component results, not release approval or an aesthetic certification.

## Automated checks

- `cargo test -p design-harness-design`: 37 checks. Includes import of the actual v1 library (90 records, 18 pairs, 72 PNGs and 72 graphs); modified asset bytes, disallowed paths and symlinks are rejected rather than scored. Missing visual evidence is not substituted with a zero.
- `cargo clippy -p design-harness-design --all-targets -- -D warnings`: passed on the component.
- The vote on a supposed mobile advantage is refused when it cites identical mobile screenshots, even if a different desktop capture exists. Mismatched viewport and trace-only visual preferences are also refused. A missing comparison is not relabeled a tie.
- For an offline build with other workspace dependencies not yet installed, the component checks can run against the same crate manifest/source/tests with `DH_TEST_DIST` pointing to the distribution root. No alternate seed or generated test substitute is necessary.

## Browser check against real portable-renderer output

Build the example and install the browser worker's declared Playwright dependencies. Then run:

```sh
cargo build -p design-harness-design --example render_design
node crates/design/tests/preview-browser.mjs target/debug/examples/render_design
```

Run the procedure at 390×844 and 1440×900. Check keyboard operation, anchor navigation, the expanded table and horizontal overflow. A renderer smoke test is not a live inference result or a usability study.
