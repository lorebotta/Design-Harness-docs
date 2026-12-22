# Verificare una sola parte di un sito statico

[English](en/scope-redesign.md)

Indica la cartella madre e l'unica sottocartella da provare:

```sh
design-harness verify --project "/home/utente/Studio È" --scope /catalogo --flow percorso.json --json
design-harness report --project "/home/utente/Studio È" --scope /catalogo --run ID --redact
```

Serve un `catalogo/index.html`. `--scope` è una cartella, non un file, un indirizzo o una pagina virtuale di un framework. Usa sempre la stessa coppia `--project` e `--scope` per consultare quella prova.

- Si leggono solo i file della sottocartella richiamati dalla pagina o dichiarati con `--assets-manifest`. Collegamenti simbolici, percorsi che escono dalla cartella e file riservati sono rifiutati.
- La copia privata mantiene gli indirizzi originali: `/catalogo/` resta `/catalogo/`. Un link fuori dalla sottocartella è bloccato e lascia l'esito **OPEN**.
- Gli script della pagina girano solo nel browser isolato. Non si avviano build, server o comandi del progetto.
- `percorso.json` usa gli indirizzi originali, per esempio `"route": "/catalogo/"` e `{"action":"expectURL","value":"/catalogo/dettaglio/"}`.

Controllo ripetibile, senza AI: `node tests/acceptance/scoped-static.mjs`, con `DESIGN_HARNESS_BIN` e `DESIGN_HARNESS_CHROMIUM`.

## Scrivere nel progetto

La beta consegna il sito nuovo in una cartella separata e **non modifica i progetti esistenti**. `apply`, `restore` e `recover` restano per chiudere o annullare le modifiche preparate con le versioni precedenti, solo su Linux. Il coordinatore si ferma se un file è cambiato nel frattempo.
