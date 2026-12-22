# Design Harness · Stato del ramo di sviluppo

**21 dicembre 2026 · Windows · Fasi 1 e 2 aperte.** Il ramo `codex/direzione-visiva` parte dalla [PR 1](https://github.com/lorebotta/Design-Harness-docs/pull/1) alla revisione `e7ee634`. Questa è la consegna tecnica pubblica. Il mandato integrale, i registri degli esperimenti, gli archivi dei progetti e le valutazioni personali restano nell’ambiente di lavoro privato.

## Obiettivo e percorso attuale

L’applicazione deve trasformare un brief in direzioni visive distinte, consentire il confronto e sviluppare solo la direzione confermata. La qualità va verificata sul risultato funzionante. Le prove tecniche e il giudizio delle persone rimangono separati.

1. Seguire la [guida dello studio](docs/studio.md) su una cartella di prova e un profilo dedicato. Il percorso corrente usa Rust, SQLite, una finestra Chromium e un ponte Node. Il flusso storico richiede `--pr1`.
2. **Ricerca e biblioteca.** La ricerca pubblica richiede un consenso. Il lettore esamina la pagina indicata e, su richiesta, fino a tre pagine collegate della stessa origine. Individua candidati per logo e fotografie, riferimenti social e recensioni. La conferma richiede identificazione, provenienza e permessi. I [riferimenti di esempio](knowledge/studies/README.md) hanno attribuzioni e limiti propri.
3. **Composizione e scelta.** Lo [studio](crates/runtime/src/studio.rs) conserva ipotesi e versioni. Il [compositore](workers/boards/README.md) rende i livelli in PNG. La galleria permette confronto, note, preferiti, scelta unica e rifiuto dell’intera serie. Il rifiuto riapre la ricerca e conserva lo storico.
4. **Sviluppo e verifica.** Dopo la scelta e un piano di prova, il motore verifica una copia privata di un documento HTML a sei larghezze. Le diagnosi sono collegate alle schermate. Ogni revisione conserva il genitore e consente confronto e ripristino.

## Prove e limiti

Il percorso Windows con GPT-6.2 Sol high usa il client ufficiale Codex e il piano ChatGPT solo nella [prova su dati sintetici](tools/test-sol.ps1). Le verifiche con il client hanno incluso composizione, sviluppo dopo scelta simulata e revisione motivata, in prove distinte. La build ordinaria non abilita Sol sui progetti. Nessun giudizio professionale è deducibile da queste prove.

L’ultima modifica separa la dichiarazione dei diritti sul materiale web dal consenso per il singolo incarico. La [prova sui permessi](docs/studio.md#autorizzazione-di-un-materiale-web-per-un-incarico) usa file sintetici e risposte simulate. Controlla le impronte delle due copie autorizzate, l’esclusione delle altre due e il rifiuto di un nuovo incarico senza consenso sufficiente per la tavola. Rimane da verificare con un campione autorizzato l’intero percorso dalla scoperta alla ricezione effettiva da parte del modello, inclusi isolamento, revoca e limiti di spesa.

Dopo la [preparazione](docs/studio.md#preparare-la-copia-di-sviluppo) le verifiche di base si ripetono dalla radice del repository.

```powershell
cargo fmt --all -- --check
cargo test --locked --offline --workspace --no-fail-fast
cargo test --locked --offline --lib -p design-harness-runtime studio::sol::website_consent -- --ignored --nocapture
cargo clippy --locked --offline --workspace --all-targets
npm --prefix workers/boards run check
npm --prefix workers/boards test
npm --prefix apps/desktop test
```

Ultima corsa Windows con 151 test Rust riusciti, 24 ignorati dalla suite standard e quattro prove mirate superate separatamente. Clippy ha riportato quattro avvisi. Superati anche 14 test del compositore, 25 desktop, 31 di studio e materiali, oltre alle verifiche dedicate della galleria, dell’identità e del motore nella finestra. I 16 test del worker browser sono stati verificati nella corsa precedente.

## Criteri ancora aperti

| Ambito | Prove da completare |
|---|---|
| A01–A03 | App indipendente con ripresa dopo riavvio, ruoli dei riferimenti, differenze tra settori e continuità tra schermate |
| A04–A06 | Verifica di Manuale (predefinita) e Delega (esplicita per incarico), gestione di parità e rifiuto, precisione visiva e interattiva |
| A07–A09 | Budget simultanei, memoria per cliente correggibile e cancellabile, provenienza e autorizzazioni dei materiali fino all’uso finale |
| A10–A12 | Compatibilità e revoca per ciascun canale, isolamento offline e ibrido, consegna multifile indipendente e ripristino |
| A13–A15 | Piattaforme e dispositivi reali, confronto indipendente con agente base e migliore skill pertinente, installazione e recupero su macchina pulita |

Prima di ampliare il campione, confrontare su copie della medesima versione l’originale, una revisione libera e una revisione guidata da diagnosi. Fissare prima del confronto le condizioni e il budget. Conservare l’originale se è preferibile. Restano aperti anche il passaggio a Tauri 2 e la valutazione indipendente del risultato.
