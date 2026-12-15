# Regole di integrazione tra i moduli

Ogni fase ha un contratto specifico. Un’invocazione non deve mai ricevere in blocco l’intero stato del progetto. Ogni ingresso ha un limite di dimensione e un riferimento alla versione.

```xml
<phase_contracts><![CDATA[
fase        input minimo                        uscita verificabile
brief       brief e file pertinenti             requisiti con ID, fatti, ipotesi e prove
research    compito, diritti e vincoli          origini, ruoli e usi motivati
concepts    requisiti e schede                  tesi, differenze, costi e rischi
prototypes  idea, contenuto e fixture           snapshot, grafo e screenshot
arena       coppia anonima e obiettivo          verdetto comparativo e riferimenti
implement   direzione scelta e invarianti       diff isolato e manifest degli asset
capture     snapshot, route, stato e viewport   immagini, DOM, accessibilità e trace
critique    prove e rubrica                     difetti localizzati e test di conferma
decide      controlli e confronto col migliore  decisione deterministica e motivo
finalize    snapshot, copertura e diritti       verdetto, report, patch e diagnostica
]]></phase_contracts>
```

## Identità, versioni e conflitti

- Ogni evidenza deve risolvere una catena `run → candidate → snapshot → route/stato → viewport → artefatto`. Una decisione può citare più candidati, ma ogni singola prova appartiene a un solo snapshot. Rifiutare prove scambiate.
- Una variazione di codice crea un ID figlio, non sovrascrive il padre. Una cattura ha un suo identificativo. Nessuna promozione da un render appartenente a un altro ID.
- `completed` significa che la richiesta è terminata, anche con OPEN. `resume` di un esito OPEN crea una nuova esecuzione collegata alla precedente con impronte e quota residua riconciliate. `resume` di `paused` riprende la stessa esecuzione. Mai azzerare limiti senza consenso.
- `verify` è di sola lettura rispetto al progetto e produce un nuovo report. `apply` controlla esplicitamente PASS, ambito autorizzato, snapshot, origine della patch e conflitti.
- I confronti estetici restano separati dai controlli tecnici. Se il giudice dichiara «azione raggiungibile» ma il test fallisce, conservare il contrasto tra prove e applicare FAIL.
- Se un errore rende impossibile il controllo dopo una generazione valida, la verifica mancante dà OPEN. Un protocollo corrotto o un archivio non leggibile dà ERROR. L’assenza di prove non dà PASS.
