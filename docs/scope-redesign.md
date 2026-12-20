# Redesign di un sottoprogetto statico locale

Indica esplicitamente la cartella madre e la sola sottocartella autorizzata:

```sh
design-harness redesign --project "/home/utente/Studio È" --scope /catalogo --brief modifica.md --review-only
design-harness report --project "/home/utente/Studio È" --scope /catalogo --run ID --redact
# Dopo aver verificato una proposta PASS, queste sono due operazioni distinte:
design-harness apply --project "/home/utente/Studio È" --scope /catalogo --run ID --candidate best
design-harness restore --project "/home/utente/Studio È" --scope /catalogo --run ID --journal JOURNAL
```

Serve un `catalogo/index.html` esistente. `--scope` identifica una cartella, non un file, un URL o una route virtuale di un framework. Passa sempre lo stesso `--project` e `--scope` quando consulti, riprendi, applichi o annulli quella run; passare direttamente la cartella figlia non sostituisce la coppia. La sottocartella ha un archivio separato e legato al percorso fisico. Il vault e le eventuali esportazioni devono stare fuori dalla cartella madre. La generazione richiede un provider configurato e autorizzato; un catalogo verificato con `verify` **non** è un redesign applicabile.

## Confine effettivo

- Si leggono solo i file supportati referenziati nello scope o dichiarati nel manifesto esplicito, non un albero generico del progetto. Si rifiutano traversal, alias simbolici e segreti o directory protette. Su Linux i file con più hard link sono esclusi.
- La copia privata è esposta a Chromium con il prefisso originale: `/catalogo/` e gli URL locali dentro `/catalogo/` mantengono il proprio significato. Un link a `/index.html`, a un fratello o a un host live non viene riscritto per sembrare interno. Le richieste fuori snapshot sono bloccate; se lette o osservate nell’esecuzione, l’esito rimane **OPEN**. Per la home usa lo slash finale: `/catalogo/`.
- Il JavaScript ammesso gira solo nel browser isolato sulla copia. Non si lanciano `npm run`, build, backend, SSR, plug-in o server del progetto. Store e writer applicano solamente il nuovo `catalogo/index.html`; CSS, script, altre pagine e progetti restano identici. Le dipendenze devono ancora corrispondere alla snapshot quando si applica; non si sovrascrivono cambiamenti esterni. L'anteprima HTML della shell è statica e può omettere i riferimenti assoluti; per il percorso collaudato usa la cattura del worker.
- `verify --flow` accetta un piano con route e attese URL ambientate nel prefisso originale, per esempio `"route": "/catalogo/"` e un passaggio `{"action":"expectURL","value":"/catalogo/dettaglio/"}`. Senza route esplicita, il worker inizia all’ingresso della sottocartella. Un piano esplicitamente per `/` resta OPEN, non viene adattato silenziosamente.
- Il percorso di chiusura del journal è stato verificato su Linux. Non è un attestato di supporto alla modifica nativa su altri sistemi, a scrittori ostili con accesso allo stesso account o a progetti già in uso su un server.

## Prove riproducibili, senza provider

```sh
cargo build --offline --locked -p design-harness-cli
export DESIGN_HARNESS_BIN="$PWD/target/debug/design-harness"
export DESIGN_HARNESS_CHROMIUM=/percorso/assoluto/al/Chromium-compatibile
node tests/acceptance/scoped-static.mjs
cargo test --locked --offline -p design-harness-runtime scope::tests::
```

Il test di accettazione usa il CLI, SQLite e Chromium reali. Con una cartella madre con spazi e Unicode, verifica il click JavaScript, l’apertura di `/catalogo/dettaglio/`, CSS locali, byte della fonte intatti e 0 chiamate provider. I controlli negativi coprono percorsi non autorizzati, symlink, hard link, route fuori scope e lookup senza lo stesso binding. Una seconda prova prepara una candidata deterministica con ricevute di test e fa davvero apply e undo sul filesystem Linux: cambiano e si ripristinano soltanto i byte dell’entry; padre, fratello e CSS restano invariati. Queste prove non equivalgono a un redesign generato da un modello live, né a un giudizio estetico.
