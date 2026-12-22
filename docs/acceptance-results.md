# Come verificare i flussi di accettazione

[English](en/acceptance-results.md)

Usare un progetto temporaneo con dati fittizi. Il risultato è riferito al binario, al browser e alla piattaforma effettivamente provati; la presenza di questi test nel repository non equivale a una certificazione.

| Caso | Controllo osservabile |
|---|---|
| T1 · Studio | Aprire la scheda Biblioteca e verificare una destinazione di contatto fittizia senza inviare messaggi. |
| T2 · Agenda | Distinguere due appuntamenti omonimi da ora e indirizzo; verificare lo stato vuoto. |
| T3 · Negozio | Rifiutare una variante esaurita, aggiungere la variante valida e tornare al prodotto corretto. |
| T4 · Portfolio | Aprire una serie da tastiera e ritrovare il focus al ritorno. |
| T5 · Catalogo | Seguire il deep link, distinguere SKU e filtro, verificare reset e rifiuto della variante sbagliata. |

Si vedano [le fixture](../tests/acceptance/facts/), [i flussi](../tests/acceptance/flows.mjs) e [la preparazione del kit](../packaging/README.md). Dopo la preparazione, impostare `DESIGN_HARNESS_BIN` sul launcher installato e usare `node tests/acceptance/run-cli.mjs --external-assets` dalla radice. Per un binario release non installato impostare anche `DESIGN_HARNESS_RESOURCES` alla radice del checkout completo. Verificare sempre snapshot e destinazione; nessuna azione su utenti o servizi reali.
