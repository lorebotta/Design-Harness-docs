-- Only deliberately supplied preferences. A NULL payload is an ID tombstone,
-- not a history of the deleted text. Nothing from runs/sessions is migrated.
CREATE TABLE client_memory (
    id TEXT PRIMARY KEY CHECK(length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),
    revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 4294967295),
    preferences TEXT CHECK(preferences IS NULL OR
        (json_valid(preferences) AND json_type(preferences)='array'
        AND json_array_length(preferences) <= 12))
) STRICT;
