# Fixture e calibrazione locale

Le 18 coppie coprono sei famiglie. Ognuna isola un difetto; un risultato locale migliore in una dimensione non rende l'intero design professionale. Usare [galleria](../knowledge/index.html) e `case.json` per ripetere una prova. Le fixture sono HTML autosufficiente, con SVG originali, testo e dati fittizi, senza richieste a servizi esterni.

## Evidenze raccolte

- Browser Chromium 144.0.7559.96; DPR 1, lingua en-US, UTC, reduced motion; misure DOM in CSS px, immagini full-page. Catture salvate a 1440×900 e 390×844; controlli anche a 320×720 e 768×1024.
- 72 screenshot e 72 grafi, 144 osservazioni complessive. Tutte le 72 osservazioni corrette non presentano overflow globale orizzontale. Zero errori JS di pagina registrati durante la cattura. Non sono stati verificati tutti gli elementi, tutti gli stati o la compatibilità cross-browser.
- 10/10 asserzioni mirate: selezione radio, recupero da stato vuoto, campo errato e valore conservato, focus e dialog. I pulsanti non coperti possono essere puramente illustrativi. Non scambiare le fixture con applicazioni complete.
- Su 48 confronti geometrici, 44 migliorano e 4 restano invariati. In due casi la colonna editoriale è già limitata dallo schermo mobile. Negli altri due, a 768 e 1440 px, entrambe le versioni hanno già zero overflow. Alcune coppie non hanno una metrica scalare, quindi richiedono revisione qualitativa. Nessuna preferenza umana misurata.

## Critica con prove

```xml
<critique_contract><![CDATA[
observation: cosa appare e dove
impact: conseguenza ipotizzata sul compito
correction: intervento concreto
retest: come verificare
proof: screenshot, bbox e/o misura; null quando assente
confidence: separare evidenza misurata e giudizio qualitativo
]]></critique_contract>
```

I grafi locali registrano gerarchia DOM, allineamenti, coordinate, stile computato, ordine DOM. Non sono alberi di accessibilità completi né grafi di lettura: non inventare semantica. Gli ID non stabili valgono per la singola cattura. Le feature 4×4 di luminanza e bordi sono proxy economici per retrieval, non una misura del gusto.

## Impiego nel runtime

- Recuperare esempi per compito e tipo di difetto; mostrare prima e dopo alla critica come dimostrazione di linguaggio, non come risposta da copiare. Non usare fixture positive come prova di qualità professionale. Usare screenshot dei riferimenti reali solo se acquisiti in modo autorizzato.
- In test automatici: verificare schema, hash, coppie, lettura offline, import idempotente, query e assenza di scoring inventato. Per la verifica del futuro frontend usare 18–20 e 25; non confondere queste prove di contenuto con il collaudo del runtime.
- Nel tempo integrare critiche umane volontarie con licenza, provenienza e separazione tra sviluppo e valutazione. Rimandare benchmark comparativi, addestramento e calibrazione statistica al post-beta.
