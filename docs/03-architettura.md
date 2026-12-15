# Architettura e responsabilità

Il comando locale governa le transizioni. Una skill breve descrive quando invocarlo, come passare il brief e come leggere l’esito. Non contiene lo stato della corsa. Il progetto generato conserva il proprio stack.

## Struttura da creare nel repository del motore

```xml
<repository><![CDATA[
Cargo.toml, Cargo.lock, rust-toolchain.toml
crates/cli/          argomenti, init, doctor, output
crates/core/         stati, contratti, budget, selezione, regole finali
crates/store/        SQLite, migrazioni, artefatti, snapshot
crates/providers/    Codex, Claude, sessioni, risposte, mock
crates/design/       ricerca, grafo, concept, rubriche e confronto
crates/runtime/      orchestrazione, limiti, processi, adattatore browser
workers/browser/     TypeScript, Playwright, axe-core, trace, fixture
schemas/v1/          JSON Schema, esempi validi e non validi
skills/design-harness/ SKILL.md, references/, scripts/
knowledge/           riferimenti autorizzati, critiche, rubriche
prompts/             incarichi per ruolo con versioni
packaging/           launcher npm, archivi, manifest
tests/               integrazione, guasti e cinque casi
examples/            dimostrazioni senza dati personali
docs/                specifiche, stato, ADR, guide
.github/             CI, modelli per segnalazioni e rilascio
]]></repository>
```

## Confini

- `core` è deterministico, senza chiamate di rete. Dichiarare interfacce per archivio, orologio, provider, ricerca, browser e snapshot. Il runtime compone implementazioni reali o simulate.
- Rust stabile, edizione 2024. Valutare clap, serde, serde_json, Tokio, rusqlite con SQLite incorporato, tracing con campi consentiti, sha2 e un validatore JSON Schema. Bloccare versioni e MSRV dopo la prima compilazione riuscita. Nessun framework agentico obbligatorio.
- Node 26 LTS, TypeScript strict, npm con lockfile, Playwright e axe-core bloccati. Definire dati sul filo una sola volta in JSON Schema. Generare i tipi TS e verificare la serializzazione Rust con gli stessi campioni.
- Solo il coordinatore Rust scrive nel database e assegna i verdetti. Il worker raccoglie fatti. I modelli propongono decisioni. Una regola locale ammette o scarta una versione.
- Anche con un solo modello usare contesti separati per chi genera e chi giudica. I ruoli sono incarichi logici, senza obbligo di sei processi simultanei.
