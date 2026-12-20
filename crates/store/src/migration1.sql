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
