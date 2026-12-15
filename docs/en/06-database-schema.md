# SQLite and migrations

Use one local database per project outside the agent’s indexed area, for example under `design-harness/<project_id>/` in the user data directory. Bind a random identity to the canonical path and confirm it at initialization. Use one write coordinator and a local filesystem. Avoid network shares. Check FTS5 at runtime.

## Executable SQL core of the first migration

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

Repeat connection PRAGMAs on each open. For upgrades, take a consistent SQLite backup, migrate transactionally by version and check integrity and foreign keys. Reject newer databases. See 07 for migration two.

[English index](README.md) · [Originale italiano](../06-schema-db.md)
