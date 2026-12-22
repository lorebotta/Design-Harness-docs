# Design Harness per Windows

[English](README-WINDOWS.md)

Per **Windows 10 o 11 a 64 bit** (Intel o AMD). Provato su Windows 11. Non è un programma firmato né un'app dello Store: è una beta in una cartella, non installa niente e non chiede i permessi di amministratore. Il programma e Node sono già dentro.

## Prima volta

1. Tasto destro sullo ZIP → **Estrai tutto**, in una cartella tua (per esempio Documenti). Non avviare il programma da dentro lo ZIP.
2. Apri **Verifica - Check.cmd**: ti dice in parole semplici che cosa è pronto e che cosa manca.
3. Se manca il browser delle verifiche, apri **Browser di verifica - Checking browser.cmd**. Chiede conferma, poi lo scarica una volta sola nella tua cartella utente (circa 100 MB). Non tocca il tuo browser.
4. Serve una AI tua, già installata e con l'accesso fatto: **Codex**, **Claude Code** oppure **Ollama**. Design Harness usa quella: non chiede chiavi e non compra crediti.

Windows può mostrare un avviso perché il programma non è firmato. Prosegui solo se lo ZIP viene da chi ti aspetti e l'impronta coincide: `Get-FileHash -Algorithm SHA256 <file>`. Non disattivare le protezioni.

## Usarlo

- **Dalla finestra:** apri **Design Harness.exe**. Scrivi l'indirizzo del sito e che cosa vuoi. Serve Edge o Chrome. Se qualcosa non parte, **Avvia - Start.cmd** fa la stessa cosa mostrando i messaggi. La finestra segue la lingua di Windows; il pulsante in alto la cambia.
- **Dalla tua AI:** apri un terminale nella cartella dove lavori e collega la skill una volta. Sostituisci il percorso con quello della cartella estratta:

  ```powershell
  & "C:\percorso\DesignHarness\design-harness.cmd" init --agent both
  ```

  Poi chiedi a Codex o Claude Code: «Rifai il design del mio sito, www.esempio.it».

La guida completa è in `node_modules\@design-harness-local\win32-x64\resources\docs\using-beta.md`.

## Dove sono i tuoi dati

I progetti stanno in `%LOCALAPPDATA%\DesignHarness`, i siti finiti in `Design Harness` nella tua cartella utente. Restano sul computer. Alla tua AI vengono mandati solo la pagina pubblica che indichi e la richiesta, dopo il tuo consenso.

## Aggiornare o togliere

Chiudi la finestra. Estrai la nuova versione **in un'altra cartella**, non sopra la vecchia. Per togliere il programma cancella la cartella estratta: progetti, siti finiti e browser delle verifiche restano dove sono. Se hai collegato la skill, prima usa `design-harness.cmd uninstall --agent both` nella stessa cartella in cui l'avevi collegata.

## Limiti

- Non sono stati provati Windows su ARM, schermi con ingrandimento diverso dal 100% e lettori di schermo.
- Claude Code è collegato, ma il percorso completo è stato provato con richieste vere solo con Codex.
- `LICENZE` contiene i testi delle licenze; `SBOM.cdx.json` elenca tutto ciò che è incluso; `SHA256SUMS.txt` contiene le impronte dei file.
