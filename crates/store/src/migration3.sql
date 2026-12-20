CREATE TABLE project (id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL, created INTEGER NOT NULL) STRICT;
CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT NOT NULL, created INTEGER NOT NULL) STRICT;
CREATE TABLE messages (seq INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), role TEXT NOT NULL CHECK(role IN('user','assistant','system')), text TEXT NOT NULL, created INTEGER NOT NULL) STRICT;
ALTER TABLE runs ADD COLUMN session_id TEXT REFERENCES sessions(id);
ALTER TABLE runs ADD COLUMN mode TEXT NOT NULL DEFAULT 'create';
ALTER TABLE runs ADD COLUMN profile TEXT NOT NULL DEFAULT 'studio';
ALTER TABLE runs ADD COLUMN parent_run TEXT REFERENCES runs(id);
ALTER TABLE runs ADD COLUMN deadline INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX refs_stable_id ON refs(json_extract(structure,'$.reference_id'));
CREATE TABLE ref_history (reference_id TEXT NOT NULL, digest TEXT NOT NULL, record TEXT NOT NULL CHECK(json_valid(record)), archived INTEGER NOT NULL, PRIMARY KEY(reference_id,digest)) STRICT;
CREATE TABLE apply_journals (id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), data TEXT NOT NULL CHECK(json_valid(data)), state TEXT NOT NULL CHECK(state IN ('prepared','applied','conflict','reverted')), created INTEGER NOT NULL) STRICT;
CREATE TABLE operation (run_id TEXT NOT NULL REFERENCES runs(id), op_key TEXT NOT NULL, input_hash TEXT NOT NULL, output TEXT CHECK(output IS NULL OR json_valid(output)), output_hash TEXT, PRIMARY KEY(run_id,op_key)) STRICT;
CREATE TABLE bindings (run_id TEXT NOT NULL, candidate TEXT NOT NULL,snapshot TEXT NOT NULL,digest TEXT NOT NULL,route TEXT NOT NULL,state TEXT NOT NULL,viewport TEXT NOT NULL,PRIMARY KEY(run_id,candidate,snapshot,digest,route,state,viewport),FOREIGN KEY(run_id,candidate) REFERENCES candidates(run_id,id)) STRICT;

-- Runs from the documented v1/v2 schema predate sessions. Keep them addressable.
INSERT INTO sessions(id,title,created)
SELECT 'imported-v1','Sessioni importate',unixepoch() WHERE EXISTS(SELECT 1 FROM runs WHERE session_id IS NULL);
UPDATE runs SET session_id='imported-v1',
 mode=CASE WHEN json_extract(cfg,'$.mode') IN ('create','redesign','research','critique','verify') THEN json_extract(cfg,'$.mode') ELSE 'create' END,
 profile=CASE WHEN json_extract(cfg,'$.profile') IN ('fast','studio','flagship') THEN json_extract(cfg,'$.profile') ELSE 'studio' END
 WHERE session_id IS NULL;
