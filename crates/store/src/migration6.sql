ALTER TABLE project ADD COLUMN directory_id TEXT;
-- One current editorial document per session. A revision guards stale windows.
CREATE TABLE studios (
 session_id TEXT PRIMARY KEY REFERENCES sessions(id),
 revision INTEGER NOT NULL CHECK(revision > 0),
 document TEXT NOT NULL CHECK(json_valid(document))
) STRICT;
CREATE TABLE studio_media (
 digest TEXT PRIMARY KEY, width INTEGER NOT NULL, height INTEGER NOT NULL
) STRICT;
CREATE TABLE visual_sources (
 id TEXT PRIMARY KEY, digest TEXT NOT NULL REFERENCES studio_media(digest),
 record TEXT NOT NULL CHECK(json_valid(record))
) STRICT;
CREATE TABLE studio_fonts(
 name TEXT PRIMARY KEY COLLATE NOCASE, digest TEXT NOT NULL UNIQUE,
 origin TEXT NOT NULL, license TEXT NOT NULL,
 compose INTEGER NOT NULL CHECK(compose IN (0,1)),
 site INTEGER NOT NULL CHECK(site IN (0,1))
) STRICT;
