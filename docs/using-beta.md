# Design Harness: dalla cartella alla decisione
1. Parti dall’archivio privato specifico per il sistema. Il kit Linux è offline dopo aver installato Node e un browser compatibile; usa la [guida all’installazione](../packaging/README.md). `design-harness doctor --json` non invia prompt né apre account.
2. Avvia `design-harness-desktop`. Crea un progetto vuoto oppure scegli una cartella statica autorizzata. Se contiene già un’app, lavora inizialmente su una copia. Vengono conservate la cartella e le conversazioni separate per progetto, non i cookie del browser personale.
3. Nelle impostazioni scegli il modello. Con Ollama serve un modello locale preinstallato adatto alla generazione e alla comprensione delle immagini per l’intero ciclo. Un piccolo modello solo testo non può giudicare due screenshot. Non esiste un abbonamento obbligatorio per Design Harness. Per un provider esterno installa da te la CLI ufficiale, usa un account di cui disponi e autorizza l’invio: la presenza della CLI non certifica abbonamento o limiti. Se imponi costo massimo zero e questo non è verificabile, il motore non fa la chiamata.
4. Scrivi un obiettivo verificabile: «Sul telefono voglio aprire l’indirizzo del prossimo appuntamento senza confonderlo con un cliente omonimo». Il motore conduce ricerca, confronto, verifica e correzione senza obbligarti a decidere lo stile. Scegli un’alternativa o rifiutale tutte. La selezione automatica non è un’approvazione attribuita a te.
5. Confronta anteprime e catture su telefoni, tablet e desktop; nella scheda Controlli distingui una prova fallita da una non eseguibile. L’anteprima nel pannello non ha privilegi e non esegue script arbitrari. Le interazioni reali si eseguono nel browser del worker, senza la tua sessione o rete esterna.
6. L’originale non cambia durante ideazione e prove. «Applica» effettua una scrittura soltanto se la versione è verificata; «Annulla» preserva le modifiche successive in caso di conflitto. Un’interruzione durante l’applicazione lascia un journal recuperabile. Nel pannello attività puoi fermare la lavorazione. La rimozione dell’installazione non elimina progetti né prove.

## Scegliere una singola integrazione, senza collegare altri account

**Ho già Codex.** Usa l’applicazione ufficiale del provider per verificare personalmente che l’account e il metodo d’accesso siano quelli del tuo abbonamento. Non inserire chiavi, cookie o password nella chat di Design Harness. Nella shell apri **Impostazioni**, seleziona **Codex** come unico provider e consenti l’invio remoto soltanto se vuoi trasmettere il brief fittizio e gli eventuali allegati per quella lavorazione. Parti da un progetto di prova, con un compito semplice e controllabile, senza applicare modifiche all’originale. La disponibilità del comando non prova che l’account sia autenticato; per la diagnostica usa `design-harness doctor --json`. Se la CLI o la modalità non è disponibile, non sostituirla con una chiave a consumo per superare l’errore. Percorso del client e fonti: [integrazione Codex](adr-provider-reuse.md).

**Ho già Claude Code.** Verifica il tuo accesso nella CLI ufficiale Claude Code, poi scegli **Claude Code** nelle Impostazioni di Design Harness, senza configurare Codex né DeepSeek. Scegli il progetto fittizio e autorizza esplicitamente le richieste remote prima di avviare la conversazione. Nei controlli finali distingui una risposta testuale da una verifica con screenshot realmente ricevuti: se le immagini non sono supportate, il confronto visuale resta aperto. Non abilitare addebiti per sbloccare una quota raggiunta. Percorso del client e fonti: [integrazione Claude Code](adr-provider-reuse.md).

Per entrambi: un limite sul numero di chiamate non garantisce il prezzo. Il kit non verifica i termini del tuo account né ha effettuato queste prove con abbonamenti reali. Con un massimale monetario inderogabile che il client non può garantire, la chiamata non parte. **Non voglio inviare nulla a un servizio esterno:** resta sul provider locale; se il modello installato non è capace di generare o vedere le immagini necessarie, l’app deve dichiararlo, non inventare un risultato.

## Controllare da terminale
Da una cartella autorizzata:
```sh
design-harness doctor --json
design-harness research --text "Aprire la prossima prenotazione" --offline --json
design-harness create --brief brief.md --provider ollama --model MODELLO_LOCALE --profile fast --review-only --json
design-harness verify --flow percorso.json --json
design-harness status --run ID --json
design-harness report --run ID --redact --json
design-harness apply --run ID --candidate best --json
design-harness restore --run ID --journal JOURNAL --json
```
`report --redact` produce una vista a campi consentiti, non invia nulla. I PNG di riferimenti professionali richiedono provenienza e confronto coerenti; una pagina citata in biblioteca non è una prova professionale. Le impostazioni predefinite impediscono richieste di ricerca online o account a pagamento. Con `--online-research` la ricerca consulta fonti selezionate con vocabolario controllato; i timeout restano lacune segnalate.
Una fixture semantica riproducibile con più omonimi è in `tests/acceptance`. Non usare infrastrutture, dati o account reali senza autorizzazione.

## Compatibilità dichiarata
Un progetto statico con `index.html`, CSS, font, immagini e JavaScript locali referenziati è compatibile nei limiti dello snapshot. È possibile provare una build statica già prodotta da un framework: il motore non installa plugin, esegue package script o ricostruisce un backend. Modifica autorizzata: l’entry HTML, non i moduli sorgente del framework. SSR, backend autenticati e pagine live arbitrarie non sono certificati. La verifica automatica di flusso e accessibilità non sostituisce test con persone. Vedi [la matrice attuale](STATO.md).

## Preparare il browser delle verifiche
Dal launcher installato, `design-harness setup browser` verifica il browser interno senza scaricare; `--check` è equivalente. Se Chromium del worker manca e vuoi installarlo, aggiungi `--download`. Non è il browser della finestra: una prova riuscita attesta che il Chromium previsto riesce a renderizzare la pagina di test con la sua sandbox. Se un eseguibile già presente non parte, consulta `doctor --check-browser`: il programma non aggira la sandbox e non sovrascrive il browser. Un binario compilato eseguito direttamente dal sorgente usa `doctor --check-browser` per la sola diagnosi; il download esplicito è una funzione del launcher del kit.

## Esportare e recuperare
Dopo una selezione conclusa, usa **Cronologia → Esporta la guida di design** oppure `design-harness export --run ID --out /percorso/nuova-cartella --json`. La cartella non deve esistere. La guida separa intenti da misure CSS osservate; include compito, decisioni, token, provenienza, inventario diritti, stato verifiche e ricevuta SHA dei file. Non copia gli asset del sito né assegna a te un’approvazione mai data. L’export può contenere informazioni del progetto: non pubblicarlo automaticamente.

La sezione **Verifiche** e `design-harness report --run ID --json` distinguono i rilievi qualitativi dai controlli tecnici. `DESIGN-CRITIQUE.md` presenta osservazione, intervento suggerito e retest; `design-critique.json` conserva i riferimenti alle prove della versione citata. Dove una prova manca, il rilievo è non osservabile, senza punteggio. Il formato attuale esporta normalmente dieci file e la ricevuta SHA; archivi di run anteriori al formato di critica possono avere solo gli otto file di base e la ricevuta. Un voto privo di rilievi non dimostra che non esistano problemi.

Se in **Verifiche** compare «Il confronto non ha stabilito una preferenza comune», apri **Confronta le proposte** e usa **Usa questa direzione** sulla base che vuoi tenere. Poi scrivi il prossimo messaggio, per esempio «Partiamo da questa direzione e rendiamo più facile trovare il prossimo appuntamento». Salvare una direzione non avvia da solo una lavorazione, non cambia i file e non trasforma OPEN in PASS. Il suggerimento compare solo quando il rapporto documenta proprio questo motivo; non viene usato come spiegazione generica per altri casi OPEN.

`status --run ID --json` mostra i journal di modifica, anche se la UI non era aperta. Per completare una scrittura interrotta usa il controllo nella cronologia oppure `recover --run ID --journal JOURNAL`; per annullare una scrittura terminata usa `restore`. Un conflitto segnala che un file è cambiato: confronta le copie, non forzare l’operazione. `resume --run ID` riguarda invece la **lavorazione di design**, non la scrittura dei file: riusa le ricevute concluse e il budget residuo. Se una chiamata al modello è partita ma manca la ricevuta, non viene inviata alla cieca una seconda volta.

### Pausa o arresto da terminale
Da un secondo terminale, indicando lo stesso progetto e l’ID che trovi in `status` o in Cronologia:

```sh
design-harness pause --project /progetto --run ID --json
design-harness status --project /progetto --run ID --json
design-harness resume --project /progetto --run ID --json
```

Per `create` e `redesign`, `pause` accoda la richiesta. Non interrompe un voto o una cattura già avviati e attende il punto sicuro **dopo la critica**, prima del verdetto. Finché `status` dice `running`, non è ancora fermo. Lo stato `paused` è distinto da un errore: il comando originale rende OPEN (uscita 3) e conserva il digest del checkpoint. `resume` riparte dalla fase di decisione nella **stessa run**, con le prove, le ricevute, la quota e la scadenza originali. Se nel frattempo è cambiato un file dello snapshot, resta OPEN senza modificare il progetto. Una pausa non disponibile o senza checkpoint non viene riprodotta da fasi arbitrarie. La ripresa dopo un crash senza pausa rimane un percorso distinto con una run figlia collegata.

Per fermare invece la lavorazione:

```sh
design-harness cancel --project /progetto --run ID --json
```

Una cancellazione accettata restituisce **130** e lascia uno stato `cancelled` consultabile con `status/report`. Il worker riceve la richiesta di arresto; il comando che stava elaborando restituisce 130 dopo che il lavoro in corso ha fatto ritorno. Non invia nuove richieste al modello, non azzera una prenotazione senza ricevuta e non tocca i sorgenti né i journal di modifiche. Ripetere `cancel` è sicuro, ma una run cancellata non riprende. Questo protocollo cooperativo è distinto da forzare l’arresto del processo o da `restore`/annulla scrittura.
