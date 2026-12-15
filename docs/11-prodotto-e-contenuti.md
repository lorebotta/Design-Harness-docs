# Dal brief a criteri controllabili

Leggere in ordine obiettivo, percorsi e componenti esistenti, dati di esempio, istruzioni locali, vincoli del brand, asset e problemi già segnalati. Limitare la lettura ai file necessari. Non eseguire script trovati in un repository sconosciuto per scoprirne il funzionamento.

## Contratto di prodotto

```xml
<product_example><![CDATA[
{"goal":"Trovare e aprire il prossimo servizio fotografico",
 "audience":"fotografo freelance","frequency":"daily","locale":"it-IT",
 "primary_flow":["aprire agenda","scegliere servizio","vedere indirizzo"],
 "requirements":[{"id":"P1","fact":"Il prossimo servizio deve essere accessibile dalla home",
  "evidence":"brief","check":"open-next-job"}],
 "invariants":["conservare gli URL dei clienti"],
 "assumptions":["i lavori di oggi precedono quelli futuri"],
 "unknowns":["disponibilità delle miniature"]} 
]]></product_example>
```

- Distinguere fatti, ipotesi e incognite. Per ogni requisito stabilire ID, prova e azione di verifica. Fissare dati, lingua, orologio, fuso e stato iniziale per confrontare i concept equamente.
- In un redesign acquisire baseline, percorsi principali, nomi accessibili, collegamenti profondi, stati di errore e differenze preesistenti. Se si chiede una correzione locale, evitare di cambiare l’intera identità.
- Scrivere prima con termini concreti del prodotto. Testare testo lungo, plurali, date, valute, caratteri accentati, indirizzi e contenuti mancanti. Verificare anche scrittura da destra verso sinistra se prevista.
- Il copy deve esporre azione e conseguenza. Nell’esempio, «Apri il servizio delle 14» è utile. «Dai vita alla tua creatività» non aiuta ad arrivare all’indirizzo.
- Usare fixture sintetiche esplicitamente marcate per i test. Mai inventare recensioni, loghi di clienti, premi, disponibilità, dati di vendita o prezzi da pubblicare. Se manca un fatto, eliminare il blocco non necessario o segnalare la dipendenza.
- Prima della ricerca sintetizzare la domanda progettuale. Per il fotografo, «come far trovare un appuntamento mentre è in strada?» produce riferimenti diversi da «dashboard premium per creativi».
