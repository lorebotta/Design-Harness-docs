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

## Confronto con un prodotto reale

- Dopo la selezione alla cieca, affiancare al finalista e poi alla schermata implementata una cattura autorizzata di un prodotto professionale della stessa categoria, quando disponibile. Confrontare compito, stato e viewport equivalenti. Tenere separati il confronto fra concept e la fedeltà al progetto scelto.
- Registrare gli ID delle due prove, l’ID della fonte e il suo ruolo. Esaminare composizione, tipografia, spaziatura, gerarchia, densità, identità, qualità degli asset e interazioni. Lasciare ignoti i segnali assenti. Per le interazioni serve una traccia.
- Distinguere le differenze intenzionali dai difetti. Per uno schema generico indicare cosa toglie al prodotto e provare una modifica strutturale. Ad esempio, portare l’appuntamento sopra le statistiche e controllare che i due omonimi restino distinguibili.
- Segnare nel report `professional`, `fixture_only` o `unavailable`. Un URL da solo non dimostra un confronto visivo. Se manca una prova richiesta dal brief, quel controllo resta OPEN secondo 20. Altrimenti dichiarare il limite e proseguire offline con la critica indipendente.
