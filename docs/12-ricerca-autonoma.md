# Cercare esempi senza chiedere una moodboard

La beta deve funzionare anche con un solo agente e senza servizi esterni aggiuntivi. Fornire un catalogo iniziale utilizzabile. Un elenco di URL senza analisi non soddisfa il requisito.

## Acquisizione

1. Usare il seed già fornito in `knowledge/` (54 schede esterne, 18 coppie originali per sei famiglie, 36 varianti). Vedi [37](37-biblioteca-visiva.md) e [38](38-ingestione-e-provenienza.md). Le schede esterne non hanno screenshot incorporati. Ampliare dinamicamente per compito e diritti, non scambiare fixture per lavori professionali.
2. Tradurre il compito in query specifiche, anche in inglese. Cercare concorrenti reali, soluzioni a un compito analogo in altri settori e casi che mostrano un errore. Esempio, agenda fotografica, tabellone partenze e calendario dove il prossimo evento si perde.
3. Per la ricerca online usare gli strumenti disponibili o indici pubblici autorizzati. Tra i punti di partenza, [Siteinspire](https://www.siteinspire.com/), [Land-book](https://land-book.com/), [Godly](https://godly.website/), [Mobbin](https://mobbin.com/), [Fonts In Use](https://fontsinuse.com/) e i siti dei prodotti. Non dipendere da account per la ricerca di base. Non aggirare blocchi e non redistribuire collezioni.
4. Verificare fonte primaria, disponibilità, ruolo del riferimento e contesto. Un premio o un voto non dimostrano usabilità. Se il browser non può aprire una pagina, non attribuirle un layout immaginato. Usare catalogo e riferimenti locali, dichiarando la copertura ridotta.

Esempio di risultato sintetico derivato dal catalogo. Il formato completo di importazione è in 38.

```xml
<reference_example><![CDATA[
{"id":"local-photo-agenda-good","origin":"fixture:photo-agenda/good","captured":"2026-12-16",
 "role":"direct","rights":"owned","task":"find-next",
 "scope":"list","use":"ora e luogo nello stesso gruppo",
 "avoid":"statistiche prima del prossimo servizio","measurement":"dom_and_screenshot","quality":"authored_fixture_not_human_rated"}
]]></reference_example>
```

- Dare ruoli separati a griglia, gerarchia, densità, tipografia, fotografia e movimento. Ricavare una regola trasferibile per fonte e una ragione per escluderne il resto.
- Un riferimento utente vincolante precede il catalogo. Non fare una media di cinque stili. Se la fonte manca di diritti di riuso, tenere solo permalinks e analisi propria lecita. Mai etichettare le fixture come lavori professionali esterni.
