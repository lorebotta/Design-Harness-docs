# Ricerca ibrida e diversificazione

## Prima versione, senza GPU

- Filtrare diritti, tipo di superficie, compito, lingua e dati necessari. Restituire prima candidati pertinenti. Usare sinonimi locali IT/EN, mai un preset automatico per settore.
- Costruire quattro graduatorie. Testo con FTS5, compito con overlap degli insiemi azione/oggetto/frequenza, struttura con grafo, aspetto con una miniatura normalizzata in griglia 4×4, luminanza e distribuzione dei bordi. Queste caratteristiche economiche non misurano il gusto. Una fonte solo testuale non deve ottenere un punteggio visivo inventato.
- Per la struttura iniziale calcolare Jaccard pesato sui multinsiemi di relazioni tipizzate, incluse sequenze di ruoli e trasformazioni mobile. Se entrambi gli insiemi sono vuoti, il segnale non esiste. Vedi 14.
- Unire le classifiche con Reciprocal Rank Fusion. Valori iniziali, peso 2 per compito e struttura, 1 per testo e aspetto. Ranghi da 1. Escludere i canali assenti dall’intera query, segnare la copertura del singolo risultato. Per il primo brief senza immagine ricavare solo i vincoli funzionali e strutturali espliciti.
- Diversificare con Maximal Marginal Relevance. Normalizzare la rilevanza sul massimo positivo. Se il massimo è zero, restituire una lacuna e non dividere. Per candidati privi di canali comuni, deduplicare almeno per origine e hash.

```xml
<ranking><![CDATA[
R(d) = sum_channel (weight[channel] / (60 + rank[channel,d]))
missing rank = no term
relevance(d) = R(d) / max(R)
MMR(d) = 0.7 * relevance(d) - 0.3 * max_similarity(d, selected)
max_similarity(d, empty) = 0
]]></ranking>
```

- Fermarsi a 3–6 esempi utili, puntando a due diretti, uno trasversale e un controesempio marcato. Deduplicare ripubblicazioni, mantenere ordine stabile per ID. Se non c’è pertinenza sufficiente, esplicitare la lacuna.
- Esempio. A parità di rilevanza 0,9, due analoghi con somiglianza 0,95 e 0,35 ottengono 0,345 e 0,525. Il secondo aggiunge informazione.
- Estensione futura, embedding multimodali o UIClip con cache per versione del modello. Prima verificare se migliorano la selezione. Nessuna trasmissione di immagini private a nuovi provider implicita.

## Integrazione seed v1

Il seed di [37](37-biblioteca-visiva.md) contiene schede `external_not_captured`: non entrano nei ranghi visuali o strutturali senza acquisizione. I negativi sono recuperati per criticare, non come concept positivi.
