# Installazione semplice, aggiornabile e reversibile

Usare un pacchetto npm con launcher minimo che risolve il binario Rust e avvia il worker compilato solo quando serve. Nessun compilatore Rust per il normale utente beta. Non pubblicare un nome senza controllare disponibilità e ownership.

## Filiera

- Preparare pacchetto principale e pacchetti opzionali per piattaforma, vincolati alla stessa versione. Binari per Windows x64, Linux x64 glibc, macOS arm64 e x64, aggiungere altri target solo con prove native. Indicare il minimo OS testato. Se il gestore ha omesso le dipendenze opzionali, mostrare diagnosi e percorso alternativo tramite archivio verificato.
- Consegnare worker JS compilato da TypeScript, schema, skill e catalogo coerenti col binario. Bloccare versioni del browser con il pacchetto Playwright. Setup esplicito di Chromium nella cache utente. Niente download invisibili in postinstall o privilegi elevati automatici.
- `doctor` verifica piattaforma, Node LTS, binario, schema IPC, browser, FTS5, permessi, spazio e CLI degli agenti. Segnalare capacità ridotte e soluzione concreta. Per default nessuna chiamata a consumo.
- `init --agent codex|claude|both` installa la skill di progetto in `.agents/skills/design-harness/` o `.claude/skills/design-harness/`. Preferire copie gestite con checksum ove i link non siano affidabili. Conservare file utente e rendere init idempotente. Nessuna installazione globale implicita.
- `SKILL.md` con frontmatter name e description, descrizione dei ruoli, comando principale, condizioni di arresto e collegamenti. Caricare i dettagli solo quando servono. Bloccare reinvocazioni ricorsive tramite identificativo dell’esecuzione, limite di profondità e sessioni pulite.
- Aggiornamento solo esplicito. Confrontare checksum, salvare backup e applicare migrazioni prima di avviare. Disinstallazione selettiva dei soli file gestiti invariati. Lasciare intatti lavori dell’utente.
- CI con pacchetto locale realmente installato in cartella nuova, percorso con spazi e Unicode, browser mancante, avvio reale, interruzione e rimozione. Pubblicare solo target collaudati.

```xml
<installation_preview><![CDATA[
# Esempio futuro. I nomi tra parentesi sono segnaposto.
npx <pacchetto>@<versione> doctor
npx <pacchetto>@<versione> init --agent both
npx <pacchetto>@<versione> setup browser
]]></installation_preview>
```
