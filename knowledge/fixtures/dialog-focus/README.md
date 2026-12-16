# Dialog: retain focus and explicit actions

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

manage-modal-focus
## Critica
- Osservazione: Il riquadro simula una modale visiva ma lascia il focus e i controlli esterni attivi.
- Impatto ipotizzato: La persona che usa la tastiera può interagire con la pagina sottostante.
- Correzione: Usare dialog nativo con showModal, nome accessibile, chiusura e restituzione del focus.
- Nuova prova: Aprire con tastiera, verificare focus interno, Escape e ritorno al pulsante iniziale.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

Nessuna metrica comparativa singola predefinita: analisi qualitativa e/o controlli di interazione.

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [WAI-ARIA APG — modal dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
- [Apple HIG — Motion](https://developer.apple.com/design/human-interface-guidelines/motion?changes=l_9_3)
