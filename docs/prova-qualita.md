# Prova di qualità: cinque siti, con e senza harness

[English](en/quality-trial.md)

**22 dicembre 2026.** Cinque siti veri di settori diversi, rifatti due volte dalla stessa AI (Codex, `gpt-6.3-astra`, impegno medio) con la stessa richiesta: «Rifai il design del mio sito». La versione **senza** harness ha ricevuto le stesse schermate, gli stessi testi, il logo e le foto che l'harness aveva raccolto, e poteva lavorare liberamente nella sua cartella.

## Il voto

Il giudizio spetta all'utente, in una pagina senza etichette con ordine casuale. **L'utente ha votato e la sua conclusione è che la qualità del design non basta ancora.** Il dettaglio dei voti non è registrato qui, quindi non è indicato un vincitore. L'obiettivo è che l'harness vinca almeno 4 volte su 5 e superi il sito di partenza ogni volta che vince. È il gusto di una persona su cinque casi, non una prova statistica.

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

## Dopo il voto: metodo cambiato e siti rifatti

Lo stesso giorno sono stati cambiati quattro punti.

- **Riferimenti.** Da una lista breve a 220 siti pubblicati, guardati uno per uno e divisi in 11 temi e 54 sottotemi, almeno tre per sottotema: 146 hanno un riconoscimento Awwwards, 74 sono una scelta nostra ([come funziona](37-biblioteca-visiva.md)).
- **Come vengono visti.** Prima arrivava una miniatura della sola apertura. Ora l'AI vede l'apertura grande e quattro momenti dello scorrimento. Li vedono anche chi costruisce il sito e chi lo giudica.
- **Seconda stesura.** Ogni autore guarda la fotografia della propria pagina accanto a un riferimento e la ridisegna.
- **Regole.** Il meglio di cinque raccolte di skill, riscritto ([confronto](27-audit-delle-skill.md)).

| Sito | Proposte | Costruzione | Totale | Tempo | Controlli |
|---|---|---|---|---|---|
| Fonderia di campane | 8 · 234.534 | 3 · 104.655 | 339.189 | 17 min | Falliti all'inizio per due errori dell'harness, corretti; superati dopo una modifica |
| Studio di pilates | 8 · 233.121 | 3 · 103.041 | 336.162 | 15 min | Superati |

Il consumo sale di circa un terzo rispetto alla prima serie. A ciascun sito è stata poi chiesta una modifica (circa 35.000 token): un elenco troppo piccolo nella fonderia, parole troppo vicine nei titoli del pilates. La seconda è diventata una regola.

### Il giudizio dell'utente sulle versioni nuove

- **Fonderia di campane:** piace molto.
- **Studio di pilates:** respinte tutte e tre le proposte, «non rispettano minimamente il brand». Lo studio è color crema e marrone, calmo; le proposte erano verde menta con cifre enormi, senape, petrolio pieno. Il critico automatico e chi ha cambiato il metodo le avevano approvate: sbagliavano.

Le cause erano nel metodo. Le istruzioni chiedevano tre colori dominanti «non tutti presi dal marchio», vietavano il fondo crema e il corsivo anche a chi li usa come identità, e chi disegnava le proposte non vedeva il sito attuale. Ora:

- il direttore descrive prima il marchio (umore, colori esatti anche dal logo, voce dei caratteri, che cosa lo tradirebbe) e quella descrizione arriva a tutti;
- chi disegna vede il sito attuale;
- le tre proposte sono tre modi di vestire lo stesso marchio;
- il critico segna se un cliente abituale lo riconoscerebbe. Se la risposta è no, quella proposta non può essere consigliata.

Poi lo studio è stato rifatto da zero, con la stessa richiesta e senza suggerimenti. Le tre proposte tengono avorio, bruno, petrolio e terracotta del logo e il corsivo del sito attuale. Quella consigliata è diventata un sito completo.

| Sito | Proposte | Costruzione | Totale | Tempo | Controlli |
|---|---|---|---|---|---|
| Studio di pilates, dopo la correzione | 8 · 258.772 | 3 · 108.381 | 367.153 | 15 min | Superati |

Restavano due difetti, trovati guardando la pagina e non dai controlli: i tre archi del logo ricalcati come decorazione e, sul telefono, nessun pulsante per l'appuntamento nella prima schermata. Una modifica (36.738 token, 83 secondi) li ha tolti e i controlli sono rimasti superati. Entrambi sono diventati una regola per chi costruisce la pagina.

**Il giudizio dell'utente:** accettata, senza entusiasmo («non mi fa proprio impazzire però va bene così»). Il marchio ora c'è, la forza no: è il prossimo punto da migliorare. Un solo sito rifatto non dimostra che il marchio sarà rispettato sempre.
