# Studio visivo sulla PR 1

Lo studio conserva lavoro e versioni nel profilo locale. Il progetto sorgente resta intatto durante ricerca, scelta, verifica e ripristino della copia di lavoro. Per una prova usare una cartella dedicata e un profilo separato. Non importare materiale riservato in una prova destinata a uscire dal dispositivo.

**Per consegnare un sito senza il progetto originale:** la [guida alla copia autonoma](studio-bundle-export.md) distingue l’apertura del sito dal ripristino della sessione. In questa versione l’esportazione è disponibile solo nella CLI Linux, non nella galleria né nella CLI Windows/macOS.

## Preparare la copia di sviluppo

Per **provare dai sorgenti** la revisione scelta su Windows x64 (non il vecchio ZIP portatile), usa una nuova copia locale della revisione e un progetto fittizio. Non usare il checkout o il profilo che contengono il tuo lavoro, directory collegate (junction) o una copia in uso da altri processi. Servono PowerShell 7, Node 26 x64 con npm, Rustup con il toolchain MSVC x64 esatto indicato in [`rust-toolchain.toml`](../rust-toolchain.toml), strumenti di compilazione C++ x64 e Windows SDK per il linker, e un browser **grafico** Chrome o Edge già installato. Questa procedura non installa i prerequisiti, non avvia modelli e non certifica la compatibilità Windows.

Da PowerShell, nella radice di quella copia (per cambiare directory usa `Set-Location -LiteralPath 'C:\Prove\Studio Caffè'` sostituendo l’esempio con il tuo percorso):

```powershell
npm.cmd --prefix apps/desktop run studio:prova-windows
```

Il comando chiede a Cargo e a npm di usare le cache esistenti. Solo se vuoi consentire il recupero delle **dipendenze dai registri** per una prima compilazione, usa invece `npm.cmd --prefix apps/desktop run studio:prova-windows -- --consenti-registri`. Il download dei browser o dei modelli non fa parte di questo passaggio. Le opzioni offline dei gestori non sono un isolamento di rete del sistema. Non modificare le protezioni di Windows.

La prima riga della prova indica una nuova cartella sotto `%LOCALAPPDATA%`. Eseguibile, intermedi di compilazione e profilo le appartengono; le dipendenze JS e il worker compilato sono nella nuova copia sorgente. La procedura rifiuta una copia con dipendenze o worker compilati già presenti; non li cancella. Un errore interrompe la sequenza: non aprire un vecchio EXE per aggirarlo. Conserva il messaggio della fase fallita e le cartelle. Solo dopo il successo di **tutte** le fasi si apre la finestra.

Se la prima finestra si chiude normalmente e il profilo esiste, la procedura scrive una ricevuta di versione 2 in `prova-riuscita.json`. Per riaprire **la stessa prova senza ricompilare**, torna nella medesima radice sorgente e indica la cartella assoluta stampata al primo avvio. Il comando controlla che copia sorgente, cartella di prova e profilo siano ancora quelli registrati e che l'eseguibile abbia gli stessi byte. Non scarica dipendenze, non crea un progetto e non riprende automaticamente una lavorazione.

```powershell
$prova = Read-Host 'Percorso della cartella della prova riuscita (senza virgolette)'
npm.cmd --prefix apps/desktop run studio:prova-windows -- --riapri-prova "$prova"
# Per inviare JSON dalle pipeline PowerShell degli esempi successivi:
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = $OutputEncoding
```

La ricevuta di versione 1 non contiene l'impronta e non permette una riapertura verificata. Conservala insieme al profilo; lo strumento non cancella o aggiorna le vecchie prove, non sostituisce il programma e non apre una copia diversa. Se il controllo non passa, usa una nuova copia sorgente verificata per una nuova prova; non prendere un EXE da un'altra compilazione. Il controllo riguarda l'eseguibile e l'identità delle cartelle, non verifica i contenuti del profilo, il codice JavaScript, il worker o il commit. Usa la stessa copia sorgente non modificata. L'impronta non è una firma o una prova di compatibilità Windows.

Il comando di riapertura imposta le variabili solo per la finestra che avvia. Gli esempi CLI più avanti presuppongono che l'operatore abbia già configurato esplicitamente `DESIGN_HARNESS_BIN`, `DESIGN_HARNESS_RESOURCES` e `DESIGN_HARNESS_HOME` per un binario verificato e un profilo di prova separato.

Il browser grafico della [finestra](../apps/desktop/README.md) non è quello delle verifiche. Per le prove frontend occorre il Chromium richiesto da Playwright nel [lockfile](../workers/browser/package-lock.json): `npm.cmd --prefix workers/browser run setup:browser` ne richiede esplicitamente il download se manca. Su Windows la prova locale usa `DESIGN_HARNESS_CHROMIUM` con il percorso assoluto di `chrome-headless-shell.exe` della revisione 1255.

## Dalla richiesta alla prima tavola

Nella finestra crea un progetto e una sessione. Descrivi il compito del visitatore. Apri **Biblioteca** per consultare i materiali del progetto, oppure avvia la ricerca con una domanda. Crea più studi per esplorare alternative. La conferma di un preferito serve al confronto. Per scegliere la direzione da sviluppare occorre una conferma distinta.

Per riprodurre lo stesso ingresso da PowerShell, indica il percorso assoluto di una cartella di prova esistente in `$project`. Il codice 3 di `create` e `redesign` indica che la ricerca è aperta. Se il sito esiste solo online, usa contenuti che si possono studiare e segnala che manca il sorgente. Con il solo brief la ricerca rimane locale.

```powershell
$start = & $env:DESIGN_HARNESS_BIN redesign --project $project --text 'Confrontare i formati di due stampe e scegliere il bordo.' --json | ConvertFrom-Json
function Invoke-DesignStudio([hashtable]$Command) {
  $request = @{v=1; id='studio'; op='studio'; input=@{
    project_id=$start.project_id; session_id=$start.session_id; command=$Command
  }}
  $reply = $request | ConvertTo-Json -Depth 40 -Compress | & $env:DESIGN_HARNESS_BIN ui | ConvertFrom-Json -Depth 60
  if (!$reply.ok) { throw $reply.error.code }
  $reply.output
}
$state = Invoke-DesignStudio @{action='research'; revision=$start.revision;
  question='Come rendere leggibile il margine originale?';
  query=@{relation='margine'}; methods=@('taste-composition')}
$study = $state.studies[-1].id
$task = Invoke-DesignStudio @{action='context'; id=$study}
```

`context` prepara i dati in memoria. L'autore riceve la domanda, il brief, i criteri attivati e le fonti scelte con le immagini ammesse. Se `text_only` è vero, le immagini mancano. `source_ids` omesso usa la ricerca per parole nelle annotazioni, un elenco esplicito limita la ricerca a quei riferimenti e un elenco vuoto non ne include nessuno. Le [fonti di esempio](../knowledge/studies/README.md) sono ispirazione. Per inserire un'immagine in una tavola serve il ruolo `asset`.

L'operazione `library` usa lo stesso protocollo con `project_id` e `command`, senza `session_id`. Consente `list`, `picture`, `search`, `methods`, `import`, `font_list` e `font_import`. L'importazione richiede il file locale, la sua impronta SHA-256 e i permessi. I nomi passati in `font_names` di una ricerca sono gli unici consentiti per quella direzione. In assenza di una scelta esplicita sono disponibili le tre varianti incluse nella finestra. Per mostrare all'esterno nomi di font importati serve `share_font_names`. La licenza e il consenso per l'uso sul sito vanno verificati separatamente.

Una tavola manuale senza livelli di testo può avere font_names vuoto. Per un titolo, una cifra o un’etichetta, assegna alla tavola almeno un file consentito che copra i caratteri: il compositore non attinge ai font di sistema. Se il file non è assegnato alla tavola, la prova si ferma (FONT_OUTSIDE_STUDY); torna alla ricerca e crea uno studio con una faccia ammessa prima di riprovare. La prova locale Qwen richiede già almeno un file. Nel sito puoi scegliere una famiglia CSS di sistema anche se la tavola ha usato un file; per incorporare quel file nel sito deve risultare anche in site_fonts. Il permesso per la tavola non basta.

## Foto del posto e logo

Prima di inviare il brief, apri **Sito e materiali**. Puoi rendere obbligatoria la presenza di foto reali e logo originale anche senza rete. Per una ricerca pubblica, abilitala nelle impostazioni del progetto e autorizza la pagina HTTPS. Con un unico indirizzo HTTPS semplice nel brief, la finestra propone di esaminarlo. Controlla l'indirizzo e i due requisiti proposti per la prima ricerca. Puoi deselezionarli. Nessun contatto prima della conferma. Usa **Cerca sul sito** per aggiungere pagine a una ricerca.

Da CLI aggiungi a `create` o `redesign` le opzioni pertinenti. `--online-research --public-page URL` legge il documento indicato. Con `--explore-site` il motore legge prima robots.txt e prova anche fino a tre pagine collegate sullo stesso dominio e protocollo. `--require-logo` e `--require-photo` bloccano la regia senza fonti adatte. La lettura non esegue script, non segue redirect e non accede ad account. Le schede social e le recensioni individuate restano riferimenti alla fonte.

Con **Carica fino a 6 anteprime dallo stesso sito** l'harness cerca prima un marchio e distribuisce le altre letture fra le nuove pagine, senza ripetere lo stesso indirizzo. La scelta vale soltanto per quella ricerca. **Interrompi anteprime** ferma le letture successive. Ogni altro dominio ha un controllo separato. Le immagini indicate dai dati strutturati di post e recensioni sulla pagina sono segnalate come da verificare. I profili esterni non vengono aperti automaticamente.

Le miniature in **Anteprime da verificare** permettono di tornare alla fonte. La singola anteprima è disponibile anche per gli altri file PNG, JPEG e WebP. Le immagini restano nella vista corrente, senza richieste al riavvio. Esamina soggetto, dimensione originale e condizioni di utilizzo. Una possibile foto può essere un elemento grafico. La conferma richiede identificazione, licenza e permessi. Il programma rilegge il file e verifica l'impronta prima di salvarlo. Una copia ottenuta dal web rimane locale. L'uso sul sito, la modifica e la redistribuzione sono permessi distinti. La voce **Da autorizzare** indica cosa manca nella biblioteca per la regia locale. La disponibilità dipende dal progetto e dai permessi.

**Biblioteca → Dettagli → Crea variante** permette di regolare luminosità, dimensioni e punto focale se la foto originale ammette modifiche. La copia mantiene provenienza e permessi. Aumentare il numero di pixel non aggiunge informazioni. Il marchio rimane intero. I controlli delle tavole e delle sei larghezze HTML confrontano il risultato con e senza il materiale richiesto. Per la prova browser usa immagini locali con `img` o `picture`. La variazione dei pixel non misura la riconoscibilità del soggetto.

## Prova con GPT-6.2 Sol high e piano ChatGPT

Per le prove del motore su Windows usa [test-sol.ps1](../tools/test-sol.ps1) con PowerShell 7. Le stesse operazioni dello studio eseguono la regia, assegnano gli allegati, compongono i livelli, registrano le immagini e chiedono il confronto. I casi usano dati sintetici fissi in un profilo nuovo. Build, Develop, Verify e Review simulano la scelta della prima proposta per esercitare lo sviluppo. I progetti dei clienti rimangono esclusi. La finestra ordinaria può rileggere il risultato. L'apertura di un canale esterno per i progetti di lavoro rimane esclusa dalla build ordinaria.

| Comando da eseguire nella radice di sviluppo | Effetto |
|---|---|
| `./tools/test-sol.ps1` | Controlli simulati senza client o rete esterna |
| `./tools/test-sol.ps1 -Case Access` | Verifica firma del client, modalità ChatGPT, modello, livello e quota. Contatta il servizio senza chiedere una generazione |
| `./tools/test-sol.ps1 -Case Vision` | Due chiamate con due campioni a ordine invertito. Usa quota del piano |
| `./tools/test-sol.ps1 -Case Reference` | Due chiamate con lo stesso testo e un riferimento specchiato. Controlla se cambia la posizione del titolo. Usa quota del piano |
| `./tools/test-sol.ps1 -Case Studio` | Fino a cinque chiamate sul caso sintetico. Usa quota del piano e conserva lo studio nel percorso stampato dal comando |
| `./tools/test-sol.ps1 -Case Build` | Fino a sette chiamate, due proposte, tre viste aggiuntive per la prima, scelta simulata e sviluppo di un solo HTML. Usa quota del piano. Richiede anche Chromium e il worker browser preparati come sopra |
| `./tools/test-sol.ps1 -Case Develop` | Riproduce cinque immagini salvate dal programma in Build e controlla le impronte. Una sola chiamata al piano per lo sviluppo, con scelta simulata. Stessi requisiti del browser |
| `./tools/test-sol.ps1 -Case Verify` | Riapre in un progetto nuovo i dati sintetici di Build e l’HTML integrale di Develop. Ricompone le viste, controlla le impronte e prova il percorso a sei larghezze. Richiede il browser. Funziona senza client e senza chiamate a modelli |
| `./tools/test-sol.ps1 -Case Review` | Ripete Verify e chiede una critica al modello su due immagini a 390 × 844. Solo in presenza di una diagnosi chiede una revisione ed esegue nuovamente il percorso. Fino a due chiamate al piano |

Per le prove con il client occorre il Codex ufficiale per Windows già connesso a ChatGPT. L'accesso resta nel client. Il motore richiede una quota inclusa disponibile e assenza di crediti aggiuntivi, senza passaggio alle API né ad altri modelli. Una configurazione sconosciuta blocca la prova. I conteggi restituiti dopo il turno non garantiscono un limite anticipato in token o valuta. Le [istruzioni del protocollo](https://learn.chatgpt.com/docs/app-server) descrivono i comandi usati. L'opzione Cargo `--offline` riguarda le dipendenze di compilazione.

Per rivedere la prova assegna alla variabile di processo `DESIGN_HARNESS_HOME` il percorso del profilo sintetico stampato ed esegui il comando desktop sopra. In **Dettagli** controlla l'origine della vista. Una ricevuta è associata alla tavola, allo schermo e all'impronta dei pixel. Se manca la corrispondenza, il programma non attribuisce la composizione al modello. I PNG verificati sono anche nella cartella `frames` del profilo.

Il coordinatore riceve `develop` solo dopo `choose` e la registrazione di un piano verificabile. Il modello riceve le quattro viste della scelta, il percorso, il brief e i dati d'uso dei file consentiti. La risposta può contenere solo il documento HTML. Lo studio collega la ricevuta al contenuto effettivo e avvia i controlli sulla copia privata. Nella scheda **Versioni**, scegli una cattura iniziale delle stesse dimensioni di una tavola e premi **Confronta con la tavola**. L'accostamento è disponibile anche dopo una verifica tecnica negativa. Il controllo sulle versioni precedenti rimane distinto.

Il critico riceve la tavola e la schermata iniziale della versione attiva nelle stesse dimensioni, con il brief e le intenzioni della direzione. Non ha accesso al codice, ai risultati tecnici o ai giudizi personali. La diagnosi è legata all'impronta della schermata. Chi corregge riceve anche la diagnosi, il percorso e l'HTML verificato del genitore. La storia rimane disponibile in **Versioni**. Seleziona l'originale per leggere la diagnosi e la nuova versione per usare **Confronta con la precedente**. L'eventuale ripristino cambia la versione attiva conservando entrambe.

Per una sola critica il campo `develop` accetta `{"inspect":"ID_VERSIONE","viewport":"390x844"}` e il limite è una chiamata. Per affidare al coordinatore anche l'eventuale correzione, aggiungi `"revise_on_diagnosis":true` allo stesso oggetto e assegna `max_calls` pari a 2. Il coordinatore riserva il budget prima di partire. Se il critico suggerisce di conservare la versione, non richiede il codice. Dopo una critica separata, `{"revise":"ID_VERSIONE"}` richiede una sola chiamata e una diagnosi dell'agente sulla versione attiva. Le altre condizioni per gli incarichi di sviluppo restano in vigore.

### Autorizzazione di un materiale web per un incarico

Alla conferma di un materiale, la casella per l’analisi visiva con Codex è inizialmente vuota. Se la licenza e i permessi lo consentono, selezionarla registra `material.codex_vision`. Il programma conserva l’originale in locale e ricodifica in PNG la copia di lavoro, anche quando il file ricevuto è un PNG. La dichiarazione lascia `permissions.external` disattivato e da sola non invia nulla.

Nel percorso di prova, ogni comando `studio.explore` con `engine` impostato a `codex_sol` deve autorizzare separatamente i materiali web che intende usare. Il campo facoltativo `codex_materials` contiene al massimo quattro coppie come `[{"id":"logo","sha256":"<impronta della copia di lavoro a 64 cifre esadecimali>"}]`. L’incarico può includere la descrizione, i pixel e le viste che li incorporano. URL di provenienza, note private di licenza e file originali restano nel progetto. Anche una nuova vista di una tavola già composta richiede un nuovo consenso per i materiali presenti. La finestra ordinaria non abilita gli incarichi Sol.

Per ripetere il controllo con dati e risposte simulati, dopo la preparazione descritta sopra, esegui `cargo test --locked --offline --lib -p design-harness-runtime studio::sol::website_consent -- --ignored --nocapture`. Il test non contatta il client né un sito.

## Prova locale facoltativa su CPU

In **Ricerca visiva** scegli **Prova regia locale**. Indica il motore predisposto, il numero massimo di proposte, i secondi e i token di uscita per chiamata. [Preparazione e limiti del motore](../workers/local/README.md). L'applicazione prenota le risorse prima di chiamare il modello. La regia riceve l'indice, ogni autore riceve soltanto il proprio incarico con i riferimenti ammessi. La regia può proporre meno studi del massimo. Una risposta respinta lascia aperto il lavoro. Per riprendere uno studio senza tavola usa **Componi questo studio**. **Ferma prova** annulla l'esecuzione corrente. Un testo, un preferito o la generazione della tavola non avviano l'implementazione.

Nell'operazione `studio` è disponibile lo stesso comando, ad esempio dopo aver aperto una nuova sessione ed eseguito la funzione PowerShell descritta sopra.

```powershell
$result = Invoke-DesignStudio @{action='explore'; revision=$start.revision;
  engine='qwen3_vl'; max_studies=1; max_calls=2; max_seconds=900; max_new_tokens=1536}
$result.explorations[-1]
```

Il limite di chiamate è il massimo di studi più una regia. Con `study_id` il limite di studi e quello di chiamate valgono entrambi uno. Usa `stop_exploration` con l'identificativo della prova corrente per interromperla da un secondo processo. Una prova incompleta o interrotta non diventa una nuova chiamata al riavvio.

Su una coppia in **Confronta**, **Chiedi un parere locale** invia al processo locale il brief e le due aperture, senza i preferiti, le note o gli altri studi. Il verdetto dell'agente è distinto dal tuo e non può sostituirlo. Se manca una vista, usa **Componi** sulla relativa scheda. Il modello lavora sulla tavola desktop conservata e sulle sole risorse autorizzate dello stesso studio.

In entrambi i casi usa `explore` con il motore `qwen3_vl`, `max_studies=0`, `max_calls=1` e la revisione corrente. Aggiungi un solo incarico fra `review=@($idA,$idB)` e `extend=@{id=$idA; frame='mobile'}`. Le altre viste sono `interior` e `interaction`. La finestra propone rispettivamente 512 token e 360 secondi per il confronto, 1536 token e 600 secondi per la vista. Una vista già presente rimane intatta.

## Passaggio assistito a un autore

Solo per un incarico con brief, annotazioni e allegati già autorizzati per il client scelto. Esamina prima il contenuto di `$task`. Il comando seguente scrive in locale sotto il profilo indicato, senza collegarsi a un servizio. L'opzione `external` applica anche i vincoli sui materiali. Non verifica la fatturazione, il consenso relativo ai testi liberi o i diritti dichiarati dall'operatore.

```powershell
$ids = @($start.project_id, $start.session_id, $study)
$pack = '{"external":true}' | node tools/study.mjs prepare @ids | ConvertFrom-Json
$pack.folder
```

Fai consultare all'autore soltanto `study.json` e gli allegati della cartella assegnata. Controlla se sa localizzare un dettaglio assente dalle annotazioni. L'autore restituisce `answer.json` nel formato indicato in `study.json`. La risposta è un insieme di dati. Non eseguire codice ricevuto. La cartella è una copia locale sotto il controllo dell'utente, non un ambiente isolato per eseguire software altrui.

```powershell
$answer = Get-Content -LiteralPath (Join-Path $pack.folder 'answer.json') -Raw -Encoding utf8
$proof = $answer | node tools/study.mjs proof @ids | ConvertFrom-Json
$proof.file
```

Ispeziona l'immagine a risoluzione piena. Ripeti la prova dopo le correzioni. Per conservare la tavola in galleria invia la risposta verificata con `$answer | node tools/study.mjs submit @ids`. Aggiorna la finestra. La registrazione non sceglie una direzione. I file preparati per l'autore restano sul disco. Un blocco successivo dei permessi non può revocare le copie già fornite.

## Dalla galleria alla revisione

La [suite multiprocesso](../tests/studio.mjs) contiene le richieste complete. Le mutazioni richiedono la revisione corrente. In caso di `STALE_STUDIO` rileggi lo stato e verifica la modifica concorrente.

| Passaggio | Operazioni del motore |
|---|---|
| Confronto | `picture`, `favorite`, `note`, `reject_all`. Il rifiuto archivia le proposte e riapre la ricerca con la motivazione. Il piano di verifica non si trasferisce alla nuova serie: prima di svilupparla registra un nuovo piano. Le prove e i piani già associati alle vecchie versioni restano nello storico. |
| Finalista | `extend` aggiunge le viste `mobile`, `interior` e `interaction` alla vista `desktop`. `choose` richiede una finalista completa e almeno due direzioni, salvo mockup approvato. |
| Sviluppo | `handoff` prepara solo la scelta attiva. `plan` registra le azioni e le aspettative. `implement` accetta HTML e, facoltativamente, un foglio di stile separato (`styles`), con risorse locali autorizzate e avvia la verifica su una copia privata. |
| Correzione | `capture` recupera i pixel. `diagnose` lega problema, effetto e relazione da preservare all'impronta di una cattura. La nuova implementazione indica il genitore. `compare` affianca lo stesso stato e formato. |
| Recupero | `restore` riattiva una copia privata. `recheck` ripete una verifica incompleta sulla stessa versione conservando gli identificativi precedenti. |

Un controllo tecnico superato riguarda il percorso provato. Qualità professionale e preferenza dell'utente restano da accertare. La CLI automatica dei fornitori su Windows resta disattivata. L’export CLI Linux consegna solo i file statici ammessi dal contratto della copia autonoma. Non è un’esportazione generica di qualunque progetto e non installa skill né pubblica il sito.

## Fascicolo locale di continuità

Dopo la scelta e **prima** di implementare, il comando RPC `studio` accetta `continuity_plan` con `revision`, `frame` (`interior` o `interaction`), `interaction_step` e `return_step`. I due indici, da uno, appartengono al test plan: il primo termina con l’asserzione esatta sul contenuto dopo il gesto; il secondo torna al controllo già messo a fuoco prima dell’apertura. Una nuova versione del piano prima dell’implementazione richiede di registrare di nuovo il collegamento. Il piano scelto resta nello snapshot dell’implementazione.

A verifica conclusa, usa `observe` a `1440x900` al primo e al secondo indice, poi ripeti il secondo con `reduced_motion: true`. Ogni acquisizione conserva formato, impronta, prefisso di azioni verificato e modalità effettiva del browser; non misura il movimento del sito e non equivale a test su un dispositivo. Il comando `continuity_evidence` con `run_id` restituisce le impronte delle coppie apertura e dopo azione e l’esito separato del ritorno. Non invia un fascicolo a provider, non contiene DOM, trace o immagini: le viste normali restano consultabili con `picture` e `capture`. Il ritorno non usa la tavola di apertura come se fossero lo stesso stato. Con una versione figlia si può usare `compare` sullo stesso passo normale.


Per isolare il passo già raggiunto di una versione attiva, nello stesso comando locale si può specificare `after_action: {viewport, step, snapshot_sha256, plan_sha256, binding_sha256}`: dal rapporto precedente usare le due impronte del run e `pairs[].receipt.binding_sha256` della coppia `after_action` relativa a quel passo. L’unico formato supportato è `1440x900`. La rilettura verifica fonte, permessi locali e corrispondenza col piano. Restituisce solo le impronte della coppia richiesta; `selected` non è un voto né un’autorizzazione a inviare immagini. Coppia o contesto non verificabili danno `insufficient`, senza ripiego sull’apertura; specifica malformata rifiutata. Omettendo il campo si ottiene il rapporto abituale. Il selettore non attiva alcun modello, non richiede screenshot, non avvia diagnosi o riparazioni.

`ready_for_review` indica prove disponibili per una diagnosi umana: non equivale a `PASS` o a una preferenza. Una diagnosi puntuale si fonda su una coppia; una compositiva richiede entrambe, un ritorno verificato e due stati con pixel distinti sia nelle tavole sia nelle catture. Pixel identici danno prove visive insufficienti anche quando il percorso funziona. Pixel diversi non provano qualità o animazione; non ignorare il compito o l’accessibilità. I piani precedenti, le corrispondenze mancanti o un ritorno non verificato restano `insufficient`. Nessuna revisione parte automaticamente.

## Delega locale per un confronto tecnico

Le modalità di scelta sono due. **Manuale** è quella predefinita: l'utente conferma la direzione da sviluppare. Il parere locale si chiede esplicitamente; non è una modalità a parte e non sceglie né avvia lo sviluppo. Un preferito, un giudizio di differenza, il silenzio e il parere del modello non sono autorizzazioni.

**Delega** richiede una conferma per il singolo incarico, legata alla revisione e alla serie correnti e a due bozze statiche locali già disponibili. Solo prove tecniche sufficienti e una scelta univoca permettono di selezionare la direzione e avviare il lavoro sulla sua copia privata isolata. La procedura avvia la verifica di quella bozza esistente, non una generazione. In caso di parità, dubbio o prove insufficienti, non sceglie e rimanda alla decisione dell'utente. Oggi Delega si avvia solo dalla CLI `studio`, non dalla finestra, dal bridge o da un provider. La finestra può rileggere l'esito e offrire il parere su richiesta, ma non avvia questo percorso. La procedura non qualifica l'uso in finestra. Non cambia le impostazioni del progetto e non autorizza invii, costi, modifiche al progetto originale, applicazione o pubblicazione.

1. Conserva due tavole della serie con tutte le quattro viste, aperture realmente diverse ma alle stesse dimensioni, differenza annotata dall'operatore in `contrast`, e un piano `plan` concordato. Prepara due bozze statiche locali con `index.html` ed eventualmente `styles.css`, senza script attivi; questo percorso non cerca file fuori ambito e non avvia agenti. Contratti di scope/tempo personalizzati, confronti professionali richiesti e continuità non gestita qui chiedono ritorno alla scelta manuale: il controllo non deve ignorare quei requisiti. Con `--no-network` la Delega non si arma: l’isolamento di rete a livello di sistema non è attestato dalla sola anteprima locale.
2. Invia `arm_delegation` con la revisione Studio, `confirm:true` e `drafts`, due oggetti `{board_id,html_sha256,styles_sha256}` (`styles_sha256` omissibile se non c'è CSS). Il consenso è per la revisione/serie e queste precise bozze; una modifica al piano, un rifiuto, `revoke_delegation` con la revisione corrente o una scelta manuale lo inficiano. Non crea un run né sceglie una finalista.
3. Passa a `develop_delegated` la revisione appena ottenuta e gli stessi due `drafts` come `{board_id,html,styles}`. Il motore riserva una sola prova locale per serie (120 s per il preflight, almeno 120 s riservati alla verifica finale, un'unica scadenza complessiva). Non rinnova la riserva dopo esiti incerti o interruzioni; la conteggia anche ripartendo con una nuova serie. Verifica gli stessi percorsi a 390×844 e 1440×900, in copie temporanee indipendenti. Solo una bozza tecnicamente idonea e l'altra con una violazione obbligatoria di accessibilità, realmente osservata e classificata grave/critica, possono sbloccare la copia privata della vincitrice. Entrambi i flussi devono riuscire e terminare con una verifica osservabile nel DOM (visibilità, testo esatto o focus). La sola URL non prova lo stato raggiunto. L’audit controlla sia l’apertura sia la stessa pagina dopo l’ultimo passo verificato, senza ripartire dall’apertura. Un timeout, un selettore mancante, un audit non legato allo stato, un risultato incompleto o due risultati equivalenti non scelgono. È una decisione sulla prova tecnica preparatoria, non una preferenza estetica o certificazione.
4. Alla scelta automatica `selected_by:system`, una sola scrittura atomica registra la direzione e l'esatta copia isolata da verificare. La verifica effettiva non ottiene una nuova quota. Una scelta ordinaria porta `selected_by:user`; i vecchi documenti senza attore restano senza attestazione. Non ci sono invii, costi, modifiche del sito originale, applicazioni o pubblicazioni implicite. Durante la verifica preparatoria si controlla la revoca prima di ciascuna prova; un controllo già autorizzato può terminare, ma non c'è promozione se la revoca è stata registrata; dopo il commit valgono i normali controlli del run. Con `decision_required`, scegli manualmente o apri una nuova serie esplicita; non si ripete di nascosto. Il fatto che la copia sia stata verificata non autorizza `apply` o `export`.

Dopo la riapertura, `get` distingue `delegation_attempted` da `delegation_armed`: un tentativo consumato non è un’operazione sicuramente attiva. `delegation_reason` riporta soltanto il motivo registrato (parità, prova incompleta, revoca o altra condizione); se assente, l’esito non è attestato. La promozione ricontrolla la riserva residua sulla scadenza effettiva nella stessa transazione che sceglie la copia privata. Un `recheck` non estende la scadenza.
