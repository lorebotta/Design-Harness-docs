-- An artifact identity can be captured for only one snapshot; identical bytes may be
-- observed independently under separate run-local artifact IDs.
CREATE TABLE evidence_owners(run_id TEXT NOT NULL, artifact TEXT NOT NULL, candidate TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY(run_id,artifact), FOREIGN KEY(run_id,artifact) REFERENCES artifacts(run_id,id), FOREIGN KEY(run_id,candidate) REFERENCES candidates(run_id,id)) STRICT;
ALTER TABLE operation ADD COLUMN turns_upper INTEGER;
ALTER TABLE operation ADD COLUMN tokens_upper INTEGER;
ALTER TABLE operation ADD COLUMN cost_upper INTEGER;
