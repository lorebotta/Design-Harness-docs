# Form: recover from validation error

Esempio didattico originale, non un lavoro professionale esterno.

## Compito

recover-form-errors
## Critica
- Osservazione: L’errore è isolato in un messaggio generico e non identifica il campo.
- Impatto ipotizzato: L’utente deve indovinare cosa correggere.
- Correzione: Collegare riepilogo e messaggio locale al campo e preservare il nome inserito.
- Nuova prova: Verificare link al campo, aria-describedby e presenza del valore già valido.
## Evidenze
| Viewport | Prima | Dopo |
|---|---|---|
| 1440 | [PNG](bad-1440.png) | [PNG](good-1440.png) |
| 390 | [PNG](bad-390.png) | [PNG](good-390.png) |
[Sorgente prima](bad.html) · [Sorgente dopo](good.html) · [Misure e contratti](case.json).

Nessuna metrica comparativa singola predefinita: analisi qualitativa e/o controlli di interazione.

I risultati riguardano il difetto isolato, non la bellezza complessiva. Nessun giudizio professionale indipendente.
## Riferimenti correlati
- [GOV.UK — error summary](https://design-system.service.gov.uk/components/error-summary/)
- [GOV.UK — structuring forms](https://www.gov.uk/service-manual/design/form-structure)
