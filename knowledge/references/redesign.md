# Redesign, accessibilità e stati

[English](../SOURCES.en.md)

Schede esterne: analisi originale di descrizioni/documentazione consultate, non catture live. La pertinenza va verificata per il brief.

## PATH

[Instrument](https://www.instrument.com/work/path/) · `ext-path` · case_study

- Compito: `find-resources-by-need`; tag: health, nonprofit, content, architecture, accessibility, low-end.

- Evidenza: Il team descrive riorganizzazione per problemi sanitari, soluzioni e regioni, con attenzione a dispositivi economici.

- Trasferire: Riorganizzare l'accesso secondo le esigenze, preservando contenuti e condizioni di accesso.

- Evitare: Non trattare i KPI dichiarati o l'accessibilità descritta come certificazione indipendente.

- Verificare: Provare compiti con rete lenta, ricerca e percorsi per argomento; preservare URL utili.

## Deadstock Coffee

[Instrument](https://www.instrument.com/work/deadstock-coffee) · `ext-deadstock` · case_study

- Compito: `refresh-brand-preserving-community`; tag: coffee, culture, ecommerce, brand, redesign.

- Evidenza: Il caso descrive uno sprint con sistema di identità, materiali, fotografia e un'esperienza e-commerce, partendo dalla comunità esistente.

- Trasferire: Prima del restyling identificare ciò che rende riconoscibile il prodotto e conservarlo.

- Evitare: Non importare estetica streetwear senza pertinenza né attribuire causalità ai risultati di periodo.

- Verificare: Confrontare vecchio e nuovo per riconoscibilità, contenuti, acquisto e informazioni pratiche.

## Shutterfly

[Instrument](https://www.instrument.com/work/shutterfly) · `ext-shutterfly` · case_study

- Compito: `redesign-brand-portfolio`; tag: photo, consumer, ecommerce, identity, brand, system.

- Evidenza: Il caso descrive rinnovamento coordinato di più brand senza perdere ciò che già funzionava.

- Trasferire: Separare identità condivisa, differenze di prodotto e invarianti funzionali.

- Evitare: Non fare una sostituzione cromatica generalizzata senza analizzare i percorsi esistenti.

- Verificare: Conservare azioni e dati; confrontare due superfici di brand correlate ma distinguibili.

## Sonos

[Instrument](https://www.instrument.com/work/sonos-brand-refresh) · `ext-sonos` · case_study

- Compito: `align-brand-and-digital`; tag: hardware, audio, identity, messaging, redesign.

- Evidenza: Il caso racconta sviluppo coordinato di identità, messaggi e sito per distinguere il prodotto audio.

- Trasferire: Validare un sistema visivo sulla superficie più complessa prima di estenderlo agli altri canali.

- Evitare: Non assumere che semplificazione significhi rimuovere informazioni tecniche o funzioni.

- Verificare: Controllare consistenza fra dettaglio, supporto e pagina prodotto.

## WCAG 2.2 — Reflow

[W3C WAI](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) · `ext-mobile-reflow` · standard

- Compito: `read-at-narrow-width`; tag: responsive, accessibility, zoom, 320, tables.

- Evidenza: La guida spiega il reflow a 320 CSS px per contenuti a scorrimento verticale ed eccezioni per parti realmente bidimensionali.

- Trasferire: Far adattare contenuto e azioni, confinando lo scroll bidimensionale alle regioni necessarie.

- Evitare: Non vietare in assoluto lo scroll delle tabelle o mappe.

- Verificare: Verificare 320 CSS px e zoom, nessuna perdita di informazione o funzione fuori dalle eccezioni.

## WAI-ARIA APG — modal dialog

[W3C WAI](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) · `ext-w3c-dialog` · standard

- Compito: `manage-modal-focus`; tag: accessibility, dialog, keyboard, focus, modal.

- Evidenza: Il pattern descrive contenuto sottostante inerte, focus contenuto nella finestra modale e comportamento da tastiera.

- Trasferire: Usare una modale soltanto quando il compito lo richiede e preservare focus all'apertura e chiusura.

- Evitare: Non considerare overlay visivo una modale accessibile.

- Verificare: Aprire, percorrere Tab e Shift+Tab, chiudere con Escape quando previsto e controllare il focus.

## Apple HIG — Layout

[Apple](https://developer.apple.com/design/human-interface-guidelines/layout) · `ext-apple-layout` · pattern

- Compito: `adapt-interface-to-context`; tag: native, mobile, responsive, text, resize, rtl.

- Evidenza: La guida tratta adattamento a dimensioni, orientamento, font e localizzazione mantenendo la funzionalità.

- Trasferire: Testare contenuti lunghi, aumento testo e direzione di lettura; trasferire il principio non le misure native.

- Evitare: Non applicare indiscriminatamente safe area o misure Apple al web.

- Verificare: Provare 320/390 px e locale lungo o RTL mantenendo le stesse azioni.

## Apple HIG — Motion

[Apple](https://developer.apple.com/design/human-interface-guidelines/motion?changes=l_9_3) · `ext-apple-motion` · pattern

- Compito: `communicate-state-change`; tag: motion, interaction, feedback, reduced.

- Evidenza: La guida distingue movimento intenzionale, feedback e alternative quando l'utente non può o non vuole il movimento.

- Trasferire: Associare l'animazione a una causa e garantire un risultato comprensibile senza di essa.

- Evitare: Non aggiungere motion come indice di qualità o riprodurre animazioni native senza contesto.

- Verificare: Provare interruzione, azione ripetuta e preferenza movimento ridotto.

## Coppie offline

- [Responsive: long labels without clipping](../fixtures/mobile-reflow/README.md)

- [Empty state: recover a filtered list](../fixtures/empty-recovery/README.md)

- [Dialog: retain focus and explicit actions](../fixtures/dialog-focus/README.md)
