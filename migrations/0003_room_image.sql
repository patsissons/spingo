-- The host's picture for a game: shown in the centre square and in link
-- previews. The bytes live in file storage; these say whether there is one.
ALTER TABLE rooms ADD COLUMN image_type TEXT;
ALTER TABLE rooms ADD COLUMN image_at INTEGER;
