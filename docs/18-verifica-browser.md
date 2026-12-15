# Laboratorio browser

Usare Playwright direttamente nel worker. MCP può agevolare l’esplorazione manuale. Un verdetto automatico richiede prove ripetibili collegate a uno specifico snapshot.

## Sequenza

- Preparare anteprima su porta assegnata, health check e timeout. Avviare solo script del progetto già considerati affidabili. Isolare i dati di test, azzerare storage, fissare orologio, fuso, tema, lingua, DPR e seed. Non usare dati o profili personali.
- Attendere il segnale di prontezza dell’app, font caricati e immagini critiche decodificate. Non affidarsi al solo `networkidle`. Salvare errori di rete, console e richieste fallite. Un font di fallback non passa inosservato.
- Per i confronti congelare animazioni, cursore e contenuti variabili documentati. Per la verifica delle interazioni ripristinarli e provare anche movimento ridotto. Nessuna maschera su elementi oggetto della critica.
- Salvare prima schermata, pagina intera, ritagli leggibili delle sezioni e stati interattivi. Allegare DOM essenziale, stili calcolati, screenshot e snapshot di accessibilità. Per transizioni significative includere fotogrammi o trace.

```xml
<viewport_plan><![CDATA[
confronto rapido    390×844, 1440×900
controllo finale    320×720, 390×844, 768×1024, 1024×768, 1440×900, 1920×1080
extra               breakpoint critici ±1 px, zoom, contenuto lungo
motore beta         Chromium bloccato alla versione Playwright
estensioni          Firefox e WebKit ove dichiarati, prove su dispositivi reali separate
]]></viewport_plan>
```

- Percorrere l’azione principale da tastiera e puntatore. Testare focus e ritorno al controllo, modali, errori, caricamento, dati vuoti, back e navigazione reale. Inviare solo a fixture locali. Mai attivare acquisti, comunicazioni o azioni reali.
- Eseguire axe-core, rilevare overflow e sovrapposizioni bloccanti, ispezionare contrasto e leggibilità. Uno scroll orizzontale intenzionale in tabella va distinto dallo scroll dell’intera pagina. L’automazione non certifica WCAG.
- Confrontare screenshot solo tra ambienti compatibili. Legare la baseline a sistema, browser, font e versione. Non aggiornare immagini di riferimento per far passare il test. Lighthouse facoltativo per regressioni di prestazioni misurate a parità di ambiente.
