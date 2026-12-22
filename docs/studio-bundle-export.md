# Esportazione di una copia autonoma dello Studio

La CLI Linux può salvare una **copia statica autonoma** della versione attiva,
verificata tecnicamente. Il progetto aperto resta intatto e il sito non viene
pubblicato. La galleria non offre un comando per salvare questa copia.

Su **Windows e macOS** l’export non è implementato: anche una richiesta valida
arrivata allo scrittore viene rifiutata con `STUDIO_EXPORT_PLATFORM_NOT_QUALIFIED`.
Cambiare percorso o usare PowerShell non abilita lo scrittore. Questo limite
riguarda la **creazione** della copia, non la lettura dei file già consegnati.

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

## Riaprire la copia non significa ripristinare lo Studio

Conserva i file insieme e apri `index.html` da una tua copia attendibile:
è il sito, non un progetto Studio importato. HTML e CSS possono contenere
informazioni private, anche se la ricevuta non aggiunge informazioni sulla
sessione. Prima di condividere una copia, controlla contenuti e diritti.
Non sostituire né eliminare il progetto o il profilo originale: il bundle
non contiene chat, cronologia o impostazioni per riprendere la sessione.

Per **verificare di nuovo il sito su Linux**, usa l’installazione con il
worker e il browser isolato già disponibili. Imposta `DESIGN_HARNESS_BIN`
al binario installato, `COPIA` alla cartella contenente `index.html`, `PIANO`
a un piano di prova locale specifico per quel sito, esterno alla copia, e
`PROFILO_NUOVO` a un nuovo percorso privato distinto da quello originale e
dalla copia. Usa percorsi assoluti. Il comando non scarica dipendenze:

```sh
(
  : "${DESIGN_HARNESS_BIN:?indica il binario installato}" "${COPIA:?indica la copia del sito}"
  : "${PIANO:?indica il piano di prova}" "${PROFILO_NUOVO:?indica un profilo privato nuovo}"
  if [ -e "$PROFILO_NUOVO" ] || [ -L "$PROFILO_NUOVO" ]; then
    printf '%s\n' 'Il profilo di prova deve essere un percorso nuovo.' >&2
    exit 1
  fi
  DESIGN_HARNESS_HOME="$PROFILO_NUOVO" "$DESIGN_HARNESS_BIN" verify \
    --project "$COPIA" --flow "$PIANO" --offline --no-network --review-only --json
)
```

La verifica salva un **nuovo** risultato nel profilo di prova, non applica
modifiche al progetto e non installa né importa la sessione originale.
`PASS` riguarda il piano verificato, non l’estetica né il diritto di pubblicare;
se manca il worker o il browser, non dare la copia per verificata.
