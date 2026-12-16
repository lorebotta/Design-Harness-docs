# Editorial: reading measure

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

read-distinct-stories
## Critica
- Osservazione: Il corpo del testo si estende per quasi tutta la larghezza disponibile.
- Impatto ipotizzato: Le righe lunghe rendono più difficile tornare all’inizio della successiva.
- Correzione: Limitare il testo a una misura di lettura, mantenendo visual e titolo con proporzioni distinte.
- Nuova prova: Confrontare la larghezza del blocco a 1440 px; controllare assenza di overflow a 390 px.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

| Viewport px | Metrica | Prima | Dopo | Esito |
|---:|---|---:|---:|---|
| 1440 | width | 1120 | 576 | improved |
| 390 | width | 358 | 358 | equal |
| 320 | width | 288 | 288 | equal |
| 768 | width | 720 | 576 | improved |

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [Netflix Queue](https://www.pentagram.com/work/netflix-queue)
- [Joshibi University of Art and Design](https://www.ndc.co.jp/en/projects/joshibi/)
- [Powerhouse Company](https://www.buildinamsterdam.com/case/powerhouse-company)
