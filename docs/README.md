# Design Harness · Specifiche per la beta

16 dicembre 2026 · Progetto di un motore open source per Codex e Claude Code.

**Inizia da [00-avvio.md](00-avvio.md)** per il messaggio da incollare nella nuova chat. Questa cartella contiene le specifiche. La radice include anche `knowledge/`, biblioteca visiva seed v1 già popolata. Comandi, opzioni ed esempi descrivono il progetto com'era pensato prima del codice.

> Il programma ora esiste: [come si usa](using-beta.md) e [cosa è provato](STATO.md). Dove questi documenti dicono altro, valgono quei due.

La decisione tecnica è Rust per CLI, sessioni, selezione, stato e budget con TypeScript per Playwright. La beta deve funzionare per chi non conosce il design. L’obiettivo è arrivare alla prova sul campo con una pipeline completa. La validazione comparativa estesa viene dopo il rilascio.

## Come leggere la specifica

- Le priorità di 01 e i criteri di 20 e 25 prevalgono sugli esempi. 24 è l’ordine di lavoro. 36 definisce i confini fra le fasi.
- I parametri numerici sono proposte iniziali. Le osservazioni sui concorrenti e gli studi nei documenti 27–34 motivano le decisioni. Non incorporare automaticamente tutto ciò che citano.
- Ogni blocco XML contiene istruzioni o dati di esempio. Le sezioni CDATA preservano SQL, JSON e tabelle. I documenti numerati restano brevi per poterli caricare singolarmente.

## Avvio e fondamenta

- [00 · Avvio in una chat nuova](00-avvio.md)
- [01 · Progettare senza competenze grafiche](01-obiettivo-e-priorita.md)
- [02 · ADR 001 · Rust per il motore, TypeScript per il browser](02-scelta-linguaggio.md)
- [03 · Architettura e responsabilità](03-architettura.md)
- [04 · Interfaccia pubblica e profili](04-cli-e-configurazione.md)
- [05 · Stati, limiti e interruzioni](05-stati-e-budget.md)

## Dati e integrazioni

- [06 · SQLite e migrazioni](06-schema-db.md)
- [07 · Indice dei riferimenti e operazioni atomiche](07-archivio-e-query.md)
- [08 · Artefatti, memoria e precedenze](08-artefatti-e-memoria.md)
- [09 · Contratto del processo browser](09-protocollo-worker.md)
- [10 · Integrazione con gli agenti](10-codex-e-claude.md)

## Prodotto e ricerca

- [11 · Dal brief a criteri controllabili](11-prodotto-e-contenuti.md)
- [12 · Cercare esempi senza chiedere una moodboard](12-ricerca-autonoma.md)
- [13 · Ricerca ibrida e diversificazione](13-recupero-e-diversita.md)
- [14 · Grafo del design](14-grafo-del-design.md)
- [15 · Direzione visiva, tipografia e asset](15-direzione-e-asset.md)

## Dalla scelta alla verifica

- [16 · Dalle alternative alla scelta autonoma](16-concept-e-arena.md)
- [17 · Congelare e implementare la direzione selezionata](17-implementazione-e-token.md)
- [18 · Laboratorio browser](18-verifica-browser.md)
- [19 · Critica indipendente e prove visive](19-critica-e-rubriche.md)
- [20 · Revisione, scelta della versione migliore e uscita](20-ottimizzazione-e-verdetto.md)

## Sviluppo e rilascio

- [21 · Recupero dai guasti, permessi e riservatezza](21-affidabilita-e-sicurezza.md)
- [22 · Installazione semplice, aggiornabile e reversibile](22-installazione-e-distribuzione.md)
- [23 · Incarichi per i ruoli](23-prompt-dei-ruoli.md)
- [24 · Ordine di implementazione per Codex e Claude Code](24-piano-di-sviluppo.md)
- [25 · Criteri di accettazione prima della beta](25-test-e-casi-reali.md)
- [26 · Preparazione della beta e feedback volontari](26-github-e-feedback.md)

## Sorgenti e ricerca

- [27 · Che cosa riprendere dalle skill esistenti](27-audit-delle-skill.md)
- [28 · Altri progetti da studiare e limiti del riuso](28-altri-progetti.md)
- [29 · Ricerca applicata alla progettazione](29-ricerca-design.md)
- [30 · Contratti tecnici da verificare all’implementazione](30-fonti-tecniche.md)
- [31 · Progettare, realizzare e giudicare sono problemi diversi](31-ricerca-generazione-e-valutazione.md)
- [32 · Registro dei file GitHub consultati](32-impronte-dei-sorgenti.md)

## Limiti, esempi e contratti

- [33 · Ultima priorità, validazione estesa](33-benchmark-futuri.md)
- [34 · Come interpretare le cifre della conversazione](34-giudizio-e-limiti.md)
- [35 · Esempio guidato per verificare l’intera pipeline](35-esempio-completo.md)
- [36 · Regole di integrazione tra i moduli](36-contratti-e-invarianti.md)

## Biblioteca visiva ampliata

- [37 · Biblioteca seed](37-biblioteca-visiva.md)
- [38 · Import e provenienza](38-ingestione-e-provenienza.md)
- [39 · Fonti e dataset](39-ricerca-fonti-e-dataset.md)
- [40 · Fixture e calibrazione](40-fixture-e-calibrazione.md)
- [Galleria su GitHub](../knowledge/GALLERY.md) · [Galleria locale](../knowledge/index.html) · [Guida dati](../knowledge/README.md)
