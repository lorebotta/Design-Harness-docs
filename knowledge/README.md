# Biblioteca visiva · seed v1

[Galleria su GitHub](GALLERY.md) · [English guide](README.en.md)

Dopo aver estratto l’intero repository, aprire [index.html](index.html) nel browser per esplorare le immagini locali. La biblioteca è già popolata; non rigenerare questi esempi durante l'installazione. Integrazione: [docs/37](../docs/37-biblioteca-visiva.md), [docs/38](../docs/38-ingestione-e-provenienza.md), [docs/39](../docs/39-ricerca-fonti-e-dataset.md) e [docs/40](../docs/40-fixture-e-calibrazione.md).

## Inventario

| Famiglia | Schede esterne | Varianti offline |
|---|---:|---:|
| [Landing, brand e prodotti](references/landing.md) | 11 | 6 |
| [App, dashboard e strumenti](references/operate.md) | 9 | 6 |
| [E-commerce](references/commerce.md) | 10 | 6 |
| [Servizi, booking e flussi](references/service.md) | 9 | 6 |
| [Portfolio, cultura ed editoria](references/editorial.md) | 7 | 6 |
| [Redesign, accessibilità e stati](references/redesign.md) | 8 | 6 |
| Totale | 54 | 36 |

- 90 record di riferimento JSONL, 18 critiche accoppiate, 72 PNG e 72 grafi DOM.
- 18 fonti di scoperta con stato e perimetro di accesso; non sono altrettanti lavori visivi.
- 144 osservazioni viewport, 72 della variante corretta, tutte senza overflow orizzontale globale; 10 asserzioni di interazione mirate superate. Le prove sono circoscritte; non equivalgono a conformità WCAG o usabilità completa.
- Le 54 schede esterne hanno solo metadati e analisi originali. Nessun asset dei siti esterni è incorporato. Non inventare grafi o embedding per questi record.
- Le 36 fixture sono originali, create per esporre un difetto e una correzione. Non sono esempi certificati di design eccellente, né screenshot dei siti a cui rimandano. Dati di business fittizi, azioni parzialmente simulate.

## Struttura

`references/*.jsonl` sono il catalogo importabile, `references/*.md` la vista umana. `critique-examples/*.jsonl` contiene osservazione, impatto, intervento e prove. `fixtures/<id>/` contiene HTML, PNG, grafo e case.json. `manifest.json` descrive il contenuto; `schemas/` definisce il contratto. Tutti i percorsi interni ai dati sono relativi alla radice del progetto. [Provenienza e diritti](PROVENIENZA.md).

## Controllo per chi modifica la biblioteca

Dalla radice di una copia fidata, eseguire `python3 tools/verify_seed.py` con Python 3.10+, jsonschema 4.18+ e SQLite 3.37+ con JSON e FTS5. È un controllo facoltativo per i manutentori. Legge file locali e ripete le query in memoria. Il motore previsto resta in Rust e TypeScript.

Il controllo confronta i dati salvati, senza aprire il browser. Su 48 misure geometriche, 44 migliorano e 4 rimangono invariate. Le [query di esempio](VALIDATION.json) separano le fonti dai controesempi. Vedi [limiti delle prove](../docs/40-fixture-e-calibrazione.md).
