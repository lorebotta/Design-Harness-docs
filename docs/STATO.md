# Stato della beta

[English](en/status.md)

**22 dicembre 2026 · Versione di sviluppo, nessuna release pubblicata.** Ogni riga distingue ciò che è stato provato da ciò che manca.

| Requisito | Prova | Esito |
|---|---|---|
| Dall'indirizzo al sito finito con la propria AI | Cinque siti veri, tre rifatti col metodo attuale, completati su Windows con Codex e piano ChatGPT | Funziona. Uno su cinque è uscito con un difetto di accessibilità, poi corretto con una richiesta |
| Design migliore della stessa AI usata da sola | [Cinque confronti alla cieca, poi metodo cambiato e siti rifatti](prova-qualita.md) | **Non dimostrato.** L'utente ha votato e ha giudicato la qualità insufficiente. Con il metodo nuovo la fonderia gli piace molto; il pilates è stato respinto perché non rispettava il marchio, poi rifatto e accettato senza entusiasmo |
| Claude Code | Protocollo provato con un client simulato | Manca la prima richiesta reale |
| Ollama | Protocollo provato con risposte registrate | Manca una prova con un modello che legge le immagini |
| Leggere il sito da rifare | Testi, foto, logo e schermate raccolti da soli su cinque siti | Funziona sulle pagine pubbliche. Rispetta `robots.txt` |
| Proposte diverse fra loro | Confronto automatico di struttura e aspetto prima della critica | Funziona |
| Percorso completo senza spendere token | Prova con risposte registrate, da indirizzo a cartella esportata | Superata su Windows e Linux |
| Cinque percorsi d'uso T1–T5 | [Prove nel browser vero](acceptance-results.md) | Superate su Windows |
| Finestra | Un sito vero dall'indirizzo alla cartella con i soli pulsanti; vista a 1440, 390 e 320 pixel | Funziona. Manca una prova con tecnologie assistive |
| Italiano e inglese | Finestra, messaggi, documenti consegnati e guide in entrambe; il cambio è provato in un browser vero | Funziona. Nessun sito vero ancora finito in inglese: il metodo è stato provato solo in italiano |
| Pacchetto Windows | Costruito, estratto e avviato su Windows 11 senza Rust né Node nel percorso; installazione, aggiornamento e rimozione | Funziona. Non è firmato |
| Linux | Tutte le prove automatiche su GitHub, dal codice al kit installato, il 22 dicembre 2026; nessun sito vero fatto da una persona | Prove superate |
| Vecchi progetti | Copie di due archivi reali aperte con scelte e rifiuti intatti | Funziona |
| Modifica diretta di un progetto esistente | Nessuna in questa versione | Non disponibile. Il sito nuovo arriva in una cartella separata |
| macOS | Nessuna | Non supportato |

I [documenti 00–40](README.md) restano la specifica originale. Dove una decisione successiva dice altro, vale la più recente.

## Decisioni cambiate rispetto alla specifica

- Le proposte sono pagine vere fotografate dal browser, non tavole disegnate a livelli.
- L'utente può scegliere, rifiutare tutto o lasciare la scelta all'harness.
- Un solo percorso di generazione. Quello della prima versione e le prove su CPU sono stati tolti e restano nella cronologia Git.
- Tauri e nuove piattaforme sono rimandati.
