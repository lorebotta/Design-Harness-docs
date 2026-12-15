# Dalle alternative alla scelta autonoma

Produrre più alternative è utile solo se il sistema può scartarne alcune. Un utente inesperto deve poter ricevere una soluzione consigliata senza intervenire.

## Ricerca progressiva

1. Scrivere concept economici con idea, primo punto focale, ordine delle informazioni, compito primario, schema mobile, asset richiesti, rischio e motivi per escludere elementi.
2. Richiedere differenze su almeno due dimensioni tra gerarchia, navigazione, struttura spaziale, presentazione dei dati e modalità d’azione. Se il brief blocca il layout, differenziare solo gli aspetti liberi e registrare il vincolo.
3. Eliminare duplicati tramite grafo e controllo visivo. Scartare proposte incompatibili con i dati o incentrate su asset irrealizzabili. Realizzare i prototipi più promettenti con contenuto e livello di finitura confrontabili.
4. Renderizzare alla stessa scala e stato. Un arbitro senza storia del generatore vede compito, requisiti, immagini e percorsi dimostrabili. Oscurare nomi di provider, autore, punteggi precedenti e identificatori rivelatori. Conservare internamente la mappa dei nomi casuali.
5. Con tre prototipi confrontare le tre coppie. Con quattro, due semifinali e finale. Per ogni vittoria assegnare 1 punto e per ogni pareggio 0,5 a entrambi. Nel girone ordinare per totale. Nel tabellone applicare la regola di spareggio per passare il turno. Se entrambi risultano inadeguati, escluderli e ricalcolare la graduatoria sui candidati rimasti.
6. Ripetere il confronto decisivo invertendo la posizione, in sessione pulita. Se il giudizio cambia, spareggio sui requisiti primari verificati e poi sul numero di rischi concreti. Se restano equivalenti, preferire la soluzione più semplice, quindi ID stabile. Segnalare ambiguità, senza fingere consenso.
7. Se nessuno è idoneo, cambiare ipotesi e consumare una revisione, restando nei limiti complessivi di 05. Se i concept disponibili sono esauriti, fermarsi. A budget finito, OPEN o FAIL secondo 20. Mai promuovere automaticamente l’ultimo prodotto.

```xml
<pairwise_result><![CDATA[
{"pair":"p3","choice":"left","criterion":"accesso all'indirizzo",
 "proof":["shot-23","flow-7"],"risk":"il secondo appuntamento scende sotto la piega",
 "confidence":"medium","alternative":"right"}
]]></pairwise_result>
```

Valori di `choice` ammessi, `left, right, tie, neither`. Una decisione senza prova è invalida. Un’opinione del modello resta soggettiva anche quando è ripetibile.
