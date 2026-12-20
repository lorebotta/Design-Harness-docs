-- A durable, run-scoped two-phase cleanup ledger. No wall-clock cleanup by default.
CREATE TABLE evidence_purges(run_id TEXT PRIMARY KEY REFERENCES runs(id),
 state TEXT NOT NULL CHECK(state IN ('prepared','finished')), receipt TEXT NOT NULL CHECK(json_valid(receipt))) STRICT;
CREATE TABLE purge_candidates(run_id TEXT NOT NULL REFERENCES evidence_purges(run_id),digest TEXT NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes>=0),PRIMARY KEY(run_id,digest)) STRICT;
CREATE TRIGGER purged_run_no_artifact BEFORE INSERT ON artifacts WHEN EXISTS(SELECT 1 FROM evidence_purges WHERE run_id=NEW.run_id)
BEGIN SELECT RAISE(ABORT,'RUN_EVIDENCE_PURGED'); END;
