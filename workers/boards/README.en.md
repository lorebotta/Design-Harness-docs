# Preparing the photos

[Italiano](README.md)

`node src/render.ts` reads a JSON request from a private folder and writes a new PNG. Two operations:

- `normalize` re-encodes a PNG, JPEG or WebP received from the web into a clean working copy;
- `derive` creates an authorised variant: size, focal point, brightness. The logo is never modified.

The engine starts it with Node 26 without network, without child processes and with reading and writing limited to the folder. `src/render.ts` validates every field and refuses linked files, excessive sizes and formats other than the declared ones.

```sh
npm ci --ignore-scripts
npm run check && npm test
```

It uses [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) and [Zod](https://github.com/colinhacks/zod), both MIT. [What is left to verify before distributing the native module](../../packaging/BOARD-RUNTIME-NOTICE.md).
