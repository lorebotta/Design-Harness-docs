# Direzione visiva, tipografia e asset

Per ogni concept formulare una tesi verificabile in una frase. Per esempio, «Il fotografo deve leggere ora, luogo e prossima azione prima di tutti gli indicatori mensili». Da questa derivano composizione, contenuto, ritmo, tipografia, fotografia e interazione.

## Traduzione operativa

- Una landing può partire da un mockup, una campagna o un prototipo HTML visivo. Per e-commerce provare il vero rapporto d’aspetto dei prodotti. Per dashboard e app dense partire da una schermata interattiva con dati credibili. Per editoria iniziare da una pagina con un articolo vero. Nel redesign conservare la baseline.
- Scegliere font per leggibilità, copertura dei glifi, numeri tabulari dove utili, pesi disponibili e licenza. Testare fallback, ritorni a capo, zoom e lunghezza delle righe. Stabilire una griglia e una scala di spazi in relazione ai contenuti.
- Per ogni elemento vistoso chiedere cosa si perde togliendolo. Una card può delimitare un oggetto gestibile, un badge può indicare uno stato. Se un elemento ripete il titolo o interrompe la scansione senza motivo, eliminarlo.
- Segnali da indagare, gradienti gratuiti, sfere, icone decorative, hero indistinguibili, bento casuali, titoli con una sola parola in corsivo, soprattitoli numerati, finto dashboard, texture, animazioni continue. Nessun divieto universale su Inter, serif, simmetria o palette.
- Movimento per comunicare cambio di stato, provenienza e continuità. Verificare focus, interruzione, uso ripetuto e `prefers-reduced-motion`. Una transizione non deve ritardare un’azione quotidiana.

## Manifest asset

```xml
<asset_example><![CDATA[
{"id":"photo-03","origin":"fixture:owned-contact-sheet","rights":"owned",
 "purpose":"riconoscere il servizio","ratio":"3:2","focal":[0.42,0.3],
 "mobile":"crop","alt":"Ritratto sul pontile","fallback":"nome e data del servizio"}
]]></asset_example>
```

- In produzione aggiungere hash, credito richiesto, prova dei diritti, formati, dimensioni e varianti responsive. Per immagini decorative usare alternativa vuota. Nessun download o servizio a pagamento implicito.
- Figma, Stitch, strumenti di generazione immagini e modelli locali sono estensioni. Se assenti, HTML/CSS con asset leciti. Quando manca una foto fondamentale, ripensare la composizione o segnalare OPEN. Vietato sostituirla con una finta prova di prodotto.
