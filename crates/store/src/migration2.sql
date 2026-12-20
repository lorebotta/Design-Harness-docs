CREATE TABLE refs(
 id INTEGER PRIMARY KEY, origin TEXT NOT NULL, captured TEXT NOT NULL,
 digest TEXT NOT NULL, rights TEXT NOT NULL, role TEXT NOT NULL,
 task TEXT NOT NULL, summary TEXT NOT NULL, structure TEXT NOT NULL
 CHECK(json_valid(structure)), UNIQUE(origin,digest)
) STRICT;
