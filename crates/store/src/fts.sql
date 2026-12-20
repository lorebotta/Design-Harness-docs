CREATE VIRTUAL TABLE ref_fts USING fts5(task,summary,tokenize='unicode61');
CREATE TRIGGER ref_insert AFTER INSERT ON refs BEGIN
 INSERT INTO ref_fts(rowid,task,summary) VALUES(new.id,new.task,new.summary);
END;
CREATE TRIGGER ref_delete AFTER DELETE ON refs BEGIN
 DELETE FROM ref_fts WHERE rowid=old.id;
END;
CREATE TRIGGER ref_update AFTER UPDATE ON refs BEGIN
 DELETE FROM ref_fts WHERE rowid=old.id;
 INSERT INTO ref_fts(rowid,task,summary) VALUES(new.id,new.task,new.summary);
END;
