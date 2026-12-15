# Stati, limiti e interruzioni

```xml
<transizioni><![CDATA[
create/redesign:
preflight > brief > research > concepts > prototypes > arena > implement
implement > capture > critique > decide
decide > finalize | repair | restructure | pivot | restore
repair/restructure > capture       pivot > arena | concepts
restore > capture                  finalize > report
research-only: preflight > brief > research > report
critique-only: preflight > brief > capture > critique > report
verify: preflight > capture > critique > decide > report (mai modifica)
]]></transizioni>
```

- Stato operativo distinto dal verdetto. `pending, running, paused, completed, failed, cancelled`. Solo completamento con prove sufficienti può ricevere PASS. Esito `INFO` per comandi informativi. Persisti fase e motivo prima di uscire.
- Profili iniziali da regolare dopo l’uso. Numeri massimi per esecuzione, non obiettivi da consumare.

```xml
<budget><![CDATA[
profilo     concept    prototipi   revisioni   invocazioni modello    minuti
fast          2            2          2                12                 15
studio        5            3          4                26                 45
flagship      8            4          8                48                 90
]]></budget>
```

- Default Studio. Per difetti locali Fast può confrontare originale e variante. Gruppi di idee in una chiamata, una sessione nuova per ogni giudizio decisivo. Un’invocazione CLI può contenere più richieste interne. Non chiamarla token né costo.
- Prima della fase riservare atomicamente quota e tempo, includendo tentativi e retry. Conservare risorse per cattura finale, giudizio e report. Se non bastano, ridurre i candidati prima di sacrificare la verifica. Meno di due proposte per un nuovo design implica verifica incompleta.
- Limiti impostabili per tempo, turni, chiamate, token e valuta. Se il provider non permette un limite monetario rigido, rifiutare quella modalità prima di invocarlo. Un costo sconosciuto va rappresentato con il valore JSON `null`, mai con zero. Non commutare a crediti API dopo esaurimento quota.
- Retry singolo con attesa limitata per guasti transitori idempotenti. Per un processo interrotto dopo una scrittura ispezionare il risultato e non ripetere alla cieca. Alla cancellazione interrompere l’albero di processi e attendere la chiusura. Vedi 21.
