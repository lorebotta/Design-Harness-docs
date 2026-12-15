# Congelare e implementare la direzione selezionata

Prima del codice definitivo fissare composizione, percorsi, griglia, struttura responsive, token, asset, copy, stati, compromessi e decisioni da non riaprire. Se l’utente ha approvato un mockup, misurare la fedeltà a quello. Se ha dato esempi di ispirazione, misurare la pertinenza al prodotto.

## Passaggio al frontend

- Derivare componenti e stati semantici, separando struttura, contenuti e stile. Conservare framework, router, dipendenze e sistema grafico esistenti. Non introdurre una migrazione di stack per ottenere un effetto estetico.
- In un progetto vuoto usare HTML semantico, CSS e JavaScript essenziale per un sito semplice. Per un’app con stato e dati strutturati scegliere uno stack mantenibile, motivare la scelta e riusare i componenti disponibili.
- Adottare [Design Tokens 2025.10](https://www.designtokens.org/tr/2025.10/format/) per la parte strutturata. La guida leggibile `DESIGN.md` usa un adattatore versionato verso il [formato Google](https://github.com/google-labs-code/design.md). Preservare eventuali campi locali sconosciuti.
- Validare alias, cicli e tipi. Una fonte per i valori, esportazioni derivate per CSS o tema. Annotare eccezioni locali per pagina o componente senza modificare tutti i token.

```xml
<design_tokens><![CDATA[
{"space":{"row":{"$type":"dimension","$value":{"value":12,"unit":"px"}}},
 "color":{"ink":{"$type":"color","$value":{"colorSpace":"srgb",
 "components":[0.09,0.12,0.16],"alpha":1}}}}
]]></design_tokens>
```

- Progettare stati vuoto, caricamento, errore, successo, disabilitato, focus, hover, tastiera e touch quando pertinenti. Usare dati realistici e una variante lunga. Ogni azione deve avere effetto osservabile o essere dichiarata fuori ambito.
- Evitare pagine costruite come un’unica immagine, testi rasterizzati, coordinate rigide per simulare il mockup, elementi nascosti solo per superare una cattura e pulsanti che non fanno nulla.
- Dopo il render confrontare ordine di lettura, ingombri, testo, tagli delle immagini e focus. Una variazione responsive giustificata può migliorare la fedeltà all’intento anche quando cambia la geometria.
