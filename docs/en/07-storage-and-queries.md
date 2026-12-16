# Reference index and atomic operations

Apply after 06. Each source update replaces its FTS document and metadata in the same transaction. The index can be rebuilt. Exclude secrets and raw HTML.

```xml
<sql_schema><![CDATA[
BEGIN IMMEDIATE;
CREATE TABLE refs(
 id INTEGER PRIMARY KEY, origin TEXT NOT NULL, captured TEXT NOT NULL,
 digest TEXT NOT NULL, rights TEXT NOT NULL, role TEXT NOT NULL,
 task TEXT NOT NULL, summary TEXT NOT NULL, structure TEXT NOT NULL
 CHECK(json_valid(structure)), UNIQUE(origin,digest)
) STRICT;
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
PRAGMA user_version=2;
COMMIT;
]]></sql_schema>
```

```xml
<sql_query name="search"><![CDATA[
SELECT r.id,r.origin,r.role,bm25(ref_fts,3.0,1.0) AS relevance
FROM ref_fts JOIN refs r ON r.id=ref_fts.rowid
WHERE ref_fts MATCH :terms AND r.rights IN ('owned','permitted','metadata')
 AND r.role IN ('direct','cross_domain')
ORDER BY relevance ASC,r.id ASC LIMIT :n;
]]></sql_query>
<sql_query name="counterexamples"><![CDATA[
SELECT r.id,r.origin,r.role,bm25(ref_fts,3.0,1.0) AS relevance
FROM ref_fts JOIN refs r ON r.id=ref_fts.rowid
WHERE ref_fts MATCH :terms AND r.rights IN ('owned','permitted','metadata')
 AND r.role = 'negative'
ORDER BY relevance ASC,r.id ASC LIMIT :n;
]]></sql_query>
```

- Lower SQLite BM25 values rank higher. Bind parameters and construct `:terms` with quoted tokens, a token limit and empty-query handling. Reject arbitrary model-supplied MATCH syntax.
- `metadata` permits only the original catalog entry. It grants no reproduction rights. If FTS5 is unavailable, use a bounded linear token-overlap scan and issue a diagnostic.
- Before calling, check the ledger for an existing reservation for the same operation.

```xml
<sql_query name="reserve"><![CDATA[
UPDATE runs SET spent=spent+1
WHERE id=:id AND state='running' AND spent<cap RETURNING spent;
]]></sql_query>
```

- Inside `BEGIN IMMEDIATE`, if UPDATE returns a row, insert a uniquely keyed `reserved` event. A duplicate rolls back the entire transaction. Commit before starting the external process. Stop if no row returns. Uncertain reservations remain charged until reconciled.

## Without FTS5

Probe the connection before migration 2. On a new database without FTS5, create only the ordinary `refs` table in that transaction and set version 2. Track search capability separately. Never issue MATCH in this mode. When FTS5 becomes available, create the index and triggers together and rebuild from `refs` before enabling search. If an existing index loses FTS5 support, use read-only fallback for references until support returns. Never write through unavailable triggers.

## Seed integration

Import the catalog per [38](38-import-and-provenance.md). Keep stable text IDs in `structure.reference_id` alongside SQLite numeric keys.

Keep the two result sets separate, including during linear fallback. Only the critic receives the labeled counterexamples. A metadata match is a research lead.

[English index](README.md) · [Originale italiano](../07-archivio-e-query.md)
