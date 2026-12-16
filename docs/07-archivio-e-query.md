# Indice dei riferimenti e operazioni atomiche

Applicare dopo 06. Ogni aggiornamento di una fonte sostituisce nella stessa transazione il documento FTS e i metadati corrispondenti. L’indice è ricostruibile. Non indicizzare segreti né HTML grezzo.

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

- In SQLite, minore è il valore BM25, migliore è il rango. Parametrizzare i valori e costruire `:terms` con token quotati, numero massimo e gestione della query vuota. Nessuna sintassi MATCH arbitraria dal modello.
- Il filtro `metadata` consente solo la scheda originale, non la riproduzione della fonte. Se FTS5 manca, scansione lineare limitata con overlap dei token e messaggio diagnostico.
- Prima della chiamata controllare nel registro che la stessa operazione non sia già stata prenotata.

```xml
<sql_query name="reserve"><![CDATA[
UPDATE runs SET spent=spent+1
WHERE id=:id AND state='running' AND spent<cap RETURNING spent;
]]></sql_query>
```

- Dentro `BEGIN IMMEDIATE`, se UPDATE restituisce una riga inserire l’evento `reserved` con chiave univoca. Un duplicato annulla l’intera transazione. Commit prima del processo esterno. Nessuna riga implica stop. Una prenotazione incerta rimane addebitata finché non riconciliata.

## Se manca FTS5

Verificare la connessione prima della migrazione 2. Su un database nuovo senza FTS5, creare nella transazione solo la tabella ordinaria `refs` e impostare la versione 2. Registrare separatamente la disponibilità della ricerca e saltare MATCH. Quando FTS5 torna disponibile, creare indice e trigger insieme e ripopolare l’indice da `refs` prima di usarlo. Se un indice esistente perde il supporto FTS5, leggere i riferimenti in modalità ridotta e sospendere le scritture che attiverebbero i trigger.

## Integrazione seed v1

Integrare il seed reale secondo [38](38-ingestione-e-provenienza.md). Le chiavi testuali del catalogo sono stabili e si conservano in `structure.reference_id` accanto agli ID numerici di SQLite.

Mantenere separati i risultati di `search` e `counterexamples` anche nella scansione lineare. Solo la critica riceve i controesempi etichettati. Una scheda con soli metadati orienta la ricerca.
