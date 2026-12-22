# Design Harness · installazione locale Linux

[English](README.md)

Questa anteprima è per **Linux x86-64** con Node.js 26 LTS e npm. Non è un installer per Mac o Windows. Una distribuzione più vecchia, o basata su musl (es. Alpine), non è coperta da questa prova: confronta `getconf GNU_LIBC_VERSION` con il requisito `native-highest-glibc-symbol-version` del binario in `SBOM.cdx.json`. Chromium e Node richiedono anche le proprie librerie di sistema. Per la finestra dell'app serve Chromium, Chrome o Edge grafico con la sandbox del sistema attiva. Non sono inclusi modelli, chiavi o abbonamenti.

1. Estrai la cartella del kit. Lascia insieme gli archivi `.tgz`, i documenti e l'installer. Da un terminale aperto **in questa cartella** esegui `sh INSTALLA-LINUX.sh`. L'installer non usa Internet, sudo o servizi a pagamento e non sostituisce un'installazione esistente.
2. Nella tua cartella personale apri **Applications → Design Harness → Design Harness.desktop**. Se il gestore file non consente l'avvio di una scorciatoia, esegui `"$HOME/Applications/Design Harness/node_modules/.bin/design-harness-desktop"` in un terminale.
3. Scrivi l’indirizzo del sito da rifare e che cosa vuoi. Serve una AI già installata e con l’accesso fatto (Codex, Claude Code o Ollama): senza, l’app non inventa un risultato.
4. Il browser delle verifiche è **Chromium Playwright**, distinto da quello che apre la finestra dell’app. Dal terminale, esegui `"$HOME/Applications/Design Harness/node_modules/.bin/design-harness" setup browser`: controlla anche la sandbox e **non scarica**. Solo se indica che Chromium manca, usa lo stesso comando con `--download` alla fine. È un download separato, gratuito ma voluminoso, nella cache del tuo utente: non usa sudo o npm e non cambia il browser della finestra. Non reinstalla un browser esistente. Se la verifica non riesce, resta **OPEN**: consulta `doctor --check-browser` e non disattivare la sandbox.

Per verificare l'integrità della cartella installata: `node local-install.mjs check --prefix "$HOME/Applications/Design Harness"`. Per un aggiornamento esplicito usa `install` al posto di `check`; per rimuovere soltanto i file installati usa `remove`. Conserva sempre progetto e cronologia fuori dalla cartella del programma. File aggiunti o modificati in quella cartella bloccano la rimozione. Nel [manuale del kit](README.md) trovi anche come scegliere un'altra cartella o un browser già installato.

Nel programma installato trovi anche la guida dettagliata: `node_modules/@design-harness-local/linux-x64/resources/docs/using-beta.md`. Nel kit `SBOM.cdx.json` identifica cosa è incluso; browser e modelli non sono incorporati.

Nessun merge, pubblicazione su uno store, login o conto a consumo viene attivato dall'installazione.
