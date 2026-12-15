# SQLite e migrazioni

Un database locale per progetto fuori dall’area indicizzata dall’agente, per esempio nella directory dati dell’utente sotto `design-harness/<project_id>/`. Identità casuale associata al percorso canonico e confermata alla prima inizializzazione. Un solo coordinatore di scrittura. Usare il filesystem locale, non una share di rete. Verificare FTS5 a runtime.

## Nucleo SQL eseguibile della prima migrazione

```xml
<sql_schema><![CDATA[
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
PRAGMA journal_mode=WAL;
BEGIN IMMEDIATE;
CREATE TABLE runs(
 id TEXT PRIMARY KEY, phase TEXT NOT NULL, state TEXT NOT NULL
 CHECK(state IN ('pending','running','paused','completed','failed','cancelled')),
 input_hash TEXT NOT NULL, cfg TEXT NOT NULL CHECK(json_valid(cfg)),
 spent INTEGER NOT NULL DEFAULT 0 CHECK(spent>=0),
 cap INTEGER NOT NULL CHECK(cap>=spent), created_at TEXT NOT NULL,
 verdict TEXT CHECK(verdict IN ('INFO','PASS','FAIL','OPEN','ERROR'))
) STRICT;
CREATE TABLE events(
 run_id TEXT REFERENCES runs(id) NOT NULL, seq INTEGER NOT NULL,
 op_key TEXT NOT NULL, kind TEXT NOT NULL, ts TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data)),
 PRIMARY KEY(run_id,seq), UNIQUE(run_id,op_key,kind)
) STRICT;
CREATE TABLE artifacts(
 run_id TEXT REFERENCES runs(id) NOT NULL, id TEXT NOT NULL,
 digest TEXT NOT NULL, media TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>=0),
 PRIMARY KEY(run_id,id)
) STRICT;
CREATE TABLE candidates(
 run_id TEXT NOT NULL, id TEXT NOT NULL, parent TEXT,
 snapshot TEXT NOT NULL, graph TEXT, is_best INTEGER NOT NULL DEFAULT 0
 CHECK(is_best IN (0,1)), PRIMARY KEY(run_id,id),
 FOREIGN KEY(run_id,parent) REFERENCES candidates(run_id,id),
 FOREIGN KEY(run_id,snapshot) REFERENCES artifacts(run_id,id),
 FOREIGN KEY(run_id,graph) REFERENCES artifacts(run_id,id)
) STRICT;
CREATE UNIQUE INDEX best_per_run ON candidates(run_id) WHERE is_best=1;
CREATE TABLE reviews(
 run_id TEXT NOT NULL, cid TEXT NOT NULL, id TEXT NOT NULL, proof TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data)), PRIMARY KEY(run_id,id),
 FOREIGN KEY(run_id,cid) REFERENCES candidates(run_id,id),
 FOREIGN KEY(run_id,proof) REFERENCES artifacts(run_id,id)
) STRICT;
PRAGMA user_version=1;
COMMIT;
]]></sql_schema>
```

Ripetere le PRAGMA di connessione a ogni apertura. Per aggiornare, backup SQLite consistente, migrazione transazionale per versione, controllo d’integrità e chiavi esterne. Rifiutare DB più nuovi. La seconda migrazione è in 07.
