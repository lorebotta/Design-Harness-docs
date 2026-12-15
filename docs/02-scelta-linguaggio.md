# ADR 001 · Rust per il motore, TypeScript per il browser

Decisione del 15 dicembre 2026. La preferenza per Rust è compatibile con il progetto. La motivazione è avere un proprietario unico del processo locale, capace di governare esecuzioni interrotte, file e budget anche fuori dal repository web. Non attribuire a Rust un miglioramento estetico o un vantaggio di velocità sulle chiamate ai modelli.

```xml
<confronto><![CDATA[
Soluzione           Vantaggio                         Costo principale
Rust integrale      CLI e dati in un ecosistema       browser via CDP o binding esterno
TypeScript solo     una filiera, Playwright e SDK     Node anche per operazioni senza browser
Rust + TS           nucleo autonomo, Playwright ufficiale due build, IPC e pacchetti per piattaforma
Python              ricerca ML e Playwright ufficiale altro ambiente da mantenere per gli utenti web
Go                  binario e processi semplici       stesso problema dei binding browser di Rust
]]></confronto>
```

## Ragionamento

- [Playwright](https://playwright.dev/docs/languages) supporta ufficialmente JS/TS, Python, Java e .NET. [playwright-rs](https://docs.rs/playwright-rs/latest/playwright_rs/) offre binding di terze parti. [agent-browser](https://github.com/vercel-labs/agent-browser) dimostra che una CLI browser in Rust è praticabile. Per la V1 contano di più screenshot ripetibili, trace, asserzioni e più motori.
- Codex e Claude espongono CLI utilizzabili da Rust. L’integrazione via SDK TS è possibile, ma non necessaria. Le attese di browser e inferenza sono il probabile collo di bottiglia. Nessun confronto prestazionale è stato eseguito.
- Una singola applicazione TypeScript resta la scelta più economica se il team non può mantenere pacchetti nativi. Per questo progetto privilegiamo Rust e limitiamo TS a un solo processo con contratto versionato.
- Anche con Rust servono Node e i browser per la verifica completa. Il pacchetto di rilascio deve evitare che l’utente compili Rust. Non promettere un unico binario autosufficiente.

## Condizione per riaprire la decisione

Provare subito il percorso pacchetto locale, avvio worker, screenshot, annullamento e ripresa su Windows, macOS e Linux. Se la distribuzione nativa resta un ostacolo concreto, registrare i dati e proporre un nuovo ADR per TS integrale preservando i contratti. Evitare due orchestratori paralleli.
