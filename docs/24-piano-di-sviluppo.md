# Ordine di implementazione per Codex e Claude Code

Procedere per incrementi funzionanti e integrarli nella stessa beta. Il primo percorso verticale verifica subito il rischio della scelta ibrida. Non fermare la realizzazione al prototipo.

## 1. Fondazioni e prova di distribuzione

- Creare workspace, lockfile, contratti, validazione, CLI, worker e fixture locale. Dimostrare `doctor`, handshake, screenshot, annullamento e confezionamento locale. Collegare entrambe le filiere in CI.
- Implementare 05–09, incluse migrazioni, ripresa, budget e test dei guasti. Una simulazione deve ripartire dopo la cattura senza spendere una seconda chiamata.

## 2. Integrazioni reali

- Implementare adapter simulato e poi Codex e Claude Code separatamente. Provare schema, immagine riconoscibile e quote. Distinguere CLI assente da credenziali mancanti e modalità non disponibile.
- Implementare 11–14, catalogo locale, accesso online isolato, ranking, provenienza e grafo. Dimostrare un caso senza chiavi aggiuntive e uno con fonte indisponibile.

## 3. Progettazione e implementazione

- Collegare 15–17 e 23. Partire da testi e asset verificati. Renderizzare concept realmente diversi, valutazione cieca ripetuta, salvataggio della selezione, codice modificabile e vincoli di redesign.
- Completare il worker e il ciclo 18–21. Aggiungere un test dove una revisione più gradevole rompe il compito e viene esclusa. Dimostrare che l’ultima versione non vince per inerzia.

## 4. Consegna della beta

- Completare packaging, init, aggiornamento, rimozione, guide, esempi e diagnostica. Effettuare i controlli di 25, correggere e ripetere i casi interessati. Preparare GitHub secondo 26. Niente pubblicazione autonoma.
- Finire solo quando ciascun punto V1 ha percorso reale, test, messaggio di errore utile e documentazione. Esplicitare limiti esterni non verificabili. Un mock non soddisfa da solo un requisito di supporto reale.

## Continuità tra chat

Creare `docs/STATO.md` nel repository di implementazione, indicando per ciascun punto esito, file, comando di prova, risultato e prossimo passo. Aggiornarlo dopo ogni incremento. Non inserire chiavi o transcript. Chi riprende deve verificare il codice corrente prima di fidarsi dello stato.

## Integrazione seed v1

Nella fase 2 importare `knowledge/manifest.json` e i sei cataloghi, con test di 38. Le fixture sono già fornite, non generare copie inutili. Il runtime rimane da implementare.
