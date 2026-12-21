# Design Harness · Studio desktop

La finestra riunisce progetto, conversazioni e tavolo di lavoro. Puoi usarla senza scegliere un sistema di design: apri un progetto, crea una sessione e descrivi l’azione che vuoi rendere semplice. Il motore conserva proposte e prove in locale. **Un esito OPEN indica che manca una verifica**, non un’approvazione implicita.

## Aprire la finestra

1. Installa gli archivi locali della beta come indicato nella guida di distribuzione. Servono Node e un browser **grafico** Chromium, Chrome o Edge già installato. Nessun download, account o componente grafico viene attivato automaticamente.
2. Avvia la voce **Design Harness** del pacchetto Linux o il comando `design-harness desktop`. Il launcher apre una finestra app dedicata con un profilo temporaneo isolato; le tue normali schede, cookie ed estensioni non vengono usati.
3. Il motore locale resta l’unico proprietario di progetti, sessioni e file. Chiudendo la finestra si chiudono il server UI e il profilo temporaneo; il lavoro salvato rimane nello spazio progetti. Chiudere la finestra **non** significa annullare una lavorazione del motore già in corso: usa **Attività → Ferma la lavorazione** se vuoi interromperla.

I pacchetti locali includono `parse5@8.0.0` e la sua dipendenza `entities@6.0.1`, con licenze; dalla cartella sorgente il comando `npm ci` usa il lockfile e non avvia gli script dei pacchetti.

Se il sistema non trova il browser, imposta `DESIGN_HARNESS_BROWSER` al percorso assoluto dell’eseguibile di Chromium, Chrome o Edge **grafico**. Non impostare questa variabile sul browser solo headless usato dal worker Playwright. Non spegnere la sandbox del browser. Un display non disponibile resta un limite dell’ambiente.

Per eseguire dai sorgenti con il binario già compilato:

```sh
npm --prefix apps/desktop ci --ignore-scripts --no-audit --no-fund
export DESIGN_HARNESS_BIN="/percorso/assoluto/design-harness"
export DESIGN_HARNESS_RESOURCES="$PWD"
node apps/desktop/launcher.mjs
```

Per registrare facoltativamente il programma nel menu Linux dopo una installazione locale, indica il **launcher installato**, non una build provvisoria:

```sh
node apps/desktop/register-linux.mjs install "/percorso/assoluto/al/launcher/design-harness"
node apps/desktop/register-linux.mjs remove
```

La registrazione opera sotto XDG_DATA_HOME dell'utente, non richiede privilegi e protegge le voci modificate. Non installa il binario e non cancella i progetti. Nei pacchetti che già forniscono la scorciatoia questa procedura è facoltativa.

## Dalla ricerca alla scelta

Il primo messaggio di una nuova sessione apre **Ricerca visiva**. Scrivi una domanda, scegli un criterio e indica parole chiave per cercare nella raccolta locale. Puoi salvare più ricerche. Per un obiettivo diverso, crea una nuova sessione.

Le tavole vengono preparate separatamente dall’agente attraverso la CLI. **Aggiorna** rilegge la sessione. La **Galleria** mostra tutte le direzioni e **Confronta** ne affianca due. Apri una tavola per ingrandirla e cambia vista prima di aggiungere una nota. Il cuore salva un preferito. **Scegli** richiede la conferma di una sola finalista con tutte e quattro le viste disponibili. Occorrono almeno due direzioni, salvo il caso di un mockup già approvato. Con **Rifiuta tutte** puoi spiegare cosa cambiare e riaprire la ricerca.

Quando è disponibile un’implementazione, **Versioni** mostra le catture salvate. Verifica tecnica, giudizio professionale e gusto personale sono indipendenti. Confronta una versione con quella da cui deriva sullo stesso percorso, stato e formato. **Richiedi revisione** lega problema, effetto e aspetti da conservare alla cattura visibile. **Ripristina versione** cambia la versione attiva nello studio privato e lascia intatti i sorgenti.

**Biblioteca** raccoglie i riferimenti del progetto e le opere pubbliche incluse nell’installazione. Apri un’immagine per ingrandirla e controlla provenienza, scopo e limiti. Puoi cercare nelle note per compito, contenuto, comportamento o relazione. Con un obiettivo aperto puoi selezionare fino a quattro riferimenti autorizzati e avviare uno studio con una domanda specifica. La selezione conserva l’ordine dei clic anche cambiando filtro. Le immagini riservate alla consultazione locale restano fuori dagli studi. I **Criteri facoltativi** illustrano eccezioni e verifiche. La finestra non importa file né apre gli indirizzi delle fonti.

Quando il motore non può confermare lo stato di un incarico, puoi consultare la biblioteca e revocare la visione per gli invii futuri, ma non avviare nuovi studi, ricerche o varianti. La revoca non ritira copie già inviate e non interrompe automaticamente incarichi già avviati. Se un esito non è confermato o hai un’altra finestra aperta, usa **Aggiorna** in Biblioteca per rileggere il permesso attuale: la sincronizzazione automatica tra finestre non è verificata.

Il bridge consente soltanto le operazioni di consultazione, ricerca e decisione dello studio. La risposta normalmente è limitata a 4 MiB. Le sole eccezioni sono le tavole PNG e i confronti (45 MiB), le singole catture e le immagini della biblioteca (24 MiB). L’anteprima HTML isolata conserva i limiti più bassi descritti sotto.

## Conversazione e tavolo di lavoro nelle altre sessioni

**Conversazione** serve a esprimere o cambiare un obiettivo. **Tavolo di lavoro** serve a esaminare proposte e prove. Puoi cambiare pannello senza perdere la bozza non inviata, finché la finestra resta aperta. Su una finestra stretta, usa il menu **Vista** per selezionare la sezione: anteprima, alternative, ricerca, attività, verifiche o cronologia. **Studio connesso** indica solo la connessione dell’app al suo servizio sul dispositivo, non la scelta del provider né l’esito di una lavorazione.

In **Alternative** confronta i documenti prima delle spiegazioni. **Opzioni di anteprima** ti permette di distinguere una ricostruzione statica da una cattura già registrata. Preferire una direzione non modifica i file. Il comando per rifiutarle tutte compare solo se la lavorazione può ricevere quel rifiuto. In **Verifiche**, il carattere visivo e la chiarezza dell’azione vengono riportati separatamente quando ci sono due catture attribuibili. Un giudizio qualitativo non dimostra gradimento o riuscita di un’azione da parte di persone reali.

## Cose che puoi fare

- Creare un progetto gestito, oppure aprire esplicitamente una cartella esistente; creare sessioni e conservare conversazioni indipendenti. Invio manda il messaggio, Maiusc+Invio inserisce una riga. Un rifiuto del motore non elimina il testo non inviato.
- Aprire le impostazioni del progetto, scegliere il provider, il modello locale già installato e il profilo. La ricerca online permette solo metadati pubblici senza account ed è disattivata per impostazione predefinita. L’invio di brief e immagini al modello remoto è un’opzione separata, anch’essa disattivata. Il programma non chiede password o chiavi nella chat.
- Guardare la versione selezionata a 390×844, 768×1024 o 1440×900 **pixel CSS reali**, anche se il piano di lavoro disponibile è più stretto. Solo la visualizzazione viene scalata. Scegli fra **Anteprima senza interazioni**, con il CSS, le immagini e i font locali inclusi, e **Cattura del browser**, che mostra l'immagine originale verificata per quel formato quando disponibile. Una cattura mancante non viene ricostruita. I due tasselli del confronto usano lo stesso formato.
- Confrontare due alternative: differenza, motivazione e decisione precedono i render; **Apri verifiche** rimanda alla prova concreta quando manca. Puoi cambiare entrambi i lati, esprimere una preferenza o rifiutare tutte le proposte. La scelta non modifica i file né diventa automaticamente un PASS. Se l’unico motivo di OPEN è che il confronto documentato non ha stabilito una preferenza comune, **Verifiche → Confronta le proposte** permette di salvare una delle direzioni, anche quella già in anteprima. È la base del prossimo messaggio che invii: non avvia da sola una verifica e non applica modifiche.
- Leggere fonti/diritti, fasi effettive e verifiche con relativi limiti. In **Verifiche**, i rilievi qualitativi della revisione restano separati dagli esiti tecnici. Mostrano la versione, la superficie citata, la conseguenza ipotizzata, l’intervento e come ricontrollare. «Non osservabile» indica una prova mancante: non assegna priorità né propone una modifica. Un elenco vuoto non mostra dati inventati. La UI aggiorna lo stato mentre il motore lavora; le schede in background non fanno polling.
- Cambiare l’anteprima dalla cronologia senza toccare alcun file. **Applica al progetto**, quando disponibile per la versione verificata, è un’operazione diversa: richiede conferma esplicita, come l’annullamento delle modifiche applicate. Il coordinatore protegge le modifiche locali in conflitto. In **Cronologia** mostra anche lo stato del registro: puoi riprendere un’operazione interrotta solo con conferma, oppure annullare una modifica ai file quando il motore lo consente. Un conflitto disattiva le azioni; un’anteprima diversa dalla versione verificata non è applicabile. In **Verifiche**, il pulsante per eliminare le prove compare solo quando il motore autorizza l’operazione e chiede una conferma distinta; non tocca i sorgenti.
- Copiare manualmente le risposte dell’agente tramite il pulsante **Copia risposta**. Usa solo il permesso di scrittura esplicito del browser; non legge mai gli appunti.
- Usare il menu su schermi stretti, spostarsi tra conversazione e tavolo, navigare da tastiera e annullare i dialoghi con Esc.

## Confini di sicurezza e architettura

Shell locale senza servizi esterni, con parse5 per delimitare l'HTML visualizzato. Node avvia una porta effimera su 127.0.0.1 e il browser in modalità app, ma non implementa un secondo orchestratore. Il solo protocollo è `design-harness ui` via stdin/stdout: `{v:1,id,op,input}` → `{v:1,id,ok,output|error}`. Ogni azione ha un nome limitato e dati JSON; nessuna stringa shell. Il coordinatore Rust convalida progetto, sessione, proprietà degli oggetti, permessi, prove e conflitti.

Bootstrap monouso casuale in un file privato del profilo temporaneo, non nella riga di comando; cookie HttpOnly/SameSite Strict ristretto a `/rpc`, controllo esatto di Host/Origin, richieste JSON limitate, separazione stderr, nessuna telemetria né log del prompt. Le schermate che visualizzano titoli, testi e risultati usano nodi DOM testuali, non HTML interpretato. Un mount effimero con identificativo opaco serve solo byte della snapshot, mai percorsi del filesystem. Il CSS e le immagini/font locali usano riferimenti relativi al bundle; Ciascuna risorsa e immagine di cattura pesa al massimo 512 KiB; i loro byte complessivi, prima del base64, sono limitati a 2 MiB per variante. Per CSS esterno, HTML attivo, SVG da file o formati non supportati è meglio usare le catture realmente registrate; la vista non li rappresenta. Il render usa doppio sandbox (iframe e CSP), senza script, fetch, invio di form, permessi di appunti, cookie della sessione o richieste esterne. Gli hint HTML di rete e i reindirizzamenti automatici vengono rimossi; la CSP limita i CSS/immagini/font al solo mount. È un **render isolato non interattivo**, non una prova di navigazione. I test del flusso interattivo sono del worker browser, sulla versione specifica e con prove separate.

## Anteprima di applicazioni compilate

Il render statico non esegue React, Vue o altri framework. L’opzione sicura per app già compilate è collaudare un output statico esplicitamente autorizzato: il worker isolato, non la UI desktop, esegue soltanto il bundle servito localmente e produce la cattura e il grafo osservati. Non vengono avviati `npm run`, script del progetto, plugin, installazioni o server di sviluppo. Sorgenti che richiedono build, un backend o SSR restano **OPEN** se non esiste un output statico compatibile. Non è un sistema HMR per framework generici.

## Piattaforme e verifiche

La finestra dedicata utilizza il browser grafico del sistema, non un motore web nativo impacchettato nell’app. Non dichiariamo una compatibilità con Windows, macOS o un desktop grafico non collaudato. Le piattaforme certificate sono solo quelle indicate nel registro di rilascio del progetto.

## Riprodurre le prove

```sh
node --test apps/desktop/test/*.test.mjs

# Su un host con Playwright e il suo Chromium installati:
PLAYWRIGHT_MODULE=/percorso/a/playwright-core \
CHROMIUM_BIN=/percorso/al/Chromium-sandboxato \
node apps/desktop/test/ui-browser.mjs

# Collega anche il vero binario Rust e un archivio SQLite isolato:
export PLAYWRIGHT_MODULE=/percorso/a/playwright-core
export CHROMIUM_BIN=/percorso/al/Chromium-sandboxato
export DESIGN_HARNESS_BIN=/percorso/assoluto/design-harness
export DESIGN_HARNESS_RESOURCES="$PWD"
node apps/desktop/test/gallery.mjs
node apps/desktop/test/real-engine.mjs

# Con il worker compilato e le stesse variabili, prova una snapshot CSS e le catture reali:
node apps/desktop/test/real-bundle.mjs

# Misure del confronto e navigazione reale da tastiera; dati delle alternative sintetici:
node apps/desktop/test/ux-layout.mjs

# Rilievi strutturati e legacy nel browser reale; l’IPC usa dati di prova dichiarati:
node apps/desktop/test/critique-view.mjs

# Guida nei confronti inconcludenti, senza promuovere OPEN né avviare altre operazioni:
node apps/desktop/test/ambiguity-view.mjs
```

Il primo gruppo prova HTTP e processi locali, handshake, rifiuti, errori, timeout, limiti, registrazione/rimozione e conservazione dei file personalizzati. Il secondo esegue il vero DOM di Chromium, con un servizio dati di test etichettato, coprendo i flussi UI e sei larghezze. Per screenshot sintetici locali imposta `DESIGN_HARNESS_UI_EVIDENCE` a una directory nuova. Il terzo è un’integrazione reale UI → transport → Rust → SQLite con HOME isolata, nessun eseguibile provider e nessuna quota: verifica persistenza dopo ricarica e OPEN quando manca un modello. Il quarto attraversa anche il worker browser e i file della snapshot. **Il Chromium headless non dimostra l’apertura dal menu, la finestra del sistema operativo, il supporto alle tecnologie assistive o la disponibilità di un abbonamento commerciale autenticato**; per questi gate è richiesto un collaudo separato sul sistema destinazione.

Il componente clipboard ha un’attribuzione e una licenza separata in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
