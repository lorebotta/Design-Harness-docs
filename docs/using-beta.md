# Guida: dal tuo sito a un design nuovo

[English](en/using-beta.md)

Design Harness guarda il sito che hai, prepara tre proposte come pagine vere, te ne consiglia una e consegna il sito finito in una cartella. Usa l'AI che hai già. Non pubblica nulla e non tocca il sito originale.

## Prima di iniziare

- **Un'AI**, una a scelta. **Codex** con un piano ChatGPT, **Claude Code** con il tuo accesso, oppure **Ollama** con un modello locale che legge le immagini. L'accesso resta nel programma ufficiale: la finestra dice se sei collegato e, se serve, apre l'accesso con **Accedi**. L'harness non chiede password o chiavi.
- **Chrome o Edge** per aprire la finestra.
- `design-harness doctor` dice in parole semplici se manca qualcosa. `design-harness setup browser --download` scarica il browser delle verifiche, solo se lo chiedi.

## Lingua

Finestra, messaggi e documenti consegnati sono in italiano o in inglese. Il programma segue la lingua del computer; il pulsante in alto nella finestra la cambia e la scelta resta, anche per il terminale. `DESIGN_HARNESS_LANG=it` o `en` vale più di entrambi. I testi della pagina disegnata restano nella lingua del tuo sito.

## Dalla finestra

1. **Descrivi.** Scrivi l'indirizzo del sito e cosa vuoi. Per un sito che ancora non esiste basta la descrizione.
2. **Scegli modello e impegno.** L'elenco viene chiesto ogni volta al programma della tua AI e mostra tutti i livelli di ciascun modello. Se manca un modello appena uscito, premi **Aggiorna il programma** e poi **Ricontrolla**. Sopra «Alto» il lavoro può durare fino a quattro volte di più: i tempi e i consumi scritti qui sotto non valgono.
3. **Conferma.** L'app dice quale AI userà, cosa le invia e il numero massimo di richieste. Senza la tua conferma non parte niente.
4. **Guarda.** La galleria mostra il sito di oggi accanto alle proposte, su computer e telefono, con la proposta consigliata e il motivo.
5. **Scegli** una proposta, premi **Scegli tu per me**, oppure rifiutale tutte e scrivi perché. Il motivo guida la serie successiva.
6. **Prova** il sito finito nell'anteprima, chiedi una modifica a parole, poi **esporta**.

Puoi chiudere la finestra durante il lavoro e fermarlo quando vuoi. Le versioni precedenti restano e si possono ripristinare.

**Elimina** cancella per sempre dal computer il lavoro aperto, con proposte, foto, messaggi e gusti. Prima mostra di quale si tratta e chiede conferma. Le cartelle già esportate restano.

## Da Codex, Claude Code o terminale

`design-harness init --agent both` installa la guida per i due assistenti. Poi basta chiedere «rifammi il design del mio sito» e indicare l'indirizzo. Lo stesso percorso da terminale:

```sh
design-harness site --url https://esempio.it --text "Rifai il design del mio sito" --provider codex --confirm --json
design-harness site --work ID --choose best --confirm --json
design-harness site --work ID --text "Titolo più grande" --confirm --json
design-harness site --work ID --reject "Troppo freddo" --confirm --json
```

`--confirm` è il tuo consenso: il contenuto pubblico del sito viene inviato alla tua AI. `--model` e `--effort` scelgono modello e impegno, con i nomi usati dal programma della tua AI; i passi successivi li mantengono.

## Cosa ricevi

| File | Contenuto |
|---|---|
| `sito/` | Il sito pronto da caricare: pagina, foto, logo e caratteri con le loro licenze |
| `DESIGN.md` | L'idea, le decisioni e i motivi della scelta |
| `design.tokens.json` | Colori, caratteri e misure |
| `RAPPORTO.md` | Cosa è stato controllato, cosa non è passato e cosa resta da verificare |

Con il programma in inglese la cartella si chiama `site/` e il rapporto `REPORT.md`.

## Quanto consuma

Al massimo 8 richieste per le proposte, una in più se vuoi che scelga l'harness e 3 per costruire il sito. Nelle [tre prove con questo metodo](prova-qualita.md) un sito completo ha usato da 336.000 a 367.000 token, in 15-17 minuti. Una modifica richiesta dopo ne usa circa 35.000. L'app legge la quota del piano prima di partire e si ferma quando è finita. Non attiva crediti o pagamenti.

## Controlli e limiti

- La pagina viene aperta in un browser vero a sei larghezze, da 320 a 1920 pixel. Si controllano link, immagini, errori, testi tagliati, tastiera e accessibilità automatica.
- Un controllo superato dice che la pagina funziona. **Che sia bella lo decidi tu.**
- La beta consegna una pagina statica. Carrelli, aree riservate, moduli con invio e gestionali restano quelli del sito attuale: i link portano lì.
- Foto e testi vengono dal sito indicato. Usa solo siti e materiali di cui hai i diritti.
- Il sito nuovo arriva in una cartella separata. L'harness non scrive nei progetti esistenti.
- Il metodo è stato provato su siti italiani, con spiegazioni in italiano. Gli stessi passi funzionano in inglese, ma nessun sito vero è stato ancora finito così.

## Verificare un sito statico che hai già

```sh
design-harness verify --project cartella --flow percorso.json --json
design-harness status --run ID --json
design-harness report --run ID --redact --json
```

`percorso.json` elenca le azioni da provare. [Cinque esempi completi](acceptance-results.md). Gli esiti sono `PASS`, `FAIL` e `OPEN`: l'ultimo indica una prova che manca, non un'approvazione. Per una sola sottocartella vedi [come limitare la prova](scope-redesign.md).
