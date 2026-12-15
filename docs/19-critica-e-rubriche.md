# Critica indipendente e prove visive

Mostrare al valutatore il risultato prima del codice. Il primo passaggio descrive cosa si vede e quale azione sembra prioritaria. Solo dopo aprire grafo, requisiti e prove tecniche. Il confronto con un riferimento professionale riguarda il suo ruolo specifico.

## Rubrica iniziale

```xml
<rubric_weights><![CDATA[
dimensione                landing  app  commercio
pertinenza e UX              18     27     26
composizione                 24     17     18
identità                     20     10     12
tipografia                   13     12     10
asset e contenuti            13      8     19
coerenza                      7     16      8
interazioni                   5     10      7
]]></rubric_weights>
```

- Pesi euristici per ordinare problemi. Scegliere per superficie, non per intero sito. Per editoria o portfolio adattare dal profilo landing dichiarando il motivo. Una console operativa non deve essere penalizzata per la sobrietà.
- Scala 0–4. Zero impedisce l’obiettivo, 1 genera confusione, 2 è adeguato con attriti, 3 chiaro e coerente, 4 risolve particolarmente bene il compito con una prova concreta. Un elemento non osservabile ha valore nullo. Non confonderlo con una dimensione non applicabile.
- Se utile, mostrare `100 × somma(peso × voto) / (4 × somma(pesi valutati))` accanto alla copertura. Non confrontare totali con copertura diversa. Il punteggio non assegna PASS.
- Preparare piccoli esempi originali di critica, con rettangolo e conseguenza. Evitare di addestrare il giudice ad approvare a priori. Richiedere al massimo cinque problemi prioritari per round, senza inventarne per raggiungere la quota.

```xml
<finding><![CDATA[
{"id":"F4","severity":"major","requirement":"P1","proof":"shot-23",
 "node":"open","viewport":[390,844],"region":[32,145,176,44],
 "observation":"Tre link uguali non identificano il servizio",
 "impact":"Possibile apertura del cliente sbagliato",
 "change":"Associare nome e ora a ogni link",
 "retest":"Verificare nomi distinti con tastiera e accessibility tree"}
]]></finding>
```

- Un elemento ricorrente è un indizio, non un difetto automatico. Separare gusto, usabilità, fedeltà e originalità. Annotare disaccordi e casi in cui nessun intervento è giustificato.
