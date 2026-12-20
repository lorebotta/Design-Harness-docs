# Regia locale sperimentale

In Studio l'utente avvia una prova limitata o richiede la composizione di uno studio salvato. Il motore archivia le impronte delle richieste, i riferimenti e l'esito di ogni chiamata. Il modello non dispone di strumenti o di comandi per scegliere il vincitore, pubblicare o modificare il progetto. Un rifiuto del formato o del compositore lascia la prova incompleta. Nella ripresa di uno studio la regia conserva l'incarico e passa all'autore la diagnosi geometrica disponibile.

## Preparazione facoltativa su Windows x64

Per la prova visiva il programma usa i [pesi di Qwen3-VL 4B Instruct](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/tree/1cd86afb9a95c410a6038ab3b40d8b578c892266), Apache 2.0, nella variante Q4_K_M con proiettore Q8_0. Le [versioni](https://github.com/ggml-org/llama.cpp/releases/tag/v1.2.0) e gli [eseguibili CPU](https://github.com/ggml-org/llama.cpp/releases/tag/b13368) di llama.cpp sono fissati. Vedi la [licenza MIT](https://github.com/ggml-org/llama.cpp/blob/b13368/LICENSE) e la licenza LLVM OpenMP inclusa nell'archivio. I binari e i pesi restano fuori dal repository.

Dal repository attivo con PowerShell 7 il primo comando controlla i file già presenti. Il secondo permette di predisporre quelli mancanti, circa 3 GB con una cache vuota. Nessuna installazione di sistema o modifica di PATH. Le directory di sviluppo sono in `%LOCALAPPDATA%/DesignHarness/tools/llama-b13368` e `%LOCALAPPDATA%/DesignHarness/models/Qwen3-VL-4B-Instruct-GGUF`.

```powershell
& ./tools/prepare-local.ps1
& ./tools/prepare-local.ps1 -Download
```

[Elenco di file e impronte](qwen3-vl.json). Il motore verifica l'inventario dei binari e le impronte prima dell'uso. Non esegue il preparatore. Usa `llama-completion` per il testo e `llama-mtmd-cli` per [immagini e testo](https://github.com/ggml-org/llama.cpp/blob/b13368/docs/multimodal.md), con `--offline`, ambiente ridotto, file temporanei e sei thread di calcolo. La CLI multimodale è sperimentale. Non è stato provato un isolamento di rete del sistema operativo. Si presuppongono attendibili la macchina, la directory degli strumenti, i binari e il modello. Usare dati di prova.

## Limiti

- `engine: "qwen3_vl"` riserva fino a 8.192 token di contesto per chiamata. Al massimo 2.048 per la risposta. Il motore raccoglie i contatori di elaborazione del contesto e di decodifica della versione fissata. Sono misure locali, senza equivalenza con una fattura o il conteggio di un altro provider. L'autore può ricevere fino a quattro PNG. I limiti di elaborazione visiva possono ridurre il dettaglio.
- I [vincoli di forma](https://github.com/ggml-org/llama.cpp/blob/b13368/grammars/README.md) riguardano il formato, i file selezionabili e il volume di risposta. Questa prova limita l'autore a 12 livelli compreso lo sfondo, 140 caratteri per nota e 48 per riga di testo visibile. Il corpo può ridursi fino a 16 px. Le superfici di lavoro sono 1440 × 900 e 390 × 844 per la vista mobile. L'autore decide posizioni, dimensioni dei livelli, colori, caratteri e testi. Il controllo della presenza effettiva dei materiali obbligatori si svolge nel compositore. Resta necessario verificare la fedeltà dei contenuti, la leggibilità e la direzione artistica.
- Il confronto usa due PNG. Una vista aggiuntiva riceve come primo allegato il desktop e fino a quattro risorse dello stesso incarico, senza gli esempi di ispirazione. Il modello non decide a quale coppia attribuire la valutazione né dove registrare una vista. Per i comandi vedi la [guida dello studio](../../docs/studio.md).
- Una composizione respinta per formato, vincoli grafici o materiali può lasciare proseguire gli altri autori. L'esito complessivo rimane aperto. Arresti del motore, permessi revocati e scadenza fermano la prova. Per correggere uno studio incompleto si può richiedere una nuova chiamata. Quando disponibile, l'autore riceve il codice di errore e le coordinate della composizione respinta.
- Il percorso `compact` usa il [worker Python](infer.py), i [modelli locali](models.json) e il profilo Python 3.13 già predisposto. Qwen2.5-Coder 0.5B per il testo e SmolVLM 256M per gli allegati. Contesto massimo 4.096 token e risposta fino a 512. I modelli piccoli possono fallire già durante la regia. I due percorsi non si sostituiscono automaticamente.
- Ogni avvio verifica il limite di tempo, le chiamate, i turni e il budget di token residuo. Se una chiamata non restituisce contatori utilizzabili resta addebitata la prenotazione prudente. Ogni prova è limitata a 900 secondi. Il limite complessivo del profilo può essere inferiore. Le autorizzazioni per il web e le impostazioni del provider esterno non fanno partire questo percorso.

## Riproduzione

Dopo la [preparazione del repository](../../docs/studio.md), per una prova esplicita sul computer di sviluppo si può impostare `DESIGN_HARNESS_CPU_TRIAL=qwen3_vl` solo nel processo di test e avviare `node --test --test-name-pattern "Prova CPU esplicita" tests/studio.mjs`. La prova usa campioni sintetici e richiede una direzione e una composizione. Autorizza una sola ulteriore chiamata all'autore se il compositore restituisce una diagnosi. Senza quella variabile la suite non effettua inferenze reali. Il superamento verifica il percorso e i vincoli sui materiali. Non è una valutazione estetica.
