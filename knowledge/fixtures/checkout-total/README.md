# Checkout: total before proceeding

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

complete-checkout
## Critica
- Osservazione: Il riepilogo completo compare dopo un blocco di spazio che segue il pulsante.
- Impatto ipotizzato: Il costo potrebbe non essere visibile al momento della decisione.
- Correzione: Collocare il riepilogo accanto ai campi su desktop e prima della CTA nel flusso mobile.
- Nuova prova: Misurare la posizione del totale rispetto alla CTA su mobile; nessun pagamento reale.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

| Viewport px | Metrica | Prima | Dopo | Esito |
|---:|---|---:|---:|---|
| 1440 | y | 703.72 | 187.72 | improved |
| 390 | y | 664.03 | 435.03 | improved |
| 320 | y | 664.03 | 435.03 | improved |
| 768 | y | 678.7 | 162.7 | improved |

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [Baymard — cart and checkout](https://baymard.com/research/checkout-usability)
- [GOV.UK — check answers](https://design-system.service.gov.uk/patterns/check-answers/)
