# Developer workflow: contextual comments

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

review-changes
## Critica
- Osservazione: Il commento vive in un riquadro separato dalla modifica con molto spazio intermedio.
- Impatto ipotizzato: Aumenta il costo di associare feedback e riga del codice.
- Correzione: Raggruppare il commento sotto il blocco interessato, conservando il riferimento testuale alla riga.
- Nuova prova: Misurare distanza fra blocco e nota; verificare associazione e ordine di lettura.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

| Viewport px | Metrica | Prima | Dopo | Esito |
|---:|---|---:|---:|---|
| 1440 | y | 518.72 | 319.72 | improved |
| 390 | y | 479.03 | 280.03 | improved |
| 320 | y | 479.03 | 280.03 | improved |
| 768 | y | 493.7 | 294.7 | improved |

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [GitHub — pull request review](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request)
- [Linear — redesign UI (parte II)](https://linear.app/now/how-we-redesigned-the-linear-ui)
