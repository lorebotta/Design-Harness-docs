# Confronto visivo locale: prepara e conserva le prove

Nessun comando qui avvia inferenza, un browser o richieste di rete. Il metodo vincolante è la [preregistrazione](../../docs/visual-quality-gate.md), con [addendum Dot mediato](mediated-lane.md) dichiarato prima degli esiti. Nessun provider reale è stato usato da questa suite. Se non c’è un output vero, eseguire `audit`: l’esito utile è OPEN.

## 1. Prima della generazione

Dalla radice del checkout:

```sh
sha256sum -c tests/visual-gate/SHA256SUMS
sha256sum -c tests/visual-gate/MEDIATED.SHA256
node tests/visual-gate/gate.mjs check
node tests/visual-gate/gate.mjs brief VQ-01
node tests/visual-gate/gate.mjs freeze /private/plan.json /private/new-run
```

Tenere tutto in directory privata, nuova e fuori dal progetto testato. `freeze` scrive una sola volta e restituisce hash di piano, configurazione modello e ambiente. L’oracolo non esce dal fascicolo tecnico; `brief` estrae solo i dati che servono al generatore. Due ruoli di revisione possono essere riservati con scope `unavailable`. Non qualificarli come indipendenti finché l’operatore non ha attestato due funzioni davvero distinte dai generatori; due istanze dello stesso modello usano `internal_same_model` per eventuali note interne. Non procedere con un provider non autorizzato.

Campi di `plan.json` (esempio schematico: valori effettivi richiesti, non usare lettere fittizie come impronte):

- `lane`: `native-parity` oppure `mediated-dot-exploratory`.
- `subject`: `id, version, quantization, runtime, reasoning, authority_note, weights_sha256, context_tokens, max_output_tokens, inference, seed, temperature, top_p`. In corsia nativa attesta `inference: genuine-local`, limite contesto/output, impostazioni e hash delle pesature. In corsia mediata: `id: GPT-6.2 Astra`, `reasoning: Ultra`, `inference: mediated-operator-not-a-product-provider`; campi non attestati diventano `null` dove ammesso, e `authority_note` spiega il limite. Quantizzazione non rilevata: dichiararlo in testo senza inventare una versione.
- `harness_sha256`, `harness_resources_sha256`: impronte di binario e risorse/runner congelati.
- `environment`: `os, chromium, fonts_sha256, clock, timezone, locale: it-IT, theme` e `additional_inference_spend_authorized: false`. Nessun browser personale, rete o profilo privato.
- `roles`: oggetti `id, role, scope` con ID distinti e scope `external_function`, `internal_same_model` o `unavailable`.

## 2. Quando ci sono risultati autentici

L’operatore autorizzato produce la prima pagina diretta e l’esito di Harness senza correzioni manuali. Nessun backup o rilancio fa parte del trattamento. Salvare ogni esatto HTML statico, acquisire le schermate nei 4 stati con il worker Chromium o una sessione equivalente con la stessa impronta. Registrare il DOM/accessibility tree e la traccia dell’azione separatamente. I nodi possono cambiare nome legittimamente nei due bracci: scegliere locator semantici equivalenti senza cambiare l’oracolo. Impostare lo stesso orologio fissato per poter acquisire `salvataggio` e `errore-riprova`. Per `focus` premere Tab, non impostare una classe fittizia. Se non c’è un executor verificato o un trasferimento realmente consumato dal revisore, non dichiararlo.

In `results.json` indicare `freeze_hash` e tre array (possono essere vuoti o incompleti: non inventare righe):

- `outputs` contiene `case_id, arm` (`direct|harness`), `brief_hash, config_hash, path, snapshot_sha256, duration_unit: ms, duration, input_tokens, output_tokens, cost, invocations`. `snapshot_sha256` è dei byte HTML, `path` relativo alla directory privata. Token/costi non noti sono `null`. `invocations`: per ogni richiesta realmente eseguita `phase, input_sha256, output_sha256, kind, images_sha256`. `kind` è esattamente il valore `inference` dichiarato; un riepilogo di fixture non va inserito. Conteggiare eventuali hit di cache in un resoconto separato. Non importare log/testi privati non necessari.
- `captures` contiene `case_id, arm, viewport` (es. `390x844`), `state, snapshot_sha256, environment_hash, path, sha256`. Prima viewport intera esatta, non screenshot full-page, PNG senza blocchi di metadati o marcatori. Un revisore assegna «insufficient» se il contenuto stesso contiene elementi che svelano autore/braccio.
- `checks` contiene `case_id, arm, viewport, check, verdict, observation, snapshot_sha256, proof_path, proof_sha256`. Una riga PASS o FAIL richiede ricevuta JSON con `subject` (gli stessi campi `case_id,arm,check,viewport,snapshot_sha256`), `verdict, environment_hash, observation, trace_path, trace_sha256`. Per OPEN non sostituire la traccia con una nota. `audit` verifica le impronte e i legami, non può sapere da solo che l’inferenza era reale, che il verificatore ha visto il processo o che le osservazioni scritte sono giuste: l’operatore conserva la ricevuta originale del runner.

`node tests/visual-gate/gate.mjs audit /private/new-run` distingue fallimenti accertati e prove mancanti. Una raccolta incompleta non chiude il giudizio visivo.

## 3. Custode, oscuramento e raccolta voti

```sh
node tests/visual-gate/gate.mjs blind /private/new-run /private/review-bundles
node tests/visual-gate/gate.mjs score /private/review-bundles/custodian/reveal-key.json /private/sealed-votes.json
```

Il custode vede la sequenza nella chiave e passa al revisore una singola cartella anonima `packets/<ruolo>/<ordine>` alla volta; mai la chiave, la cartella padre con entrambi gli ordini, il codice, gli altri voti o il report tecnico. Sessione pulita per inversione. Usare viewer 1:1 con possibilità di scorrere affiancati senza riscalare un solo lato. Prima del secondo invio il custode conserva il primo voto senza correzioni. Un PNG senza stato importante può essere tecnicamente valido come file ma inadeguato come prova.

Ogni scheda è un oggetto in `sealed-votes.json`: `reviewer, case_id, packet, vote, why, scores, viewport, state, detail, evidence`. `scores`: per ognuna delle nove dimensioni, `{A: 0..3|null, B: 0..3|null}`. Per A/B la scheda cita il dettaglio preciso, stato, viewport e due digest PNG nello stesso ordine A,B; il revisore può calcolarli senza vedere la chiave. Giudice cieco impossibile, ritaglio poco leggibile o altra incertezza: `insufficient`. Un revisore non rivede un voto dopo l’apertura. Due voti contrari al cambio di ordine descrivono ambiguità, non consenso visivo.

I file di questa cartella sono protocollo e strumenti di verifica, non dimostrazioni di prodotti finiti. Le note tecniche e UX da ricerca non alterano ciò che è congelato qui.
