# Responsive: long labels without clipping

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

read-at-narrow-width
## Critica
- Osservazione: Una riga ha una larghezza minima fissa e spinge l’intera pagina oltre il viewport mobile.
- Impatto ipotizzato: Testo e azione richiedono scroll orizzontale non necessario.
- Correzione: Consentire wrapping e stacking, preservando contenuto e azione.
- Nuova prova: Verificare document.scrollWidth ≤ innerWidth a 320/390 px per la variante corretta.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

| Viewport px | Metrica | Prima | Dopo | Esito |
|---:|---|---:|---:|---|
| 1440 | overflow | 0 | 0 | equal |
| 390 | overflow | 326 | 0 | improved |
| 320 | overflow | 396 | 0 | improved |
| 768 | overflow | 0 | 0 | equal |

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [WCAG 2.2 — Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
- [Apple HIG — Layout](https://developer.apple.com/design/human-interface-guidelines/layout)
