# Integrazione con gli agenti

## Contratto comune

Interfaccia `probe, generate, inspect_images, cancel, usage`. Registrare versione, eseguibile risolto, schema accettato, capacità visiva, lettura, scrittura isolata, limiti e modalità di autenticazione senza leggere credenziali. Il controllo locale non consuma chiamate al modello. Una prova reale usa il budget dichiarato.

```xml
<adapter_examples><![CDATA[
codex exec --sandbox read-only --json --output-schema review.schema.json -i a.png -i b.png -
claude -p --output-format json --json-schema '<schema compatibile>' --no-session-persistence --tools Read
]]></adapter_examples>
```

Gli esempi esprimono argomenti. Passare il prompt su stdin e i valori come array, mai interpolare stringhe in un comando shell. Verificare opzioni e comportamento sulla versione installata.

- **Codex.** Separare gli eventi JSONL dalla risposta finale, gestire `turn.failed` e uscita non zero. Il flag dello schema richiede un percorso. Per scrivere, solo `workspace-write` dentro una copia dedicata. Se richiesto, preparare lì un repository temporaneo. [Esecuzione](https://developers.openai.com/codex/noninteractive) e [CLI](https://developers.openai.com/codex/cli/reference).
- **Claude Code.** Il flag schema riceve il contenuto. Estrarre l’output strutturato dal risultato e verificare errori e limiti. Per la critica presentare solo una cartella anonima di immagini tramite lettura limitata e verificata o input multimodale supportato. La selezione degli strumenti non equivale a isolamento del filesystem. [CLI](https://code.claude.com/docs/en/cli-reference) e [modalità programmatica](https://code.claude.com/docs/en/headless).
- Validare localmente anche quando il provider promette lo schema. Proiettare lo schema sul sottoinsieme accettato, poi validare contro il contratto completo. Una riparazione al massimo, altrimenti ERROR. Il modello non assegna il verdetto di consegna.
- Usare nuovi contesti per i giudizi, senza autore, transcript del generatore o istruzioni del repository target. Disabilitare hook, plugin e MCP non necessari dove supportato. Se il lancio annidato è impedito, eseguire il motore da terminale esterno oppure restituire OPEN con checkpoint. Vietato aggirare i permessi.
- Non impostare `--bare` in automatico. Può cambiare autenticazione. Vedere 30 per quote e compatibilità.
