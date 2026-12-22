# Preparazione delle foto

[English](README.en.md)

`node src/render.ts` legge una richiesta JSON da una cartella privata e scrive un PNG nuovo. Due operazioni:

- `normalize` ricodifica un PNG, JPEG o WebP ricevuto dal web in una copia di lavoro pulita;
- `derive` crea una variante autorizzata: dimensioni, punto focale, luminosità. Il logo non si modifica.

Il motore lo avvia con Node 26 senza rete, senza processi figli e con lettura e scrittura limitate alla cartella. `src/render.ts` valida ogni campo e rifiuta file collegati, dimensioni eccessive e formati diversi da quelli dichiarati.

```sh
npm ci --ignore-scripts
npm run check && npm test
```

Usa [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) e [Zod](https://github.com/colinhacks/zod), entrambi MIT. [Cosa resta da verificare prima di distribuire il modulo nativo](../../packaging/BOARD-RUNTIME-NOTICE.md).
