# Stato del ramo di sviluppo

**22 dicembre 2026 · provato su Windows 11.** Sostituisce il lavoro delle bozze [1](https://github.com/lorebotta/Design-Harness-docs/pull/1) e [2](https://github.com/lorebotta/Design-Harness-docs/pull/2), che contiene per intero.

- [Come si usa](docs/using-beta.md)
- [Cosa è provato e cosa manca](docs/STATO.md)
- [Specifica originale](docs/README.md)

Il percorso è uno solo: indirizzo e richiesta, tre proposte come pagine vere, scelta, sito finito in una cartella. Il cuore creativo è in `crates/runtime/src/studio/atelier.rs` e nella cartella omonima, i testi per l'AI in `prompts/`.

## Regole

- Nessuna spesa, pubblicazione, invio di materiale privato o azione irreversibile senza consenso.
- L'unico giudice umano della qualità visiva è l'utente. Un controllo tecnico superato non è un voto.
- Foto e logo veri prima di tutto. Un marchio non si ridisegna e una fonte non si inventa.
- Progetti, archivi e valutazioni personali restano fuori dal repository.

## Verifiche

```powershell
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
cargo test -p design-harness-runtime --lib -- --ignored from_an_address
npm --prefix apps/desktop test
npm --prefix workers/browser test
npm --prefix workers/boards test
node --test tests/studio.mjs tests/derivatives.mjs
node tests/independent-gates.mjs
node tests/acceptance/run-cli.mjs --external-assets
```

Le ultime quattro vogliono `DESIGN_HARNESS_BIN`, `DESIGN_HARNESS_RESOURCES` e `DESIGN_HARNESS_CHROMIUM`. La penultima prova Rust simula l'AI con risposte registrate: non consuma token.
