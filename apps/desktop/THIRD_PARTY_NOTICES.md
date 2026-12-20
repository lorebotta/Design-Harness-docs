# Third-party notices

The guarded browser clipboard write in `public/clipboard.js` adapts [DeepSeek Harness's clipboard helper](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-primitives/src/client/clipboard.ts), original blob `c0cf711c2c3aa3084d5363ffebffab32bc7dc4a6`. The desktop keeps the explicit success/failure outcome; it does not attempt another mechanism after denial. No DeepSeek model, account, network or server is involved.

MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Il renderer HTML usa [parse5 8.0.0](https://github.com/inikulin/parse5) (MIT) e la sua dipendenza [entities 6.0.1](https://github.com/fb55/entities) (BSD-2-Clause). Il pacchetto incorpora i rispettivi file LICENSE originali; integrità e versioni sono bloccate in `package-lock.json`.

## Local interface typefaces

Unmodified **IBM Plex Sans Regular and Bold** (copyright IBM Corp.; reserved font name Plex) and **Lora Regular** (copyright The Lora Project Authors; reserved font name Lora) are redistributed under the SIL Open Font License 1.1. Complete upstream notices and the licenses are included beside their binaries at `public/fonts/IBM-Plex-OFL.txt` and `public/fonts/Lora-OFL.txt`. They are served only from the desktop bridge. No external font service is contacted. These licenses cover the fonts, not the application or its generated documents.

The embedded IBM Plex font copyright is retained unchanged, as is the accompanying upstream OFL text. The application’s own licensing status is recorded separately in `LICENSE-CODE` at the repository root.
