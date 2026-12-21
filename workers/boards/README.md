# Compositore locale di tavole

Trasforma una descrizione grafica in un PNG trasparente alla risoluzione indicata, prima della scelta di una direzione. Non crea pagine, applicazioni o anteprime interattive. Il JSON non può caricare HTML, SVG, URL, moduli o script.

## Avvio

Da `workers/boards`, usare Node 26 e un disco locale che supporti i collegamenti fisici, per esempio NTFS. Preparare una volta le dipendenze con `npm ci --ignore-scripts --no-audit --no-fund`. Con una cache npm completa si può aggiungere `--offline`. Conservare il pacchetto nativo della piattaforma fra le dipendenze opzionali. Non serve compilare TypeScript.

```sh
node src/render.ts <cartella-ingresso> <output.png>
```

Il chiamante crea una cartella privata, stabile per tutta l'esecuzione, contenente **solo** `board.json` in UTF-8 e copie dei materiali autorizzati per questa tavola. La cartella costituisce l'elenco dei file ammessi. Tenere separati archivio, originali, licenze e confronti riservati. Il PNG eredita le restrizioni delle risorse. Il chiamante verifica i diritti anche per i ritagli.

La cartella di destinazione deve già esistere. Il compositore scrive prima il PNG completo in una cartella temporanea sullo stesso volume e lo pubblica soltanto se il nome è libero. Su errore termina con codice diverso da zero e una diagnostica su stderr. Su successo restituisce su stdout una riga JSON come `{"width":390,"height":240,"layers":4,"files":["titolo.ttf","prova.png"]}`.

## Contratto di board.json

Esempio con due file locali. Rimuovendo gli ultimi due livelli si può eseguire senza risorse.

```json
{
  "width": 390, "height": 240,
  "layers": [
    {"type":"rect","x":0,"y":0,"width":390,"height":240,"fill":"#fcfbf7"},
    {"type":"path","d":"M20 20 L120 20 Q120 120 20 120 Z","fill":"#005450"},
    {"type":"text","x":20,"y":145,"width":350,"height":65,"font":"titolo.ttf","size":36,"text":"Caffè e tè","fill":"#112233"},
    {"type":"image","x":160,"y":20,"width":210,"height":100,"file":"prova.png","focusX":0.8,"focusY":0.5}
  ]
}
```

Le coordinate partono dall'angolo superiore sinistro. I livelli sono sovrapposti nell'ordine scritto. Larghezza e altezza sono interi in pixel. `x` e `y` ammettono decimali. I colori sono `#RRGGBB` o `#RRGGBBAA`. I campi sconosciuti sono errori.

| Tipo | Campi e comportamento |
| --- | --- |
| `rect` | `x y width height fill`. Rettangolo pieno. |
| `path` | `d fill`. Tracciato pieno con comandi assoluti espliciti `M x y`, `L x y`, `Q cx cy x y`, `C cx1 cy1 cx2 cy2 x y`, `Z`. Iniziare con M e separare i numeri con spazi. Massimo 256 comandi e 8192 caratteri per tracciato. |
| `text` | `x y width height fill font size text`. Usare un file per ogni variante tipografica e `\n` per ogni interruzione. Nessun a capo automatico o ridimensionamento. Il blocco deve rientrare nella tavola e contenere righe e glifi. `size` da 1 a 512 px. `lineHeight` facoltativa, altrimenti 1,2 volte la dimensione arrotondata per eccesso. `align` facoltativo, `left` di base, anche `center` o `right`. Se il brief o il materiale autorizzato identifica la lingua del passaggio, il campo facoltativo `lang` la passa al motore di composizione (es. `bg`, `sr-Latn`, `zh-Hant-HK`). Accetta soltanto un codice di lingua di 2–3 lettere, più eventuali scrittura di 4 lettere e regione di 2 lettere o 3 cifre, separati da trattini. Senza campo si conserva la composizione italiana delle tavole precedenti. Mai dedurre la lingua dalle lettere o dalla macchina. Non sostituisce un font con glifi mancanti né imposta automaticamente la lingua o la direzione del sito. Il testo viene normalizzato in NFC e controllato per carattere nel font. Un font o glifo mancante blocca la tavola. Nel PNG il testo è rasterizzato. |
| `image` | `x y width height file`. Ritaglio a copertura senza deformazione. `focusX` e `focusY` facoltativi da 0 a 1, entrambi 0,5 di base. Il ritaglio centra il punto focale finché lo consentono i bordi. Per conservare ogni pixel usare le dimensioni originali. |

- File regolari senza collegamenti, nomi fino a 128 caratteri con lettere ASCII, cifre, trattino o underscore e una sola estensione. Esclusi nomi riservati Windows. PNG o JPEG (`.png`, `.jpg`, `.jpeg`) fino a 16 MiB ciascuno, font locali `.ttf` o `.otf` fino a 8 MiB ciascuno.
- Massimo 64 immagini, 16 font e 64 MiB di risorse. Fino a 8192 px per lato e 16 milioni di pixel per tavola o singola immagine. Massimo 32 milioni di pixel sorgente complessivi, 128 milioni sommando le aree dei livelli. Coordinate comprese tra −8192 e 8192.
- JSON fino a 512 KiB, da 1 a 512 livelli. Testo fino a 4096 unità UTF-16 per livello e 32768 complessive.

## Diagnostica della prova

Il primo livello ha indice 1. In caso di errore il runtime può restituire i seguenti codici. Le misure in pixel sono dimensioni totali arrotondate per eccesso.

| Esempio | Come correggere la tavola |
| --- | --- |
| `BOARD_TEXT_WIDTH_LAYER_12_NEEDS_306` | La riga più larga del livello 12 richiede almeno 306 px. Allargare il blocco se c'è spazio oppure rivedere il testo e le interruzioni. Con `minSize` facoltativo e `size` interi, il compositore cerca un corpo che rientri nel riquadro fra il minimo e il massimo specificati. Senza minimo il corpo rimane fisso. |
| `BOARD_TEXT_HEIGHT_LAYER_2_NEEDS_78` | Portare `height` ad almeno 78 px a parità di interlinea. |
| `BOARD_TEXT_LINE_HEIGHT_LAYER_2_NEEDS_38` | Aumentare `lineHeight` ad almeno 38 px per contenere la parte superiore dei glifi e ricontrollare l'altezza del blocco. |
| `BOARD_TEXT_BOUNDS_LAYER_5` | Il blocco esce dalla tavola. Correggere posizione o dimensioni. |
| `BOARD_GLYPH_LAYER_4` | Scegliere un font autorizzato che copra tutti i caratteri del livello. |
| `BOARD_PATH_LAYER_7` | Controllare i comandi e le coordinate del tracciato. |
| `BOARD_STRUCTURE_LAYER_3` o `BOARD_STRUCTURE` | Controllare i campi del livello o la struttura generale del JSON. |

Il runtime accetta una sola riga di diagnostica riconosciuta e verifica la coerenza con l'indice e il tipo del livello. Per un motivo sconosciuto restituisce `BOARD_RENDER_REJECTED`. Non inoltra testo della tavola, percorsi o messaggi liberi del processo.

## Integrazione e verifica

[Il runtime Rust](../../crates/runtime/src/board_render.rs) avvia direttamente Node con una cartella temporanea privata, senza shell e con ambiente svuotato salvo `SystemRoot` su Windows. Limita la lettura al worker e ai temporanei, la scrittura ai temporanei, il tempo a 20 secondi e il PNG acquisito a 64 MiB. Il chiamante convalida i byte prima dell'archiviazione. La CLI diretta presuppone che chi la invoca controlli percorsi e ambiente.

Tutti i materiali sono passati al motore come byte locali. I [permessi di Node](https://nodejs.org/api/permissions.html) in uso nel runtime lasciano disabilitati processi figli e rete su Node 26. [La restrizione sulla rete](https://nodejs.org/api/cli.html#--allow-net) è disponibile da Node 25. Il modulo nativo richiede `--allow-addons` e può agire fuori dal modello di permessi. Usare un'installazione di fiducia e materiali verificati. L'isolamento a livello di sistema operativo resta separato.

- `npm run check` verifica i tipi. `npm test` prova la CLI con grafica sintetica e un font locale letto solo per le prove. Il test usa Arial su Windows o DejaVu Sans su Linux. Per indicare un altro font con gli accenti italiani impostare `BOARD_TEST_FONT`.
- Dalla radice del repository eseguire `cargo test -p design-harness-runtime --locked board_render:: -- --include-ignored` per includere la prova Rust con il worker installato.

### Fonti

[Node e TypeScript](https://nodejs.org/api/typescript.html) consentono l'esecuzione diretta. [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) usa Skia e [distribuisce binari Windows x64 e ARM64](https://github.com/Brooooooklyn/canvas/blob/main/package.json). [HarfBuzzJS](https://github.com/harfbuzz/harfbuzzjs) verifica i glifi prima del disegno. [Zod](https://github.com/colinhacks/zod) valida la struttura dei dati. I tre pacchetti di esecuzione dichiarano licenza MIT. Le versioni e le impronte delle dipendenze sono fissate in [package-lock.json](package-lock.json).
