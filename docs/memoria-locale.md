# Memoria esplicita per cliente · A08, prima parte

Lo stesso progetto può contenere più profili, ciascuno identificato da un ID opaco assegnato dal programma. Il profilo appartiene solo al vault locale del progetto. Non identifica automaticamente una persona o una sessione: l'operatore sceglie quale ID gestire. Il programma non crea profili a partire da chat, nomi, riferimenti, siti, note o versioni passate.

Puoi gestire le preferenze dichiarate dalla finestra di Studio o dal terminale. Non collega la memoria alle proposte o ad agenti, provider, anteprime, export, FTS o telemetria. Non è una separazione multi-tenant di tutto il progetto. Serve l'accesso locale al profilo dell'app e a un progetto già registrato; chi può usarne il medesimo profilo OS e vault può accedervi. Non inserire password, segreti o dati di clienti reali nella verifica.

## Nella finestra di Studio

Apri un progetto e seleziona **Memoria del cliente** nella navigazione. Qui puoi creare un profilo, riaprire un profilo per leggerne le preferenze, correggerlo o cancellarlo. L’elenco mostra solo ID e conteggio; non legge automaticamente i testi. Non devi aprire una sessione per usare questa funzione.

Quando un altro processo ha già salvato una modifica, il dialogo conserva la bozza ma non scrive sulla revisione cambiata. **Scarta bozza e rileggi** carica la versione attuale; puoi poi decidere cosa riportarvi. **Annulla eliminazione** non modifica il profilo. La cancellazione usa una conferma separata e riguarda il solo progetto indicato. Cambiare progetto chiude la finestra; una risposta arrivata in ritardo non popola il nuovo progetto. Se una scrittura era già stata avviata, chiudere il dialogo non la annulla.

Non inserire nomi, segreti o dati sensibili. Non ci sono profili “correnti” ereditati dalla chat, raccolta automatica o trasferimenti. Questo comando è una funzione gestionale locale, non un permesso per un agente di leggere il vault.

## Dal terminale, su un progetto sintetico già registrato

Passare al comando `design-harness memory --project-id ID_PROGETTO` un solo oggetto JSON sullo standard input. Non mettere le preferenze negli argomenti del comando. Per un dato sensibile, evitare cronologia, log e terminali condivisi; questa funzione non è un deposito di credenziali.

| Azione | Richiesta sintetica |
|---|---|
| Elencare | `{"action":"list"}` restituisce `{"profiles":[]}` se vuoto. Se occupato mostra solo ID, revisione e numero di preferenze, non i valori. |
| Creare | `{"action":"create","preferences":["Usare carta naturale negli esempi"]}` restituisce l'ID e la revisione 1. Anche un elenco vuoto è valido: il profilo esiste senza suggerimenti. |
| Leggere un profilo | `{"action":"get","id":"ID_PROFILO"}` è l'unica operazione che restituisce esplicitamente le preferenze sul terminale locale. |
| Correggere | `{"action":"replace","id":"ID_PROFILO","expected_revision":1,"preferences":["Distinguere carta e metallo"]}` sostituisce tutta la lista. |
| Cancellare | `{"action":"delete","id":"ID_PROFILO","expected_revision":2,"confirm":true}` rimuove i valori e conserva soltanto ID e revisione, per impedire che una richiesta tardiva lo riattivi. |

Usare al massimo 12 voci non duplicate, non vuote, senza ritorni a capo o caratteri di controllo, da 512 byte al massimo ciascuna. Le ricevute non contengono i testi, ma solo ID, revisione, operazione e conteggio. Dopo `STALE_MEMORY_REVISION` rileggere il profilo prima di riprovare, senza sovrascrivere alla cieca. Un profilo cancellato o appartenente a un altro progetto non è disponibile. La tabella privata è aggiunta nella migrazione 8 senza importare contenuti dalle sessioni.

**Compatibilità del vault:** l'apertura con questa build aggiorna anche un vault precedente senza preferenze. La build precedente rifiuta il vault aggiornato con `NEWER_DATABASE`; non tentare il downgrade nello stesso profilo. La migrazione conserva il backup `pre-v7-*.sqlite` per il passaggio da v7. Per provare un ritorno alla build precedente lavorare su una copia isolata di quel backup e della configurazione del profilo, lasciando intatto il vault attivo. Il backup v7 non contiene eventuali lavori successivi alla migrazione.

Cancellazione locale logica, non forense: non riscrive chat, file, esportazioni, cronologie del terminale, eventuali backup o pagine residue del dispositivo. Nulla viene inviato fuori dal vault da questa funzione, oltre alla lettura esplicita nel terminale o nella finestra locale. Il comando non copia le preferenze in dossier di Studio o run.

## Stato

Restano aperti: associazione esplicita di sessione/incarico e uso locale per singolo incarico, politica di precedenza verificata rispetto a brief, decisioni e permessi, prova dall’app installata e dal sistema operativo nativo e verifica di assenza di riuso dopo correzione/revoca attraverso quel futuro percorso. Non c'è oggi apprendimento automatico e questa parte **non chiude A08**.

Controlli sintetici dedicati, senza provider:
`cargo test --locked --offline -p design-harness-store --lib client_memory` e
`cargo test --locked --offline -p design-harness-runtime --lib client_memory`.
