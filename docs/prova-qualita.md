# Prova di qualità: cinque siti, con e senza harness

**22 dicembre 2026.** Cinque siti veri di settori diversi, rifatti due volte dalla stessa AI (Codex, `gpt-6.3-astra`, impegno medio) con la stessa richiesta: «Rifai il design del mio sito». La versione **senza** harness ha ricevuto le stesse schermate, gli stessi testi, il logo e le foto che l'harness aveva raccolto, e poteva lavorare liberamente nella sua cartella.

## Il voto

Il giudizio spetta all'utente, in una pagina senza etichette con ordine casuale. **Il voto non è ancora stato dato: qui non c'è un vincitore.** L'obiettivo è che l'harness vinca almeno 4 volte su 5 e superi il sito di partenza ogni volta che vince. È il gusto di una persona su cinque casi, non una prova statistica.

## Misure

| Sito | Harness: richieste e token | Harness: controlli | Da sola: token | Da sola: tempo |
|---|---|---|---|---|
| Studio di pilates | 10 · 276.808 | Superati dopo una seconda correzione | 567.314 | 4 min |
| Sushi da asporto | 9 · 208.489 | Superati; ultima revisione non conclusa | 622.026 | 5 min |
| Museo | 9 · 212.173 | **Non superati:** nomi accessibili diversi dal testo visibile | 621.501 | 4 min |
| Rifugio alpino | 9 · 215.856 | Superati | 409.818 | 4 min |
| Fonderia di campane | 9 · 230.000 | Superati | 761.902 | 4 min |

L'harness impiega 11-12 minuti: circa sei per tre proposte, cinque o sei per costruire quella scelta. L'AI da sola è più veloce e fa una sola proposta. I token della versione senza harness sono per oltre il 90% riletture dalla memoria del servizio, che di solito pesano meno sul piano: **il confronto dei totali non dimostra un risparmio.**

## Che cosa non è andato bene

- **Museo.** Il sito consegnato ha ancora un difetto di accessibilità. La correzione riceveva il nome della regola, non l'elemento sbagliato. Ora riceve anche quello: ripetuta sullo stesso sito, una sola richiesta in più (27.256 token) ha risolto tutti i 12 controlli falliti. Nel confronto alla cieca resta la versione consegnata all'inizio.
- **Studio di pilates.** La prima correzione si è fermata per un errore dell'harness, poi risolto. È servita una richiesta in più.
- **Sushi.** Una correzione valida è stata scartata per un elenco di prove incompleto. Ora viene tenuta. La foto di partenza è piccola e si vede.
- **Finestra.** Nella prova della fonderia ha smesso di seguire un lavoro che proseguiva. Il sito è arrivato in fondo; il difetto è corretto e coperto da una prova automatica.
- **Caratteri.** La raccolta ha dodici famiglie: due siti su cinque usano la stessa coppia. Con l'uso rischia di diventare uno stile riconoscibile.
- **Pagine interne.** Scrivendo l'indirizzo senza `www`, l'harness leggeva solo la prima pagina dei siti che stanno su `www`. Trovato nella revisione finale e corretto. Le cinque prove usavano già l'indirizzo giusto e non ne hanno risentito.
