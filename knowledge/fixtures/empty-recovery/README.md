# Empty state: recover a filtered list

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

recover-empty-state
## Critica
- Osservazione: Il messaggio vuoto non distingue assenza di progetti da un filtro senza risultati.
- Impatto ipotizzato: L’utente può pensare che i dati siano persi.
- Correzione: Mostrare filtro attivo, causa e azione specifica per recuperare i dati.
- Nuova prova: Premere Clear filter nella fixture corretta e verificare che il record riappaia.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

Nessuna metrica comparativa singola predefinita: analisi qualitativa e/o controlli di interazione.

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [Carbon — empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/)
- [Baymard — ecommerce search](https://baymard.com/research/eCommerce-search)
