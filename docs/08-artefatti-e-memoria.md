# Artefatti, memoria e precedenze

## Due spazi separati

- Nel progetto target, sotto `design/` per impostazione iniziale, mantenere `PRODUCT.md`, `DESIGN.md`, `design.tokens.json`, `content.md` e `DECISIONS.md`. Se esistono equivalenti, aggiornare solo le parti autorizzate. Nessuna sovrascrittura indiscriminata di istruzioni, token o brand.
- Nello spazio privato del motore, `runs/<run_id>/` contiene esportazioni leggibili. Ogni blob è identificato da SHA-256 e dimensione. Scrivere file temporaneo, sincronizzare, rinominare nello stesso volume e solo dopo registrare la transazione. Il DB è autorevole per gli eventi, i blob per i contenuti. Rigenerare gli indici se divergono.

```xml
<manifest><![CDATA[
run.json              versione motore, provider, capacità, budget e stato
references.json       origini, diritti, pertinenza e uso selezionato
concepts.json         ipotesi e motivi di esclusione
decisions.jsonl       fatti, ipotesi, scelte accettate e rifiutate
design-graph.json     grafo per pagina, stato e viewport
assets.json           hash, licenza, taglio, crediti e alternative
approved-mockups/     bersaglio congelato, origine e tipo di approvazione
screenshots/          componenti, pagina, stati, eventuali tracce
evaluation.json       confronti, ordine, dissensi e prove
quality-report.json   esito, eccezioni, problemi e verifiche saltate
]]></manifest>
```

## Precedenza e invalidazione

- Vincoli di sicurezza e permessi effettivi, incarico corrente, decisioni dell’utente, contratti del progetto, assunzioni esplicite, riferimenti e infine suggerimenti estetici. Se due vincoli forti sono incompatibili, isolare il conflitto.
- `selected_by=system` equivale a selezione automatica e non va presentata come approvazione dell’utente. Conservare il motivo del rifiuto di un elemento per evitare che riappaia.
- Una variazione di brief invalida ricerca e discendenti. Un nuovo asset invalida i render interessati. Un aggiornamento della rubrica richiede nuovi giudizi, non necessariamente nuovi render.
- Chiave di cache composta da hash di input ordinati, prompt, modello, schema e versione dello strumento. Per un render includere font, dati, browser e viewport. Mai trasferire memoria o asset tra progetti senza consenso.
