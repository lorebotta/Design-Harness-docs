# Developer tool: product proof

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

explain-saas-product
## Critica
- Osservazione: Il pannello di prova viene frammentato in box generici e relegato sotto la CTA.
- Impatto ipotizzato: Il visitatore deve ricostruire il vantaggio dal testo; il prodotto sembra un kit astratto.
- Correzione: Affiancare il caso d’uso concreto alla promessa, evitando contenitori non informativi.
- Nuova prova: Individuare il frammento di diff e l’azione nella prima vista; verificare ordine mobile.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

| Viewport px | Metrica | Prima | Dopo | Esito |
|---:|---|---:|---:|---|
| 1440 | y | 681.44 | 223.5 | improved |
| 390 | y | 960.06 | 372.27 | improved |
| 320 | y | 984.06 | 378.27 | improved |
| 768 | y | 796.91 | 372.27 | improved |

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [Greenhouse](https://www.instrument.com/work/greenhouse)
- [TwelveLabs](https://www.pentagram.com/work/twelvelabs)
- [GitHub — pull request review](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request)
