# Avvio in una chat nuova

Clona il repository oppure estrai lo ZIP completo. Mantieni insieme `docs/` e `knowledge/` nella radice del progetto. Apri **quella radice** in Codex oppure Claude Code. Non serve allegare la conversazione precedente. Scegli un solo agente responsabile delle modifiche alla volta. Il motore potrà in seguito supportare entrambi i provider.

## Primo incarico da incollare

```text
Realizza in questo repository Design Harness, il software descritto in docs/.
Il prodotto da costruire è il motore open source. Gli esempi di siti sono casi
di collaudo. Leggi docs/README.md, poi tutti i documenti numerati, inclusi
gli esempi XML e docs/37–40. Importa knowledge/manifest.json e i JSONL
forniti, preserva diritti, screenshot e grafi; non ricreare il seed. Ispeziona il repository e rispetta le modifiche già presenti.

Procedi direttamente all’implementazione completa della beta secondo il piano
24. Usa Rust per il nucleo e TypeScript solo per il worker Playwright e il
minimo necessario al packaging. Copri la ricerca autonoma, il grafo, le
alternative, il confronto indipendente, il frontend reale, la verifica visiva,
il recupero dai guasti, entrambi gli agenti e l’installazione.

Crea docs/STATO.md con la matrice requisiti, prove, problemi e prossimo passo.
Mantienilo aggiornato a ogni incremento. Esegui i test locali, correggi gli
errori e prosegui senza attendere la mia scelta fra alternative estetiche.
Non fermarti al piano, allo scaffolding o a una demo simulata. Se un servizio
non è disponibile, completa il lavoro indipendente e indica la prova mancante.

Prepara localmente la release e le guide. Non pubblicare, non inviare file,
non attivare servizi a pagamento aggiuntivi e non avviare i benchmark di 33.
Termina con un riepilogo di funzioni reali, prove eseguite, limiti e comandi
riproducibili per installare e usare il risultato.
```

## Per riprendere in un’altra sessione

```text
Riprendi Design Harness da docs/README.md, docs/STATO.md e dal piano 24.
Verifica le modifiche presenti, leggi i documenti delle parti aperte e ricontrolla
l’ultima prova. Prosegui dal primo requisito incompleto fino alla beta.
Non ricominciare da zero. Mantieni i vincoli del primo incarico in docs/00-avvio.md.
```
