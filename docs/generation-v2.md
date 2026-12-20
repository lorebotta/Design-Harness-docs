# V2 · Dove finisce il brief, che cosa dice una preferenza

## Correzione del prodotto
Prima, la richiesta testuale originale arrivava all’analisi ma non direttamente alla pianificazione delle alternative, alla generazione o alla riparazione mirata: bastava che il riepilogo funzionale omettesse un'espressione, un vincolo o un’intenzione estetica perché i ruoli successivi non li ricevessero. Ora queste tre fasi ricevono anche il testo esatto della richiesta che ha avviato il run, come valore JSON, entro il limite esistente di 16.000 byte. Non si aggiungono messaggi precedenti, impostazioni, provenienza o oracoli. Il brief non concede permessi né può disattivare verifiche o cambiare il contratto. Nessuna chiamata aggiuntiva.

Le alternative devono spiegare che cosa offrirebbe un approccio più diretto, cosa giustifica una complessità aggiuntiva e quali stati cambiano la priorità. Non è obbligatorio mettere i campi prima di un risultato o viceversa. Il confronto cieco riceve il fine del prodotto e il compito sintetizzati, non la fonte del brief né l'identità di chi ha generato. Può conservare due osservazioni qualitative, anche discordanti:
- **Carattere visivo:** per esempio, il rapporto tra testo, immagine e composizione.
- **Chiarezza dell’azione visibile:** che cosa sembra azionabile nello stato mostrato, non se abbia funzionato.

I campi sono ancorati alle prime due prove citate, sulla stessa vista, stato e percorso; da screenshot identici non si può dedurre un vantaggio visivo. Un asse può non essere osservabile. Non diventa un punteggio e non cambia né il voto né la scelta tecnica, anche in un pareggio o se non è scelta nessuna alternativa. I report precedenti sono leggibili; l’assenza di un’osservazione resta ignota. La prova del compito richiede ancora la traccia del browser sul candidato esatto.

## Come falsificare le affermazioni
- I test unitari del runtime e le fixture di contratto `tests/critique-ledger.mjs` e `tests/repair-pipeline.mjs` verificano propagazione di un dettaglio omesso dal riepilogo, assenza del testo in review, risposte storiche, letture opposte, prove uguali e scelta o non scelta. Le fixture di inferenza non attestano qualità visiva o uso di un abbonamento.
- Su brief nuovi, congelati da un custode indipendente prima di generare, conservare anche sconfitte, pareggi, differenze funzionali e prove mancanti. Confrontare la generazione diretta a parità di provider/condizioni dove possibile, senza modificare il motore dopo aver visto i risultati. I compiti reali, i pareri di agenti e la preferenza di persone sono evidenze diverse; questa correzione non dimostra che l’output sia più bello.
