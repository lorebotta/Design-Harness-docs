# Esportazione di una copia autonoma dello Studio

Questa estensione del motore locale è accessibile dalla CLI, non dalla
galleria. Il percorso di esportazione è stato provato separatamente su Linux.
Non tocca il progetto aperto, non pubblica il sito e non significa che il
design sia approvato da una persona.

## Contratto locale

Il comando Rust `design-harness ui` legge da stdin una singola richiesta
versione 1, con `op: "studio"`, gli ID della sessione/progetto esistente
e il comando `export_bundle`. Il percorso qui indicato è solo un esempio.

```json
{"v":1,"id":"handoff","op":"studio","input":{"project_id":"ID_PROGETTO","session_id":"ID_SESSIONE","command":{"action":"export_bundle","revision":7,"run_id":"ID_VERSIONE_ATTIVA","path":"/percorso/privato/Copia sito","confirm":true}}}
```

Sostituire gli ID e la revisione con quelli della sessione corrente. È
esportabile solo la versione attiva con verifica tecnica PASS. La directory
finale non deve esistere. Il suo genitore deve già esistere, essere privato,
appartenere all'utente e stare fuori dal progetto e dal profilo Design
Harness. I collegamenti simbolici sono rifiutati. Se il filesystem non
supporta la pubblicazione atomica senza sovrascrittura, l'export si ferma
anziché usare una copia sul posto. L'export non richiede un provider.

Il formato comprende `index.html`, l'eventuale `styles.css`, gli eventuali
font incorporati per i quali l'app contiene i byte e gli avvisi OFL esatti, e
`studio-bundle.json`. La ricevuta elenca gli SHA-256 e le dimensioni, lega
gli avvisi alle facce utilizzate e omette brief, storia, percorsi locali e
credenziali. È una ricevuta di integrità, non una firma o una licenza sul
contenuto del progetto.

Restano fuori foto, font importati, sottocartelle o origini non portabili,
permessi non dimostrati e nuove dipendenze in rete. Il comando non
esporta uno snapshot con dipendenze mancanti o non attestate. Non offre
un endpoint di lettura per pacchetti arbitrari.

La copia si può aprire alla sua pagina iniziale senza il vault originale.
Una nuova verifica tecnica è indipendente dai punteggi originali: usare il
verificatore offline con un piano di prova locale e il browser isolato
disponibile. Il comando non importa sessioni, non applica modifiche al
progetto e non installa nulla. Windows/macOS e il percorso grafico non
sono qualificati per questo comando.
