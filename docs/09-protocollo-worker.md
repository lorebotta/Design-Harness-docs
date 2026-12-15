# Contratto del processo browser

Rust avvia il worker compilato con percorso noto e argomenti distinti, senza shell. Un processo per esecuzione, un contesto effimero per candidato e origine, un comando per volta nella beta. I profili di navigazione per fonti esterne non vedono il server del progetto.

## Protocollo JSON Lines su stdin e stdout

- Prima `hello` con versione maggiore e capacità. Poi `capture, inspect, exercise, audit, close`. Una sola risposta per richiesta con lo stesso identificatore. Un log su stdout è errore di protocollo. Log su stderr limitati e privati.
- Schema JSON 2020-12 in `schemas/v1/`, campi obbligatori, `additionalProperties:false`, dimensioni e valori finiti. Versione maggiore sconosciuta implica stop. Niente script o selettori arbitrari in arrivo dalle pagine.
- Massimo iniziale di 1 MiB per riga. Passare gli allegati tramite ID. Il coordinatore risolve una directory temporanea, verifica file regolari, percorso canonico, dimensione e hash e li importa nell’archivio. Niente base64 di screenshot nel DB.

```xml
<request><![CDATA[
{"v":1,"id":"m7","run":"r1","op":"capture","timeout_ms":30000,
 "input":{"candidate":"b1","route":"/jobs","origin_id":"preview1",
 "viewport":{"width":390,"height":844,"dpr":1},"state":"ready","locale":"it-IT"}}
]]></request>
<response><![CDATA[
{"v":1,"id":"m7","run":"r1","ok":true,
 "output":{"files":["full.png","dom.json","ax.yml"],"ready":true,"warnings":[]}}
]]></response>
<error_response><![CDATA[
{"v":1,"id":"m7","run":"r1","ok":false,
 "error":{"code":"RENDER_TIMEOUT","retryable":true,"detail":"Font in attesa"}}
]]></error_response>
```

- Limite assoluto gestito anche dal chiamante. Scartare risposte tardive o con ID errato. Una sola ripartenza a freddo per letture idempotenti. In caso di timeout di una mutazione non ripeterla senza prova di non esecuzione.
- Testare frame parziali, Unicode, newline, stdout contaminato, processo morto, file mancante, path fuori root e risposta duplicata. Mai costruire un PASS con una risposta parziale.
