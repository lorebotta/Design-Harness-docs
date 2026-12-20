# Dalla specifica alle prove

| Area | Implementazione | Controllo e limite |
|---|---|---|
| Coordinamento e permessi | [runtime](../crates/runtime/src/), [store](../crates/store/src/) | Controllare budget, consenso, apply e undo su una copia fittizia. |
| Confronto e critica | [design](../crates/design/src/), [brief](generation-v2.md) | Distinguere leggibilità, personalità visiva e completamento del compito; evidenza mancante non equivale a un pareggio. |
| Progetti, chat e scelta | [desktop](../apps/desktop/README.md) | Provare navigazione e ripresa in un progetto temporaneo; Chrome headless non qualifica Windows. |
| Verifica | [worker](../workers/browser/README.md), [flussi](acceptance-results.md) | Abbinare viewport, snapshot e stato; distinguere immagini da azioni riuscite. |
| Integrazioni | [adapter](adr-provider-reuse.md) | Un subprocess di test non prova l’uso live di un account. |
| Distribuzione | [packaging](../packaging/README.md) | Qualificare ogni target e l’artefatto esatto prima di una release. |

[Stato corrente](STATO.md) · [Guida operativa](using-beta.md)
