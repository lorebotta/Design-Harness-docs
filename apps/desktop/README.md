# La finestra

[English](README.en.md)

Per usarla vedi la [guida](../../docs/using-beta.md). Qui c'è ciò che serve a chi la sviluppa.

`launcher.mjs` avvia un piccolo servizio su `127.0.0.1`, con porta casuale, e apre Chrome o Edge in modalità app con un profilo temporaneo. Il servizio inoltra le richieste al motore con `design-harness ui`, JSON su stdin e stdout. Il motore resta l'unico proprietario di progetti, limiti e permessi. Chiudere la finestra non ferma un lavoro avviato.

| File | Contenuto |
|---|---|
| `server.mjs` | Servizio locale, elenco chiuso delle operazioni, anteprima isolata |
| `research.mjs` | Lettura delle pagine pubbliche, con `robots.txt` e blocco degli indirizzi privati |
| `public/` | Interfaccia: `app.js`, `parts.js`, `style.css` |

- L'accesso usa un codice monouso e un cookie `HttpOnly` legato a questa finestra. Host e origine sono verificati a ogni richiesta.
- L'anteprima esegue gli script del sito in un'origine separata, senza rete e senza accesso all'app.
- Testi e titoli entrano nella pagina come testo, mai come HTML.
- Ogni frase è scritta nelle due lingue nello stesso punto: `t('Ferma','Stop')`. Una prova fallisce se ne manca metà. Il motore ricorda la scelta.
- `DESIGN_HARNESS_BROWSER` indica un Chrome o Edge diverso. Non è il browser delle verifiche. La sandbox resta attiva.

```sh
npm ci --ignore-scripts
npm test
```

Su Linux `node register-linux.mjs install "/percorso/design-harness"` aggiunge la voce di menu e `remove` la toglie. Licenze in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
