# Revisione, scelta della versione migliore e uscita

## Come intervenire

- `repair` per un difetto locale, `restructure` per una gerarchia sbagliata, `pivot` per una tesi inadatta, `restore` quando una correzione rompe altro. Ogni intervento deve indicare quali osservazioni risolve e cosa deve restare invariato.
- Conservare snapshot di contenuti e codice prima della modifica. Ricatturare le superfici cambiate e ripetere il percorso primario. Prima della consegna eseguire l’intera verifica sulla versione candidata.
- Ordinare prima per requisiti obbligatori, poi per regressioni e poi per preferenza verificata. Un candidato senza blocchi prevale su uno che ne introduce. Un candidato esteticamente migliore che rompe un requisito non diventa il migliore.
- Se il miglioramento è ambiguo preservare la versione più semplice già provata. Dopo due tentativi senza progresso cambiare strategia o terminare. Il ripristino non azzera il contatore. Una sola transazione rimuove il contrassegno dalla versione precedente e lo assegna alla nuova.

## Regola finale

```xml
<exit_codes><![CDATA[
0  PASS   verifiche obbligatorie complete sulla versione finale, nessun blocco
0  INFO   operazione informativa conclusa, nessuna approvazione implicita
1  FAIL   difetto bloccante dimostrato e irrisolto
2  ERROR  avvio o protocollo impossibile, dati incoerenti, errore tecnico
3  OPEN   copertura insufficiente, dubbio sostanziale o budget esaurito
130       cancellazione utente, checkpoint e stato cancelled
]]></exit_codes>
```

- Precedenza a cancellazione ed errore tecnico fatale. In un controllo affidabile, un difetto dimostrato prevale sulle verifiche mancanti. Una quota finita non trasforma in FAIL un lavoro già verificato.
- Bloccano PASS un requisito obbligatorio mancato, controllo principale inerte, contenuto essenziale illeggibile, navigazione obbligatoria impossibile, asset critico rotto, dati commerciali inventati o regressione grave. Un problema maggiore sul compito principale resta aperto fino a correzione o verifica.
- PASS per `create/redesign` richiede fonti esaminate, vere alternative, prova visiva indipendente, confronto decisivo e verifica tecnica. `verify` su progetto già esistente può certificare solo i controlli indicati. Un esito tecnico da solo non certifica il gusto.
- Per `create/redesign`, indicare la copertura dei riferimenti secondo [19](19-critica-e-rubriche.md) separatamente dal voto sui concept. Un confronto obbligatorio mancante impedisce PASS. Le sole fixture non dimostrano equivalenza a un prodotto professionale.
- Il report mostra versione, prove, assunzioni, limiti, costi noti, esito separato dell’applicazione e cosa manca. Non proclamare superiorità o conformità generale.
