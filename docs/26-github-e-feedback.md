# Preparazione della beta e feedback volontari

## Cosa consegnare a chi scarica il progetto

- README con promessa comprensibile, demo prima/dopo a parità di brief, requisiti, matrice piattaforme, costi e limiti. Un percorso per Codex e uno per Claude Code. Indicare cosa fa `doctor` e come ripristinare il progetto.
- Pubblicare esempi riusciti e almeno un caso problematico documentato. Separare le dimostrazioni curate dalle prove sistematiche. Mai dichiarare «migliore di tutte le skill» sulla base di screenshot scelti.
- Preparare CONTRIBUTING, SECURITY, CHANGELOG, policy dati, guida alla disinstallazione, issue template, Discussions, galleria volontaria, note di release, checksum, SBOM e CI. Versione pre-release SemVer, per esempio `0.1.0-beta.1`. V1 indica il perimetro funzionale.
- Proposta per codice originale, [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0). Verificare titolarità e compatibilità di ogni file derivato. Conservare attribuzioni e licenze applicabili in `THIRD_PARTY_NOTICES.md`. Verificare separatamente dati, font, fotografie e loghi. Nessuna licenza del codice autorizza automaticamente asset esterni.
- Preparare i materiali localmente. Pubblicazione su GitHub, npm e invio di segnalazioni sono azioni distinte, da svolgere solo su incarico esplicito.

## Ciclo di feedback

```xml
<issue_template><![CDATA[
Tipo: installazione | difetto funzionale | design generico | regressione | costo
Versione, sistema, provider e profilo:
Quale compito volevi completare?
In quale schermata o passaggio ti sei fermato?
Rispetto al tuo metodo precedente: meglio / uguale / peggio / non so
Cosa conserveresti e cosa cambieresti?
Riproduzione minima, priva di dati personali:
Permesso di includere la riproduzione nei test: no, salvo assenso esplicito
]]></issue_template>
```

- `report --redact` produce solo un file locale con campi consentiti, anteprima e avviso dei limiti dell’anonimizzazione. Escludere di default codice, URL, schermate, prompt, credenziali, dati privati e percorsi.
- Raggruppare problemi per fase e gravità. Riprodurre il difetto, con autorizzazione convertirlo in fixture, correggere e pubblicare la verifica. Priorità a perdita dati, spese inattese, blocchi, poi qualità ricorrente. Feedback spontanei utili per migliorare, soggetti a selezione.
