# Esempio guidato per verificare l’intera pipeline

Caso inventato per testare le specifiche. Nessuna delle schermate o dei risultati qui descritti è stata generata.

[Esercizio visivo collegato](../knowledge/fixtures/photo-agenda/README.md) con orari diversi e collegamenti dimostrativi. Illustra la gerarchia. Per T2 servono ancora navigazione reale e verifica della destinazione.

## Brief minimo

«Sono un fotografo. Voglio vedere i prossimi servizi e aprire i dati del cliente anche dal telefono.»

- **Prodotto.** Identificare prossima sessione e luogo. Congelare fixture alle 10 del 15 dicembre, fuso Europe/Rome. Due servizi alle 14 e alle 17 hanno clienti omonimi. Il giorno successivo non ha attività. Indirizzi sintetici.
- **Ricerca.** Usare l’agenda per l’ordine, un tabellone partenze per riconoscere ora e luogo, un foglio di provini per il riconoscimento visivo. Controesempio, calendario mensile con l’azione nascosta. Conservare solo le relazioni pertinenti.
- **Alternative.** A presenta il prossimo lavoro a tutta larghezza con sequenza giornaliera. B usa agenda cronologica e dettaglio laterale. C ordina provini fotografici per cliente. Cambiare soltanto il carattere di B non produce D.
- **Selezione.** Provare i tre layout senza foto. Se C rende indistinguibili gli omonimi, scartarlo. Se B consente di trovare più rapidamente ora e indirizzo su entrambi i formati, preferirlo. Se l’ordine inverso cambia la decisione, usare le prove di accesso del documento 16. Nessun vincitore codificato in anticipo.
- **Implementazione.** Su desktop una lista con dettaglio persistente, su mobile dettaglio dedicato e ritorno alla stessa voce. URL stabile, nome accessibile comprensivo di data e ora. Non introdurre grafici sul fatturato.
- **Critica.** Una modifica mostra più immagini ma perde il focus al ritorno. Rifiutare la revisione, conservare la precedente, verificare la correzione isolata. Su pagina vuota mostrare la prima data utile.
- **Uscita.** Browser mancante dopo l’implementazione implica OPEN se resta una proposta verificabile in seguito. Indirizzo errato confermato implica FAIL. PASS richiede prove sull’esatto snapshot selezionato.

```xml
<report_example><![CDATA[
{"run":"r1","candidate":"b1","state":"completed","verdict":"OPEN",
 "applied":false,"known_cost":null,"blocking":[],
 "missing":["mobile-keyboard-retest"],"resume_from":"capture",
 "evidence":["shot-23","flow-7"],"selected_by":"system"}
]]></report_example>
```
