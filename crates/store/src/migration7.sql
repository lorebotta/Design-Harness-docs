-- Layouts stay private. Many directions may reuse one drawing without
-- copying its layers into every UI response or the revision history.
CREATE TABLE studio_layouts(
  digest TEXT PRIMARY KEY CHECK(length(digest)=64),
  layout TEXT NOT NULL CHECK(json_valid(layout))
) STRICT;
