-- Other players who tapped a square after it was marked: a JSON array of
-- player ids, in the order they tapped.
ALTER TABLE marks ADD COLUMN also TEXT NOT NULL DEFAULT '[]';
