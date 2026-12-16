# Catalog: controls before results

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

narrow-product-catalog
## Critica
- Osservazione: I filtri compaiono dopo la griglia dei risultati.
- Impatto ipotizzato: L’utente scorre l’inventario prima di poterlo restringere.
- Correzione: Collocare filtro e ordinamento prima dei risultati e rendere chiara la selezione.
- Nuova prova: Verificare posizione e accessibilità dei controlli; questi select sono dimostrativi, non connessi al catalogo.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

| Viewport px | Metrica | Prima | Dopo | Esito |
|---:|---|---:|---:|---|
| 1440 | y | 541.08 | 229.72 | improved |
| 390 | y | 589.03 | 190.03 | improved |
| 320 | y | 546.69 | 190.03 | improved |
| 768 | y | 435.44 | 204.7 | improved |

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [Baymard — product list and filtering](https://baymard.com/research/ecommerce-product-lists)
- [Print Club London](https://www.pentagram.com/work/print-club-london)
