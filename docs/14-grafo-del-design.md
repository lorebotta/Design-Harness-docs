# Grafo del design

Il grafo serve a riconoscere una composizione anche se cambiano colori e font, verificare gli allineamenti previsti e collegare ogni critica a un elemento osservato. Non richiede un database a grafo.

## Estrazione

- Per ogni route, stato e viewport partire da landmark, intestazioni, moduli, controlli, immagini, tabelle e gruppi. Comprimere wrapper puramente tecnici conservando i gruppi che introducono vincoli di layout. Distinguere elementi nascosti, sovrapposti, fuori schermo e realmente tagliati.
- ID logico stabile tra dimensioni tramite chiavi semantiche, nome accessibile anonimizzato e contesto. Se ambiguo, marcare l’abbinamento incerto. Non usare solo indice nella lista o classi generate.
- Misurare rettangoli in pixel CSS, scroll e area di riferimento. Normalizzare x e larghezza sulla larghezza del contenitore e y e altezza sulla sua altezza. Conservare bounding box originali per il ritaglio. Non confondere pixel immagine con CSS quando DPR cambia.
- Registrare famiglia effettivamente caricata se rilevabile, corpo, peso, interlinea, spaziatura, colori, contrasto disponibile, padding, ordine DOM, ordine percepito e priorità stimata. Un’inferenza visiva porta confidenza e fonte. Da un’immagine isolata non si ricavano ruoli ARIA o CSS esatti.

```xml
<graph_example><![CDATA[
{"route":"/jobs","state":"ready","viewport":[390,844],"dpr":1,
 "nodes":[{"id":"job","role":"article","box":[16,96,358,120],"source":"dom"},
          {"id":"open","role":"link","box":[32,145,176,44],"source":"dom"}],
 "edges":[{"from":"job","to":"open","type":"contains","confidence":1}],
 "focus":{"node":"open","source":"inferred","confidence":0.74}}
]]></graph_example>
```

- Relazioni, contenimento, prossimità tra vicini, asse condiviso, sequenza di lettura, dipendenza tra etichetta e campo, ripetizione e variazione responsive. Per allineamenti partire da 2 px CSS di tolleranza, parametrizzabili. Distinguere un’eccezione ottica da un errore.
- Limitare confronti ai fratelli e ai vicini spaziali, campionare righe ripetute salvandone il totale. Un grafo con archi pendenti o cicli di contenimento fallisce la validazione.
- Prova minima, lo stesso layout ricolorato mantiene struttura simile. La sostituzione di una griglia con agenda cronologica cambia la firma. Nessuna differenza solo cromatica passa per concept autonomo.
